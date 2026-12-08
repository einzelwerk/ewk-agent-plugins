// Слежка за деплоем задачи после «task review» агента: пока деплой в очереди или идёт, агенту не нужно
// опрашивать Hub — плагин сам напишет в тред, когда деплой закончится (или упадёт, или зависнет).
// Сообщения — только факты и следующий шаг: «продолжай по задаче» или «реши с человеком».
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { Hub } from "./hub";

/**
 * То, что нужно из «task deploys --json» (полная схема — в Hub, src/commands/task-deploys.ts).
 * Hub не выводит пустые поля (null, [], {}), поэтому всё, что может быть пустым, — необязательное.
 * status — сырой статус Coolify: finished, failed, queued, in_progress, cancelled-by-user…
 */
interface Item {
  uuid: string;
  status: string;
  commit?: string | null;
  createdAt: string;
  finishedAt?: string | null;
  cold?: string | null;
}

/** Обычное время деплоя, секунды. */
interface Stats {
  totalSec: number;
}

export interface DeployTarget {
  pr: { repo: string; number: number; base: string; mergedAt?: string | null };
  app: { uuid: string; name: string; environment?: string | null };
  state: "none" | "queued" | "building" | "cold" | "deployed" | "failed" | "cancelled";
  label: string;
  current?: Item | null;
  delivered?: Item | null;
  attempt?: number | null;
  history?: Item[];
  stats?: { recent?: Stats | null; all?: Stats | null };
  /** Когда идущий деплой обычно закончится. */
  etaAt?: string | null;
  stalled?: boolean;
}

/** Деплой задачи (после task review) или один деплой (после resource deploy/restart агента). */
interface Watch {
  threadId: string;
  taskId?: number;
  deployment?: string;
  since: number;
}

/** «deployment logs --json»: status — ключ Hub (finished, failed, cancelled, queued, in_progress), env — prod или stage. */
interface DeployLogJson {
  deployment: { uuid: string; status: string; createdAt: string; finishedAt?: string | null; durationSec?: number | null };
  app: { name: string; env?: "prod" | "stage" | null; environment?: string | null };
}

const KEY = "deploy-watches";
const EVERY_MS = 30_000;
const MAX_MS = 60 * 60_000;
/** Ещё не конец: ждём. */
const PENDING = new Set(["none", "queued", "building", "cold"]);
/**
 * Деплой по push после влития: Hub видит его обычно за минуту и ждёт до 3 минут (PUSH_DEPLOY_MS в Hub,
 * src/commands/task-review.ts). Дольше — автодеплой не сработал, ждать нечего: `task review` скажет, что делать.
 */
const PUSH_DEPLOY_MS = 3 * 60_000;

const FAILED_NEXT =
  "Прочитай лог и найди причину. Не перезапускай вслепую: тот же деплой без исправления упадёт снова; прод — только по указанию человека.";

/** Итог одного деплоя: null — ещё идёт. */
export function singleVerdict(d: DeployLogJson, since: number, now = Date.now()): string | null {
  const env = d.app.env ?? d.app.environment;
  const where = `${d.app.name}${env ? ` (${env})` : ""}`;
  const x = d.deployment;

  if (x.status === "finished") {
    const took =
      x.durationSec != null
        ? x.durationSec * 1000
        : x.finishedAt
          ? Date.parse(x.finishedAt) - Date.parse(x.createdAt)
          : null;

    return `Деплой ${where} прошёл в ${hm(x.finishedAt)}${took ? `: ${mins(took)}` : ""}. Продолжай по задаче.`;
  }

  if (x.status === "failed")
    return `Деплой ${where} упал в ${hm(x.finishedAt ?? x.createdAt)}. Лог — ewk deployment logs ${x.uuid} --errors.\n${FAILED_NEXT}`;
  // Hub отдаёт «cancelled»; /cancel/ ловит и сырой статус Coolify «cancelled-by-user».
  if (/cancel/.test(x.status)) return `Деплой ${where} отменён в Coolify. Сообщи человеку.`;
  if (now - since > MAX_MS) return `Деплой ${where} за час так и не закончился (${x.status}). Сообщи человеку.`;

  return null;
}

export const WATCH_NOTE =
  "Слежу за деплоем: напишу в этот тред, когда он закончится. Не опрашивай и не жди с --wait — заверши ход.";

const COLD: Record<string, string> = {
  stuck: "build-сервер не поднялся — повтора не было",
  "no-waker": "нет доступного build-сервера",
};

const hm = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleTimeString("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit" })
    : "—";

const mins = (ms: number) => `${Math.max(1, Math.round(ms / 60_000))} мин`;
const where = (t: DeployTarget) => `${t.app.name}${t.app.environment ? ` (${t.app.environment})` : ""}`;

/** Один деплой одного приложения — одной фразой, даже если в нём несколько PR задачи. */
function groups(targets: DeployTarget[]) {
  /** merged — последнее влитие среди PR группы, мс; 0 — неизвестно. */
  const out = new Map<string, { t: DeployTarget; prs: number[]; merged: number }>();

  for (const t of targets) {
    const key = [t.app.uuid, t.state, t.delivered?.uuid, t.current?.uuid, t.history?.[0]?.uuid].join("|");
    const merged = t.pr.mergedAt ? Date.parse(t.pr.mergedAt) || 0 : 0;
    const g = out.get(key);

    if (g) {
      g.prs.push(t.pr.number);
      g.merged = Math.max(g.merged, merged);
    } else out.set(key, { t, prs: [t.pr.number], merged });
  }

  return [...out.values()];
}

const withPrs = (prs: number[]) => `с PR #${prs.join(", #")}`;

function done({ t, prs }: { t: DeployTarget; prs: number[] }) {
  const d = t.delivered!;
  const took = d.finishedAt ? Date.parse(d.finishedAt) - Date.parse(d.createdAt) : null;
  const usual = t.stats?.recent ? ` (обычно ${mins(t.stats.recent.totalSec * 1000).replace(" мин", "")})` : "";
  const attempt = t.attempt && t.attempt > 1 ? `, ${t.attempt === 2 ? "со" : "с"} ${t.attempt}-й попытки` : "";

  return `Деплой ${where(t)} ${withPrs(prs)} прошёл в ${hm(d.finishedAt)}${took ? `: ${mins(took)}${usual}` : ""}${attempt}.`;
}

function failed({ t, prs }: { t: DeployTarget; prs: number[] }) {
  const d = t.history?.[0] ?? t.current;

  if (!d) return `Деплой ${where(t)} ${withPrs(prs)} упал: ${t.label}.`;
  const cold = d.cold && COLD[d.cold] ? ` — ${COLD[d.cold]}` : "";

  return `Деплой ${where(t)} ${withPrs(prs)} упал в ${hm(d.finishedAt ?? d.createdAt)}${d.commit && d.commit !== "HEAD" ? ` (коммит ${d.commit.slice(0, 7)})` : ""}${cold}.${d.cold ? "" : ` Лог — ewk deployment logs ${d.uuid} --errors.`}`;
}

/** Деплоя по push так и нет, хотя Hub ждёт его не дольше PUSH_DEPLOY_MS после влития. */
const late = (g: { t: DeployTarget; merged: number }, now: number) =>
  g.t.state === "none" && g.merged > 0 && now - g.merged > PUSH_DEPLOY_MS;

/** Что сказать треду сейчас; null — ждём дальше. */
export function verdict(targets: DeployTarget[], since: number, taskId: number, now = Date.now()): string | null {
  if (!targets.length) return "";
  const g = groups(targets);
  const bad = g.filter((x) => x.t.state === "failed");
  const ok = () => g.filter((x) => x.t.state === "deployed").map(done);

  if (bad.length) return [...bad.map(failed), ...ok(), FAILED_NEXT].join("\n");

  if (g.every((x) => x.t.state === "deployed")) return [...g.map(done), "Продолжай по задаче."].join("\n");

  // Ждать нечего: деплой отменён и нового нет, или деплой по push не пришёл. Сначала дождёмся идущих.
  const stuck = g.filter((x) => x.t.state === "cancelled" || late(x, now));

  if (stuck.length && !g.some((x) => PENDING.has(x.t.state) && !late(x, now))) {
    return [
      ...stuck.map(({ t, prs }) =>
        t.state === "cancelled"
          ? `Деплой ${where(t)} ${withPrs(prs)}: ${t.label}.`
          : `Деплой ${where(t)} ${withPrs(prs)} по push не пришёл за ${PUSH_DEPLOY_MS / 60_000} мин после влития.`,
      ),
      ...ok(),
      `Выполни ewk task review ${taskId} --dry-run: Hub скажет, что делать дальше.`,
    ].join("\n");
  }

  const stalled = g.filter((x) => x.t.stalled);

  if (stalled.length)
    return [...stalled.map(({ t, prs }) => `Деплой ${where(t)} ${withPrs(prs)}: ${t.label}.`), "Сообщи человеку."].join(
      "\n",
    );

  if (now - since > MAX_MS) {
    return [
      ...g
        .filter((x) => PENDING.has(x.t.state))
        .map(({ t, prs }) => `Деплой ${where(t)} ${withPrs(prs)} за час так и не закончился: ${t.label}.`),
      "Сообщи человеку.",
    ].join("\n");
  }

  return null;
}

export function deployWatcher(bb: BbPluginApi, hub: Hub) {
  let watches: Watch[] | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let busy = false;

  const load = async () => (watches ??= (await bb.storage.kv.get<Watch[]>(KEY).catch(() => null)) ?? []);
  const save = () => bb.storage.kv.set(KEY, watches ?? []).catch(() => undefined);

  const deploys = async (taskId: number): Promise<DeployTarget[]> => {
    const r = await hub.run(["task", "deploys", String(taskId), "--json"], "agent");

    if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim());

    return ((r.data ?? JSON.parse(r.stdout)) as { targets: DeployTarget[] }).targets;
  };

  const one = async (uuid: string): Promise<DeployLogJson> => {
    const r = await hub.run(["deployment", "logs", uuid, "--limit", "10", "--json"], "agent");

    if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim());

    return (r.data ?? JSON.parse(r.stdout)) as DeployLogJson;
  };

  const send = (threadId: string, text: string) =>
    bb.sdk.threads.send({ threadId, mode: "queue-if-active", input: [{ type: "text", text: `EWK Hub: ${text}`, mentions: [] }] });

  const tick = async () => {
    if (busy) return;
    busy = true;

    try {
      const list = await load();

      for (const w of [...list]) {
        let say: string | null;

        try {
          say = w.deployment
            ? singleVerdict(await one(w.deployment), w.since)
            : verdict(await deploys(w.taskId!), w.since, w.taskId!);
        } catch {
          // Hub недоступен — подождём, но не дольше часа.
          say = Date.now() - w.since > MAX_MS ? "" : null;
        }

        if (say === null) continue;
        if (say) await send(w.threadId, say).catch(() => undefined);
        watches = (watches ?? []).filter((x) => x !== w);
        await save();
      }
    } finally {
      busy = false;
      if (!watches?.length && timer) {
        clearInterval(timer);
        timer = null;
      }
    }
  };

  const start = () => {
    timer ??= setInterval(() => void tick(), EVERY_MS);
  };

  // Слежка переживает перезапуск плагина.
  void load().then((l) => l.length && start());

  return {
    /** Начать следить (Hub ответил «ждать»), если деплой задачи ещё не закончился. true — следим, агент завершает ход. */
    async watch(threadId: string, taskId: number): Promise<boolean> {
      const targets = await deploys(taskId).catch(() => []);

      if (!targets.some((t) => PENDING.has(t.state))) return false;
      const list = await load();

      if (!list.some((w) => w.threadId === threadId && w.taskId === taskId)) {
        list.push({ threadId, taskId, since: Date.now() });
        await save();
      }

      start();

      return true;
    },

    /** Следить за одним деплоем, запущенным агентом (resource deploy/restart). */
    async watchDeployment(threadId: string, deployment: string): Promise<boolean> {
      const list = await load();

      if (!list.some((w) => w.threadId === threadId && w.deployment === deployment)) {
        list.push({ threadId, deployment, since: Date.now() });
        await save();
      }

      start();

      return true;
    },
  };
}
