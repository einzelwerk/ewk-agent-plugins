// Деплой задачи треда: строка в карточке треда («Деплой stage ≈ 13:37»), плашка над полем ввода и вкладка «Деплой»
// в боковой панели. Человеку важно одно — когда задеплоится: одно время и одна полоса, без очереди и сборки по
// отдельности. Данные — «weeek task deploys» из Hub (нужен доступ к Coolify).
import { useEffect, useState } from "react";
import {
  experimental_ThreadContextCardRow as CardRow,
  experimental_useAppPanel as useAppPanel,
  experimental_useRpcQuery as useRpcQuery,
  type ExperimentalThreadContextCardProps,
  type ExperimentalThreadContextSegmentProps,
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
      return <>{hm(t.delivered!.finishedAt)}</>;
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

// ── вкладка ──

/** «Merge pull request #112 from org/fix/x» → «#112 · fix/x». */
const commitText = (d: Item) => {
  if (d.commit === "HEAD") return "код не получен";
  const m = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)/.exec(d.message ?? "");

  return m ? `#${m[1]} · ${m[2]}` : (d.message ?? d.commit?.slice(0, 7) ?? "");
};

const DOT: Record<State, string> = {
  deployed: "bg-emerald-500",
  failed: "bg-destructive",
  queued: "bg-amber-500",
  building: "bg-sky-500",
  cold: "bg-sky-500",
  none: "bg-muted-foreground/40",
  cancelled: "bg-muted-foreground/40",
};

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

function HistoryRow({ d }: { d: Item }) {
  const state = stateOf(d);
  const took = d.finishedAt ? Date.parse(d.finishedAt) - Date.parse(d.createdAt) : null;

  const facts = [
    took !== null && state === "deployed" ? dur(took) : null,
    d.cold ? COLD[d.cold] : state === "failed" ? "упал" : null,
    d.trigger && d.trigger !== "push" ? (TRIGGER[d.trigger] ?? d.trigger) : null,
  ].filter(Boolean);

  const body = (
    <>
      <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", DOT[state])} aria-hidden />
      <span className="w-[5.5rem] shrink-0 tabular-nums text-muted-foreground">
        {dayHm(d.createdAt)}
        {d.finishedAt && state !== "failed" ? `–${hm(d.finishedAt)}` : ""}
      </span>
      <span className="min-w-0 flex-1 truncate">{commitText(d)}</span>
      {facts.length ? <span className="shrink-0 text-muted-foreground">{facts.join(" · ")}</span> : null}
    </>
  );

  const row = "flex items-start gap-2 rounded-md px-2 py-1 text-xs";

  return d.url ? (
    <Ext
      href={d.url}
      className={cn(row, "text-foreground transition-colors hover:bg-state-hover hover:no-underline", !d.withPr && "opacity-60")}
    >
      {body}
    </Ext>
  ) : (
    <div className={cn(row, !d.withPr && "opacity-60")}>{body}</div>
  );
}

/** Главное: когда задеплоится или что случилось. Одно время, одна полоса. */
function Status({ t }: { t: Target }) {
  useTick(BUSY.includes(t.state));
  const now = Date.now();
  const eta = etaOf(t, now);
  const usual = t.stats.recent ? `обычно ${dur(t.stats.recent.totalMs)}` : null;
  const last = t.history[0];

  let title: string;
  let meta: string | null = null;
  let link: { href: string; text: string } | null = null;

  switch (t.state) {
    case "deployed": {
      const d = t.delivered!;
      const took = d.finishedAt ? Date.parse(d.finishedAt) - Date.parse(d.createdAt) : null;

      title = `Задеплоен в ${hm(d.finishedAt)}`;
      meta = [
        took !== null ? `за ${dur(took)}` : null,
        t.attempt && t.attempt > 1 ? `${t.attempt === 2 ? "со" : "с"} ${t.attempt}-й попытки` : null,
      ]
        .filter(Boolean)
        .join(", ");
      break;
    }

    case "queued":
    case "building":
      if (t.stalled) {
        title = "Идёт дольше обычного";
        meta = `запущен в ${hm(t.current!.createdAt)}${usual ? `, ${usual}` : ""} — похоже, завис`;
      } else if (eta && eta.left > 0) {
        title = `Задеплоится примерно в ${hm(t.eta)}`;
        meta = `через ${dur(eta.left)}`;
      } else {
        title = eta ? "Вот-вот задеплоится" : "Деплой идёт";
        meta = `запущен в ${hm(t.current!.createdAt)}${usual ? `, ${usual}` : ""}`;
      }

      break;
    case "cold":
      title = "Сервер сборки просыпается";
      meta = "Coolify сам повторит деплой, обычно через минуту";
      break;
    case "failed":
      title = `Упал в ${hm(last?.finishedAt ?? last?.createdAt)}`;
      meta = [
        last?.commit && last.commit !== "HEAD" ? `коммит ${last.commit.slice(0, 7)}` : null,
        last?.cold ? COLD[last.cold] : null,
      ]
        .filter(Boolean)
        .join(" · ");
      link = last?.url ? { href: last.url, text: "Открыть деплой в Coolify" } : null;
      break;
    case "cancelled":
      title = "Деплой отменён";
      meta = "ждём новый — обычно его запускает следующий push";
      break;
    default:
      title = "Ждём деплой";
      meta = "PR влит — Hub увидит деплой в течение минуты";
  }

  const bar = (t.state === "queued" || t.state === "building") && eta;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <StateIcon state={t.state} className="size-4" />
        <span className="text-sm font-medium tabular-nums">{title}</span>
      </div>
      {meta ? <div className="pl-6 text-xs tabular-nums text-muted-foreground">{meta}</div> : null}
      {bar ? (
        <div
          className="ml-6 h-1 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Деплой относительно обычного времени"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(eta.part * 100)}
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-700 ease-out",
              t.stalled || eta.left <= 0 ? "bg-amber-500" : "bg-sky-500",
            )}
            style={{ width: `${eta.part * 100}%` }}
          />
        </div>
      ) : null}
      {link ? (
        <div className="pl-6 text-xs">
          <Ext href={link.href}>
            {link.text} <Icon name="ExternalLink" className="inline size-3" />
          </Ext>
        </div>
      ) : null}
    </div>
  );
}

const publicDomain = (domains: string[]) => domains.find((d) => !/:\d+$/.test(d.replace(/^https?:\/\//, "")));

function TargetBlock({ t, prs }: { t: Target; prs: number[] }) {
  const [all, setAll] = useState(false);
  const [owner, repo] = t.pr.repo.split("/");
  const site = publicDomain(t.app.domains);

  // Отмены подряд (их сменили новые push) — одной строкой.
  const rows: Array<Item | number> = [];

  for (const d of t.history) {
    const last = rows[rows.length - 1];

    if (!/cancel/.test(d.status)) rows.push(d);
    else if (typeof last === "number") rows[rows.length - 1] = last + 1;
    else rows.push(1);
  }

  const shown = all ? rows : rows.slice(0, 5);
  const s = t.stats.recent;
  const a = t.stats.all;

  return (
    <section className="space-y-4 py-4 first:pt-0">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">
            {t.app.name} <span className="font-normal text-muted-foreground">· {env(t)}</span>
          </div>
          <div className="truncate text-xs text-muted-foreground">
            PR{" "}
            {prs.map((n, i) => (
              <span key={n}>
                {i ? " " : ""}
                <Ext href={`https://github.com/${owner}/${repo}/pull/${n}`} className="text-muted-foreground">
                  #{n}
                </Ext>
              </span>
            ))}{" "}
            → {t.pr.base}
          </div>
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

      <Status t={t} />

      {rows.length ? (
        <div className="space-y-1">
          <div className="text-xs font-medium text-muted-foreground">После влития</div>
          <div className="-mx-2">
            {shown.map((r, i) =>
              typeof r === "number" ? (
                <div key={`c${i}`} className="flex gap-2 px-2 py-1 text-xs text-muted-foreground">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden />
                  отменено подряд: {r} — пришли новые push
                </div>
              ) : (
                <HistoryRow key={r.uuid} d={r} />
              ),
            )}
          </div>
          {rows.length > shown.length ? (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="rounded-md px-0 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              Показать все ({rows.length})
            </button>
          ) : null}
        </div>
      ) : null}

      {s ? (
        <div
          className="text-xs text-muted-foreground"
          title={`Медиана ${s.count} последних успешных деплоев${a && a.count > s.count ? `; за 90 дней — ${dur(a.totalMs)} (${a.count})` : ""}`}
        >
          Обычно деплой занимает {dur(s.totalMs)}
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
  const blocks = new Map<string, { t: Target; prs: number[] }>();

  for (const t of [...q.data.targets].sort((x, y) => RANK[x.state] - RANK[y.state])) {
    const key = [t.app.uuid, t.state, t.delivered?.uuid, t.current?.uuid, t.history[0]?.uuid].join("|");
    const b = blocks.get(key);

    if (b) b.prs.push(t.pr.number);
    else blocks.set(key, { t, prs: [t.pr.number] });
  }

  return (
    <div className="divide-y p-4">
      {[...blocks.values()].map((b) => (
        <TargetBlock key={`${b.t.app.uuid}-${b.prs.join(",")}`} t={b.t} prs={b.prs} />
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
