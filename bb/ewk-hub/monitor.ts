// Фон плагина: события Hub (уведомления), доступность самого Hub и локальные проверки сайтов.
// Работает раз в минуту, пока bb запущен. Локальные проверки — с компьютера человека, поэтому
// бережно: не больше 5 сайтов за раз, HEAD / без редиректов, 10 с на ответ, сайты за Cloudflare
// не трогаем (Hub их не раздаёт), один сайт за интервал проверяет один человек.
import { randomBytes } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { HubError, type Hub } from "./hub";

export const EVENTS_CHANNEL = "ewk-hub-events";

/** Запись из «monitor events --json»: пустые поля Hub не выводит. */
export interface HubEvent {
  id: number;
  at: string;
  level: "error" | "warning" | "info";
  kind?: string | null;
  title: string;
  text?: string | null;
}

/** Уровень уведомления на странице (ui/notify.tsx): «ok» — зелёное. */
type NotifyLevel = "error" | "warning" | "ok";

const notifyLevel = (l: HubEvent["level"]): NotifyLevel => (l === "info" ? "ok" : l);

interface ProbeTarget {
  id: string;
  label: string;
  url: string;
}

interface ProbeResult {
  id: string;
  ok: boolean;
  status?: number | null;
  ms: number;
  error?: string | null;
}

const TICK_MS = 60_000;
const NO_ACCESS_PAUSE_MS = 60 * 60_000;
const DOWN_AFTER = 2;

/** Hub не ответил вовсе (сеть, 5xx) — в отличие от «нет прав» или «вход истёк». */
const unreachable = (e: unknown) =>
  !(e instanceof HubError) || /Hub ответил 5\d\d/.test(e.message);

/** HEAD / без редиректов. Ответ < 500 — жив; челлендж Cloudflare — жив. */
export async function probe(
  t: ProbeTarget,
  userAgent: string,
  timeoutMs: number,
): Promise<ProbeResult & { cdn: boolean }> {
  const started = Date.now();

  try {
    const res = await fetch(t.url, {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": userAgent, Accept: "*/*" },
      signal: AbortSignal.timeout(timeoutMs),
    });

    const cdn =
      Boolean(res.headers.get("cf-ray")) ||
      /cloudflare/i.test(res.headers.get("server") ?? "");
    const challenge = cdn && res.headers.get("cf-mitigated") === "challenge";

    return {
      id: t.id,
      ok: challenge || res.status < 500,
      status: res.status,
      ms: Date.now() - started,
      error: challenge || res.status < 500 ? null : `HTTP ${res.status}`,
      cdn,
    };
  } catch (e) {
    const cause = (e as { cause?: { code?: string } }).cause?.code;
    const msg =
      e instanceof Error && e.name === "TimeoutError"
        ? `нет ответа за ${timeoutMs / 1000} с`
        : (cause ?? (e instanceof Error ? e.message : String(e)));

    return {
      id: t.id,
      ok: false,
      ms: Date.now() - started,
      error: msg.slice(0, 300),
      cdn: false,
    };
  }
}

const MARK = { error: "🔴", warning: "🟠", ok: "🟢" } as const;

/** Значок по типу события — видно с одного взгляда, что случилось. */
const KIND_MARK: Record<string, string> = {
  "deploy-done": "🚀",
  "deploy-failed": "💥",
  "restart-loop": "🔁",
  "disk-high": "💽",
  "backup-failed": "💾",
  "cert-expiring": "🔒",
  "token-expiring": "🔑",
};
const pushOutput = z.object({ ok: z.boolean(), channels: z.array(z.string()) });

/**
 * Уведомление через встроенный плагин bb push-notifications: телефон, системные уведомления
 * на компьютере, один раз на все окна. Нет плагина или каналов — тостом на открытых страницах.
 */
async function notify(
  bb: BbPluginApi,
  n: { title: string; body: string; level: NotifyLevel; kind?: string },
) {
  try {
    const r = await bb.sdk.plugins.callRpc({
      pluginId: "push-notifications",
      method: "notifications.send",
      input: {
        title: `${KIND_MARK[n.kind ?? ""] ?? MARK[n.level]} ${n.title}`,
        body: n.body,
      },
      outputSchema: pushOutput,
    });

    if (r.channels.length) return;
  } catch (e) {
    bb.log.warn(
      `push-notifications: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  bb.realtime.publish(EVENTS_CHANNEL, n);
}

export function startMonitor(
  bb: BbPluginApi,
  hub: Hub,
  settings: () => Promise<{
    probes: boolean;
    probeInterval: string;
    notifications: boolean;
  }>,
) {
  const kv = bb.storage.kv;
  let fails = 0;
  let down = false;
  let eventsPausedUntil = 0;
  let probesPausedUntil = 0;

  async function probeId(): Promise<string> {
    let id = await kv.get<string>("probe-id");

    if (!id) {
      id = `bb-${randomBytes(8).toString("hex")}`;
      await kv.set("probe-id", id);
    }

    return id;
  }

  async function pollEvents(enabled: boolean) {
    if (Date.now() < eventsPausedUntil) return;
    const last = await kv.get<number>("last-event-id");
    // Первый запуск: запоминаем, где мы, без уведомлений о старом.
    const r = await hub.run(
      [
        "monitor",
        "events",
        ...(last == null
          ? ["--limit", "1"]
          : ["--after", String(last), "--limit", "20"]),
        "--json",
      ],
      "user",
    );

    if (r.exitCode === 126) {
      eventsPausedUntil = Date.now() + NO_ACCESS_PAUSE_MS;

      return;
    }

    if (r.exitCode !== 0) return;
    const data = r.data as { items?: HubEvent[]; lastId?: number | null };
    const fresh = [...(data.items ?? [])].sort((a, b) => a.id - b.id);

    if (data.lastId != null) await kv.set("last-event-id", data.lastId);
    if (last == null || !fresh.length || !enabled) return;

    // Пачка после долгого перерыва — одним уведомлением, а не десятью.
    if (fresh.length > 3) {
      const bad = fresh.filter((e) => e.level !== "info").length;

      await notify(bb, {
        level: bad ? "error" : "ok",
        title: `EWK Hub: ${fresh.length} событий`,
        body: fresh
          .slice(-3)
          .map((e) => e.title)
          .join(" · "),
      });

      return;
    }

    for (const e of fresh)
      await notify(bb, {
        level: notifyLevel(e.level),
        kind: e.kind ?? undefined,
        title: e.title,
        body: e.text ?? "",
      });
  }

  async function runProbes(intervalMin: number) {
    if (Date.now() < probesPausedUntil) return;
    const lastAt = (await kv.get<number>("probe-last-at")) ?? 0;

    if (Date.now() - lastAt < intervalMin * 60_000) return;
    await kv.set("probe-last-at", Date.now());

    const id = await probeId();
    const r = await hub.run(
      [
        "monitor",
        "targets",
        "--probe",
        id,
        "--interval",
        String(intervalMin),
        "--json",
      ],
      "user",
    );

    if (r.exitCode === 126) {
      probesPausedUntil = Date.now() + NO_ACCESS_PAUSE_MS;

      return;
    }

    if (r.exitCode !== 0) return;
    const plan = r.data as {
      targets?: ProbeTarget[];
      timeoutMs: number;
      userAgent: string;
    };

    if (!plan.targets?.length) return;

    // По одному, не параллельно: сеть человека не должна это заметить.
    const results: ProbeResult[] = [];

    for (const t of plan.targets.slice(0, 5)) {
      const res = await probe(t, plan.userAgent, plan.timeoutMs);

      // Сайт оказался за Cloudflare — не отправляем: такие проверяет только сервер Hub.
      if (!res.cdn)
        results.push({
          id: res.id,
          ok: res.ok,
          status: res.status ?? null,
          ms: res.ms,
          error: res.error ?? null,
        });
    }

    if (results.length) {
      await hub.run(
        [
          "monitor",
          "report",
          "--probe",
          id,
          "--results",
          JSON.stringify(results),
        ],
        "user",
        undefined,
        true,
      );
    }
  }

  async function tick() {
    const s = await settings();

    try {
      await pollEvents(s.notifications);

      if (down)
        await notify(bb, {
          level: "ok",
          title: "EWK Hub снова доступен",
          body: "",
        });
      fails = 0;
      down = false;
    } catch (e) {
      if (!unreachable(e)) return;
      fails++;

      if (fails >= DOWN_AFTER && !down) {
        down = true;
        await notify(bb, {
          level: "error",
          title: "EWK Hub недоступен",
          body: `Уведомления о серверах не приходят, пока Hub не ответит. ${e instanceof Error ? e.message : String(e)}`.slice(
            0,
            180,
          ),
        });
      }

      return;
    }

    if (s.probes) {
      await runProbes(Number(s.probeInterval) || 30).catch((e: unknown) =>
        bb.log.warn(
          `локальные проверки: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
    }
  }

  bb.background.service("ewk-monitor", {
    async start(signal) {
      while (!signal.aborted) {
        // Не подключён к Hub — ждём молча.
        if (hub.connected())
          await tick().catch((e: unknown) =>
            bb.log.warn(
              `монитор: ${e instanceof Error ? e.message : String(e)}`,
            ),
          );

        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, TICK_MS);

          signal.addEventListener("abort", () => (clearTimeout(t), resolve()), {
            once: true,
          });
        });
      }
    },
  });
}
