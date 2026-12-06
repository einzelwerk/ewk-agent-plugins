// Деплой задачи треда: строка в карточке треда («Деплой stage ≈ 13:37»), плашка над полем ввода и вкладка «Деплой»
// в боковой панели. Человеку важно одно — когда задеплоится: одно время и одна полоса, без очереди и сборки по
// отдельности. Данные — «weeek task deploys» из Hub (нужен доступ к Coolify).
import { useEffect, useState, type ReactNode } from "react";
import {
  experimental_InfoList as InfoList,
  experimental_InfoListRow as InfoListRow,
  experimental_InfoSection as InfoSection,
  experimental_ThreadContextCardRow as CardRow,
  experimental_useAppPanel as useAppPanel,
  experimental_useRpcQuery as useRpcQuery,
  type ExperimentalThreadContextCardProps,
  type ExperimentalThreadContextSegmentProps,
  type ExperimentalThreadInfoProps,
  type ExperimentalThreadTabProps,
  type JsonValue,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { useTick } from "./actions";
import { ErrorBox, Ext, Loading, Muted } from "./common";
import { useEwk } from "./data";

type State = "none" | "queued" | "building" | "cold" | "deployed" | "failed" | "cancelled";

interface Item {
  uuid: string;
  status: string;
  commit: string | null;
  message: string | null;
  trigger: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  cold: string | null;
  withPr: boolean;
  url: string | null;
}

interface Stats {
  count: number;
  queueMs: number;
  buildMs: number;
  totalMs: number;
  p90Ms: number;
}

interface Target {
  pr: { repo: string; number: number; title: string | null; base: string; mergedAt: string | null };
  app: {
    uuid: string;
    name: string;
    project: string | null;
    environment: string | null;
    domains: string[];
    url: string | null;
  };
  state: State;
  label: string;
  current: Item | null;
  delivered: Item | null;
  attempt: number | null;
  history: Item[];
  stats: { recent: Stats | null; all: Stats | null };
  eta: string | null;
  stalled: boolean;
}

interface Deploys {
  targets: Target[];
  missing: string[];
}

export const DEPLOY_TAB = { id: "ewk-deploy", context: { kind: "thread" as const }, availability: "action" as const };

const BUSY: State[] = ["queued", "building", "cold", "none"];

const TRIGGER: Record<string, string> = {
  push: "по push",
  api: "через API",
  manual: "вручную",
  pr: "превью PR",
  rollback: "откат",
  restart: "перезапуск",
};

const COLD: Record<string, string> = {
  waiting: "сервер сборки просыпается",
  retried: "сервер сборки просыпался",
  stuck: "сервер сборки не проснулся",
  "no-waker": "нет доступного сервера сборки",
};

const STATE: Record<State, { text: string; icon: string; tone: string }> = {
  none: { text: "ждём деплой", icon: "Clock", tone: "text-muted-foreground" },
  queued: { text: "в очереди", icon: "Clock", tone: "text-amber-600 dark:text-amber-400" },
  building: { text: "идёт", icon: "ArrowReloadHorizontal", tone: "text-sky-600 dark:text-sky-400" },
  cold: { text: "сервер сборки просыпается", icon: "ArrowReloadHorizontal", tone: "text-sky-600 dark:text-sky-400" },
  deployed: { text: "задеплоен", icon: "CircleCheck", tone: "text-emerald-600 dark:text-emerald-400" },
  failed: { text: "упал", icon: "CircleX", tone: "text-destructive" },
  cancelled: { text: "отменён", icon: "CircleX", tone: "text-muted-foreground" },
};

// Что показать одной строкой, если приложений несколько: сначала то, что требует внимания.
const RANK: Record<State, number> = { failed: 0, building: 1, cold: 2, queued: 3, none: 4, cancelled: 5, deployed: 6 };

const hm = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "—";

const dayHm = (iso: string) => {
  const d = new Date(iso);

  return d.toDateString() === new Date().toDateString()
    ? hm(iso)
    : `${d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })} ${hm(iso)}`;
};

const dur = (ms: number) => {
  const m = Math.round(ms / 60_000);

  if (m < 1) return "<1 мин";
  if (m < 60) return `${m} мин`;

  return `${Math.floor(m / 60)} ч ${String(m % 60).padStart(2, "0")} мин`;
};

const env = (t: Target) => t.app.environment ?? t.pr.base;

/** Задача треда и её деплой; пока деплой идёт — перечитываем раз в 15 с. */
function useThreadDeploys(threadId: string) {
  const link = useRpcQuery({ contract: rpcContract, method: "thread.task", input: { threadId } });
  const id = link.data?.taskId ?? null;
  const q = useEwk<Deploys>(id ? ["weeek", "task", "deploys", String(id)] : null);
  const busy = Boolean(q.data?.targets.some((t) => BUSY.includes(t.state)));
  const { reload } = q;

  useEffect(() => {
    if (!id) return;
    const every = setInterval(() => document.visibilityState === "visible" && reload(), busy ? 15_000 : 120_000);

    return () => clearInterval(every);
  }, [id, busy, reload]);

  return { id, ...q, busy };
}

/** Самое важное из целей: упавший, идущий, в очереди… — и сколько приложений всего. */
function headline(targets: Target[]) {
  const sorted = [...targets].sort((a, b) => RANK[a.state] - RANK[b.state]);

  return { t: sorted[0]!, apps: new Set(targets.map((t) => t.app.uuid)).size };
}

/** Последний прошедший деплой (перезапуск после доставки PR — тоже): человеку важно, что сейчас на сервере. */
const lastOk = (t: Target) => t.history.find((d) => d.status === "finished") ?? t.delivered!;

/** Через сколько закончится по прогнозу Hub; null — прогноза нет (мало истории). */
function etaOf(t: Target, now: number) {
  if (!t.eta || !t.current) return null;
  const start = Date.parse(t.current.createdAt);
  const end = Date.parse(t.eta);

  return { end, left: end - now, part: Math.min(1, Math.max(0.03, (now - start) / Math.max(1, end - start))) };
}

/** Коротко для строки в карточке треда: «≈ 13:37», «13:36», «упал 10:30». */
function Short({ t }: { t: Target }) {
  useTick(BUSY.includes(t.state));
  const eta = etaOf(t, Date.now());

  switch (t.state) {
    case "queued":
    case "building":
      if (t.stalled) return <>дольше обычного</>;

      return eta && eta.left > 0 ? <>≈ {hm(t.eta)}</> : <>вот-вот</>;
    case "deployed":
      return <>{hm(lastOk(t).finishedAt)}</>;
    case "failed":
      return <>упал {hm(t.history[0]?.finishedAt ?? t.history[0]?.createdAt)}</>;
    case "cold":
      return <>сервер сборки просыпается</>;
    default:
      return <>{STATE[t.state].text}</>;
  }
}

function StateIcon({ state, className }: { state: State; className?: string }) {
  const s = STATE[state];

  return (
    <Icon
      name={s.icon}
      className={cn(
        "size-3.5 shrink-0",
        s.tone,
        (state === "building" || state === "cold") && "motion-safe:animate-spin",
        className,
      )}
    />
  );
}

function useOpenTab(taskId: number | null) {
  const panel = useAppPanel();

  return () => {
    if (taskId) panel.openTab({ tab: DEPLOY_TAB, params: { taskId }, title: `Деплой #${taskId}` });
  };
}

/** Строка в карточке треда: «Деплой stage ≈ 13:37». Нет влитых PR с деплоем — не видна. */
export function DeployCardRow({ threadId }: ExperimentalThreadContextCardProps) {
  const { id, data } = useThreadDeploys(threadId);
  const open = useOpenTab(id);

  if (!id || !data?.targets.length) return null;
  const { t, apps } = headline(data.targets);

  return (
    <CardRow
      icon="Zap"
      label={
        <span className="truncate">
          Деплой {env(t)}
          {apps > 1 ? <span className="text-muted-foreground"> +{apps - 1}</span> : null}
        </span>
      }
      title={`${t.app.name}: ${STATE[t.state].text} — подробнее`}
      trailing={
        <span className={cn("inline-flex items-center gap-1 tabular-nums", STATE[t.state].tone)}>
          <StateIcon state={t.state} />
          <Short t={t} />
        </span>
      }
      onClick={open}
    />
  );
}

/** То же над полем ввода, где карточки нет. */
export function DeployBanner({ threadId }: ExperimentalThreadContextSegmentProps) {
  const { id, data } = useThreadDeploys(threadId);
  const open = useOpenTab(id);

  if (!id || !data?.targets.length) return null;
  const { t } = headline(data.targets);

  return (
    <button
      type="button"
      onClick={open}
      title={`${t.app.name}: ${STATE[t.state].text} — подробнее`}
      className="inline-flex min-w-0 items-center gap-1.5 rounded-md px-1 text-xs hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <StateIcon state={t.state} />
      <span className="truncate tabular-nums">
        {env(t)} <Short t={t} />
      </span>
    </button>
  );
}

// ── вкладка: ответ одной строкой и лента событий ──

/** «Merge pull request #112 from org/fix/x» → «#112 · fix/x». */
const commitText = (d: Item) => {
  if (d.commit === "HEAD") return null;
  const m = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)/.exec(d.message ?? "");

  return m ? `#${m[1]} · ${m[2]}` : (d.message ?? d.commit?.slice(0, 7) ?? null);
};

type Node = "merge" | "start" | "done" | "failed" | "sleep" | "cancelled" | "now" | "eta" | "stalled";

interface Ev {
  key: string;
  at: string | null;
  /** Время подписью слева: «≈ 13:37» у прогноза. */
  time?: string;
  node: Node;
  title: ReactNode;
  detail?: ReactNode;
  url?: string | null;
}

function Dot({ node }: { node: Node }) {
  switch (node) {
    case "done":
      return <Icon name="CircleCheck" className="size-4 text-emerald-500" />;
    case "failed":
      return <Icon name="CircleX" className="size-4 text-destructive" />;
    case "merge":
      return <Icon name="GitPullRequest" className="size-3.5 text-violet-500 dark:text-violet-400" />;
    case "now":
      return (
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full rounded-full bg-sky-500 opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2.5 rounded-full bg-sky-500" />
        </span>
      );
    case "stalled":
      return <span className="size-2.5 rounded-full bg-amber-500" />;
    case "eta":
      return <span className="size-2.5 rounded-full border border-dashed border-muted-foreground" />;
    case "start":
      return <span className="size-2.5 rounded-full border-2 border-muted-foreground/70 bg-background" />;
    default:
      return <span className="size-2 rounded-full bg-muted-foreground/40" />;
  }
}

/** Лента: время слева, линия с точками, событие справа. Будущее (прогноз) — пунктиром. */
function Timeline({ events }: { events: Ev[] }) {
  return (
    <ol className="text-xs">
      {events.map((e, i) => {
        const last = i === events.length - 1;
        const nextFuture = events[i + 1]?.node === "eta";

        const body = (
          <>
            <span
              className={cn(
                "pt-0.5 text-right tabular-nums text-muted-foreground",
                e.node === "eta" && "text-foreground",
              )}
            >
              {e.time ?? (e.at ? hm(e.at) : "")}
            </span>
            <span className="flex flex-col items-center">
              <span className="flex h-5 items-center">
                <Dot node={e.node} />
              </span>
              {!last ? (
                <span
                  className={cn("w-px flex-1", nextFuture ? "border-l border-dashed border-border" : "bg-border")}
                  aria-hidden
                />
              ) : null}
            </span>
            <span className={cn("min-w-0 pb-3", last && "pb-0")}>
              <span
                className={cn(
                  "block pt-0.5",
                  e.node === "done" || e.node === "failed" || e.node === "eta" || e.node === "now" || e.node === "stalled"
                    ? "font-medium text-foreground"
                    : "text-foreground/90",
                  (e.node === "cancelled" || e.node === "sleep") && "font-normal text-muted-foreground",
                  e.node === "failed" && "text-destructive",
                  e.node === "stalled" && "text-amber-600 dark:text-amber-400",
                )}
              >
                {e.title}
              </span>
              {e.detail ? <span className="block truncate text-muted-foreground">{e.detail}</span> : null}
            </span>
          </>
        );

        const row = "grid grid-cols-[3rem_1rem_minmax(0,1fr)] gap-x-2.5 rounded-md";

        return (
          <li key={e.key}>
            {e.url ? (
              <Ext
                href={e.url}
                className={cn(row, "-mx-1.5 px-1.5 text-foreground transition-colors hover:bg-state-hover hover:no-underline")}
              >
                {body}
              </Ext>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** События деплоя по порядку: влития PR, попытки деплоя, сейчас и прогноз. */
function eventsOf(t: Target, prs: Target[], now: number): Ev[] {
  const out: Ev[] = [];
  const [owner, repo] = t.pr.repo.split("/");

  for (const p of prs) {
    if (!p.pr.mergedAt) continue;
    out.push({
      key: `m${p.pr.number}`,
      at: p.pr.mergedAt,
      node: "merge",
      title: `PR #${p.pr.number} влит в ${p.pr.base}`,
      detail: p.pr.title ?? undefined,
      url: `https://github.com/${owner}/${repo}/pull/${p.pr.number}`,
    });
  }

  // Отмены подряд (их сменили новые push) — одним событием.
  let cancelled = 0;

  for (const d of [...t.history].reverse()) {
    if (/cancel/.test(d.status)) {
      cancelled++;
      continue;
    }

    if (cancelled) {
      out.push({
        key: `c${d.uuid}`,
        at: null,
        node: "cancelled",
        title: cancelled > 1 ? `${cancelled} деплоя отменены — пришли новые push` : "Деплой отменён — пришёл новый push",
      });
      cancelled = 0;
    }

    const what = commitText(d);
    const how = d.trigger && d.trigger !== "push" ? TRIGGER[d.trigger] : null;
    const took = d.finishedAt ? Date.parse(d.finishedAt) - Date.parse(d.createdAt) : null;

    // Сервер сборки спал, а повтор пришёл — это не провал, а одна строка.
    if (d.status === "failed" && d.cold === "retried") {
      out.push({ key: d.uuid, at: d.createdAt, node: "sleep", title: "Сервер сборки спал — Coolify повторил деплой", url: d.url });
      continue;
    }

    out.push({
      key: `s${d.uuid}`,
      at: d.createdAt,
      node: "start",
      title: "Деплой запущен",
      detail: [what, how].filter(Boolean).join(" · ") || undefined,
      url: d.url,
    });

    if (d.status === "finished") {
      out.push({
        key: `f${d.uuid}`,
        at: d.finishedAt,
        node: "done",
        title: `Задеплоен на ${env(t)}`,
        detail: took !== null ? `за ${dur(took)}` : undefined,
        url: d.url,
      });
    } else if (d.status === "failed") {
      const cold = d.cold === "waiting";

      out.push({
        key: `f${d.uuid}`,
        at: d.finishedAt ?? d.createdAt,
        node: cold ? "now" : "failed",
        title: cold ? "Сервер сборки просыпается" : "Деплой упал",
        detail: cold
          ? "Coolify сам повторит деплой, обычно через минуту"
          : d.cold
            ? COLD[d.cold]
            : d.commit && d.commit !== "HEAD"
              ? `коммит ${d.commit.slice(0, 7)} — подробности в Coolify`
              : "подробности в Coolify",
        url: d.url,
      });
    } else if (BUSY.includes(stateOf(d))) {
      const eta = etaOf(t, now);
      const running = now - Date.parse(d.createdAt);

      out.push({
        key: `n${d.uuid}`,
        at: new Date(now).toISOString(),
        time: "сейчас",
        node: t.stalled ? "stalled" : "now",
        title: t.stalled ? `Идёт ${dur(running)} — дольше обычного` : `Идёт ${dur(running)}`,
        detail: t.stalled ? "похоже, завис — проверьте в Coolify" : undefined,
        url: d.url,
      });

      if (eta && !t.stalled) {
        out.push({
          key: "eta",
          at: t.eta,
          time: eta.left > 0 ? `≈ ${hm(t.eta)}` : "вот-вот",
          node: "eta",
          title: `Задеплоится на ${env(t)}`,
          detail: t.stats.recent ? `обычно деплой занимает ${dur(t.stats.recent.totalMs)}` : undefined,
        });
      }
    }
  }

  if (cancelled)
    out.push({ key: "c-last", at: null, node: "cancelled", title: "Деплой отменён — ждём новый" });

  if (t.state === "none")
    out.push({ key: "wait", at: null, node: "eta", title: "Ждём запуск деплоя", detail: "Hub увидит его в течение минуты" });

  return out;
}

const stateOf = (d: Item): State =>
  d.status === "finished"
    ? "deployed"
    : d.status === "failed"
      ? d.cold === "waiting"
        ? "cold"
        : "failed"
      : d.status === "queued"
        ? "queued"
        : d.status === "in_progress"
          ? "building"
          : "cancelled";

/** Ответ одной строкой: когда задеплоится или что случилось. */
function headlineText(t: Target, now: number): string {
  const eta = etaOf(t, now);

  switch (t.state) {
    case "deployed":
      return `Задеплоен в ${hm(lastOk(t).finishedAt)}${t.attempt && t.attempt > 1 ? `, ${t.attempt === 2 ? "со" : "с"} ${t.attempt}-й попытки` : ""}`;
    case "queued":
    case "building":
      if (t.stalled) return "Идёт дольше обычного";

      return eta && eta.left > 0 ? `Задеплоится примерно в ${hm(t.eta)}` : "Вот-вот задеплоится";
    case "cold":
      return "Сервер сборки просыпается";
    case "failed":
      return `Упал в ${hm(t.history[0]?.finishedAt ?? t.history[0]?.createdAt)}`;
    case "cancelled":
      return "Деплой отменён";
    default:
      return "Ждём деплой";
  }
}

const publicDomain = (domains: string[]) => domains.find((d) => !/:\d+$/.test(d.replace(/^https?:\/\//, "")));

function TargetBlock({ t, prs }: { t: Target; prs: Target[] }) {
  useTick(BUSY.includes(t.state));
  const [all, setAll] = useState(false);
  const site = publicDomain(t.app.domains);
  const now = Date.now();
  const events = eventsOf(t, prs, now);
  const hidden = all ? 0 : Math.max(0, events.length - 8);
  const s = t.stats.recent;
  const a = t.stats.all;

  return (
    <section className="space-y-4 py-5 first:pt-0">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0 truncate text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{t.app.name}</span> · {env(t)}
        </div>
        <div className="flex shrink-0 items-center gap-3 text-xs">
          {site ? (
            <Ext href={site} className="text-muted-foreground">
              Открыть {env(t)} <Icon name="ExternalLink" className="inline size-3" />
            </Ext>
          ) : null}
          {t.app.url ? (
            <Ext href={t.app.url} className="text-muted-foreground">
              Coolify <Icon name="ExternalLink" className="inline size-3" />
            </Ext>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <StateIcon state={t.state} className="size-[18px]" />
        <span className="text-base font-medium tabular-nums">{headlineText(t, now)}</span>
      </div>

      <div>
        {hidden ? (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="mb-2 ml-[3.625rem] text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            Ещё {hidden} событий раньше
          </button>
        ) : null}
        <Timeline events={events.slice(hidden)} />
      </div>

      {s ? (
        <div
          className="text-xs text-muted-foreground"
          title={`Медиана ${s.count} последних успешных деплоев${a && a.count > s.count ? `; за 90 дней — ${dur(a.totalMs)} (${a.count})` : ""}`}
        >
          Обычно деплой {env(t)} занимает {dur(s.totalMs)}
        </div>
      ) : null}
    </section>
  );
}

/** Вкладка «Деплой» в боковой панели треда. */
export function DeployTab({ threadId, params }: ExperimentalThreadTabProps & { params: JsonValue | null }) {
  const fromParams = (params as { taskId?: number } | null)?.taskId ?? null;
  const fromThread = useThreadDeploys(threadId);
  const other = fromParams && fromParams !== fromThread.id;
  const own = useEwk<Deploys>(other ? ["weeek", "task", "deploys", String(fromParams)] : null);
  const q = other ? own : fromThread;
  const taskId = fromParams ?? fromThread.id;

  if (!taskId) return <Muted className="p-4">Тред не привязан к задаче Weeek.</Muted>;
  if (q.error) return <ErrorBox text={q.error} />;
  if (!q.data) return <Loading what="деплой" />;

  // Один деплой одного приложения — одним блоком, даже если в нём несколько PR задачи.
  const blocks = new Map<string, { t: Target; prs: Target[] }>();

  for (const t of [...q.data.targets].sort((x, y) => RANK[x.state] - RANK[y.state])) {
    const key = [t.app.uuid, t.state, t.delivered?.uuid, t.current?.uuid, t.history[0]?.uuid].join("|");
    const b = blocks.get(key);

    if (b) b.prs.push(t);
    else blocks.set(key, { t, prs: [t] });
  }

  return (
    <div className="divide-y p-4">
      {[...blocks.values()].map((b) => (
        <TargetBlock key={`${b.t.app.uuid}-${b.prs.map((p) => p.pr.number).join(",")}`} t={b.t} prs={b.prs} />
      ))}
      {!q.data.targets.length ? <Muted>Влитых PR с деплоем в Coolify пока нет.</Muted> : null}
      {q.data.missing.map((m) => (
        <Muted key={m} className="py-3">
          {m}: Hub не видит в Coolify приложения из этой ветки.
        </Muted>
      ))}
    </div>
  );
}

// ── вкладка Info: раздел «Деплой» рядом с «Задачей Weeek», как «Commits» ──

const DOT: Record<State, string> = {
  deployed: "bg-emerald-500",
  failed: "bg-destructive",
  queued: "bg-amber-500",
  building: "bg-sky-500 motion-safe:animate-pulse",
  cold: "bg-sky-500 motion-safe:animate-pulse",
  none: "bg-muted-foreground/40",
  cancelled: "bg-muted-foreground/40",
};

/** «14:51 · 1 мин», «≈ 14:59», «упал 14:51». */
function rowTrailing(d: Item, t: Target, now: number) {
  const st = stateOf(d);

  if (BUSY.includes(st) && d.uuid === t.current?.uuid) {
    const eta = etaOf(t, now);

    return eta && eta.left > 0 && !t.stalled ? `≈ ${hm(t.eta)}` : `идёт ${dur(now - Date.parse(d.createdAt))}`;
  }

  if (st === "deployed" && d.finishedAt) return `${dayHm(d.createdAt)} · ${dur(Date.parse(d.finishedAt) - Date.parse(d.createdAt))}`;

  return dayHm(d.createdAt);
}

export function ThreadDeploySection({ threadId }: ExperimentalThreadInfoProps) {
  const { id, data } = useThreadDeploys(threadId);
  const open = useOpenTab(id);
  const busy = Boolean(data?.targets.some((t) => BUSY.includes(t.state)));

  useTick(busy);

  if (!id || !data?.targets.length) return null;
  const now = Date.now();
  const { t } = headline(data.targets);

  // Деплои всех приложений задачи после влития, новые сверху, без повторов (несколько PR — один деплой).
  const seen = new Set<string>();
  const rows: Array<{ d: Item; t: Target }> = [];

  for (const x of data.targets) {
    for (const d of x.history) {
      if (seen.has(d.uuid) || /cancel/.test(d.status) || d.cold === "retried") continue;
      seen.add(d.uuid);
      rows.push({ d, t: x });
    }
  }

  rows.sort((a, b) => Date.parse(b.d.createdAt) - Date.parse(a.d.createdAt));
  const apps = new Set(data.targets.map((x) => x.app.uuid)).size;

  return (
    <InfoSection
      label="Деплой"
      count={rows.length || undefined}
      trailing={
        <span className={cn("inline-flex items-center gap-1 text-xs tabular-nums", STATE[t.state].tone)}>
          <StateIcon state={t.state} />
          <Short t={t} />
        </span>
      }
    >
      {rows.length ? (
        <InfoList
          items={rows}
          getKey={(r) => r.d.uuid}
          renderItem={({ d, t: x }) => {
            const st = stateOf(d);

            return (
              <InfoListRow
                leading={<span className={cn("block size-2 rounded-full", DOT[st])} />}
                leadingLabel={STATE[st].text}
                name={commitText(d) ?? (d.cold ? COLD[d.cold] : "деплой")}
                title={`${x.app.name} · ${env(x)}: ${STATE[st].text}`}
                context={
                  [apps > 1 ? env(x) : null, d.trigger && d.trigger !== "push" ? TRIGGER[d.trigger] : null]
                    .filter(Boolean)
                    .join(" · ") || undefined
                }
                trailing={
                  <span
                    className={cn("text-xs tabular-nums", BUSY.includes(st) ? STATE[st].tone : "text-muted-foreground")}
                  >
                    {rowTrailing(d, x, now)}
                  </span>
                }
                onSelect={open}
              />
            );
          }}
        />
      ) : null}
    </InfoSection>
  );
}
