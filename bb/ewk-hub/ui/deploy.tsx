// Деплой задачи треда: строка в карточке треда («⚡ Деплой stage · в очереди 6 мин · обычно 8»), плашка над полем
// ввода и вкладка «Деплой» в боковой панели — по каждому приложению: что сейчас, с какой попытки, история после
// влития PR и обычное время. Данные — «weeek task deploys» из Hub (нужен доступ к Coolify).
import { useEffect } from "react";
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
  waiting: "build-сервер поднимается",
  retried: "build-сервер просыпался — повтор",
  stuck: "build-сервер не поднялся",
  "no-waker": "нет доступного build-сервера",
};

const STATE: Record<State, { text: string; icon: string; tone: string }> = {
  none: { text: "ждём деплой", icon: "Clock", tone: "text-muted-foreground" },
  queued: { text: "в очереди", icon: "Clock", tone: "text-amber-600 dark:text-amber-400" },
  building: { text: "идёт", icon: "ArrowReloadHorizontal", tone: "text-sky-600 dark:text-sky-400" },
  cold: { text: "build-сервер поднимается", icon: "ArrowReloadHorizontal", tone: "text-sky-600 dark:text-sky-400" },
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

/** «в очереди 6 мин · обычно 8» / «идёт 2 мин» / «✓ 10:36 · 9 мин» / «упал 10:30». */
function Short({ t }: { t: Target }) {
  useTick(BUSY.includes(t.state));
  const now = Date.now();
  const usual = t.stats.recent ? ` · обычно ${dur(t.stats.recent.totalMs).replace(" мин", "")}` : "";

  switch (t.state) {
    case "queued":
      return <>в очереди {dur(now - Date.parse(t.current!.createdAt))}{usual}</>;
    case "building":
      return <>идёт {dur(now - Date.parse(t.current!.startedAt ?? t.current!.createdAt))}{usual}</>;
    case "deployed": {
      const d = t.delivered!;

      return (
        <>
          {hm(d.finishedAt)}
          {d.finishedAt ? ` · ${dur(Date.parse(d.finishedAt) - Date.parse(d.createdAt))}` : ""}
        </>
      );
    }

    case "failed":
      return <>упал {hm(t.history[0]?.finishedAt ?? t.history[0]?.createdAt)}</>;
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

/** Строка в карточке треда: «Деплой stage · в очереди 6 мин · обычно 8». Нет влитых PR с деплоем — не видна. */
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
      title={`${t.app.name}: ${t.label} — история и подробности`}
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
      title={`${t.app.name}: ${t.label}`}
      className="inline-flex min-w-0 items-center gap-1.5 rounded-md px-1 text-xs hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <StateIcon state={t.state} />
      <span className="truncate">
        {env(t)} · <Short t={t} />
      </span>
    </button>
  );
}

function HistoryRow({ d }: { d: Item }) {
  const state: State =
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

  const created = Date.parse(d.createdAt);
  const started = d.startedAt ? Date.parse(d.startedAt) : null;
  const finished = d.finishedAt ? Date.parse(d.finishedAt) : null;

  const facts = [
    d.trigger ? (TRIGGER[d.trigger] ?? d.trigger) : null,
    started ? `очередь ${dur(started - created)}` : null,
    started && finished ? `сборка ${dur(finished - started)}` : null,
    d.cold ? COLD[d.cold] : null,
  ].filter(Boolean);

  const body = (
    <>
      <StateIcon state={state} className="mt-0.5" />
      <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{dayHm(d.createdAt)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">
          {d.commit && d.commit !== "HEAD" ? <span className="font-mono">{d.commit.slice(0, 7)} </span> : null}
          {d.message ?? (d.commit === "HEAD" ? "код не получен" : "")}
        </span>
        <span className="block truncate text-muted-foreground">{facts.join(" · ")}</span>
      </span>
      {d.withPr ? (
        <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground" title="Собран после влития PR">
          с PR
        </span>
      ) : null}
    </>
  );

  return d.url ? (
    <Ext href={d.url} className="flex items-start gap-2 rounded-md px-1 py-1 text-xs hover:bg-state-hover hover:no-underline">
      {body}
    </Ext>
  ) : (
    <div className="flex items-start gap-2 px-1 py-1 text-xs">{body}</div>
  );
}

function TargetBlock({ t, prs }: { t: Target; prs: number[] }) {
  const [repoOwner, repoName] = t.pr.repo.split("/");

  // Отмены подряд (их сменили новые push) — одной строкой.
  const rows: Array<Item | number> = [];

  for (const d of t.history.slice(0, 20)) {
    const last = rows[rows.length - 1];

    if (!/cancel/.test(d.status)) rows.push(d);
    else if (typeof last === "number") rows[rows.length - 1] = last + 1;
    else rows.push(1);
  }

  return (
    <section className="space-y-2 rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">
            {t.app.name} <span className="text-muted-foreground">· {env(t)}</span>
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {prs.map((n, i) => (
              <span key={n}>
                {i ? ", " : ""}
                <Ext href={`https://github.com/${repoOwner}/${repoName}/pull/${n}`}>
                  {repoName}#{n}
                </Ext>
              </span>
            ))}{" "}
            → {t.pr.base}
          </div>
        </div>
        {t.app.url ? (
          <Ext href={t.app.url} className="shrink-0 text-xs text-muted-foreground">
            Coolify <Icon name="ExternalLink" className="inline size-3" />
          </Ext>
        ) : null}
      </div>

      <div className={cn("flex items-start gap-1.5 text-sm", STATE[t.state].tone)}>
        <StateIcon state={t.state} className="mt-0.5" />
        <span>{t.label}</span>
      </div>

      {t.app.domains.length ? (
        <div className="flex flex-wrap gap-x-3 text-xs">
          {t.app.domains.slice(0, 3).map((d) => (
            <Ext key={d} href={d} className="text-muted-foreground">
              {d.replace(/^https?:\/\//, "")}
            </Ext>
          ))}
        </div>
      ) : null}

      {rows.length ? (
        <div className="-mx-1">
          {rows.map((r, i) =>
            typeof r === "number" ? (
              <div key={`c${i}`} className="px-1 py-0.5 text-xs text-muted-foreground">
                ⊘ отменено подряд: {r} — пришли новые push
              </div>
            ) : (
              <HistoryRow key={r.uuid} d={r} />
            ),
          )}
        </div>
      ) : null}

      {t.stats.recent || t.stats.all ? (
        <div className="space-y-0.5 border-t pt-2 text-xs text-muted-foreground">
          {t.stats.recent ? (
            <div>
              Обычно {dur(t.stats.recent.totalMs)}: очередь {dur(t.stats.recent.queueMs)} + сборка{" "}
              {dur(t.stats.recent.buildMs)} — по {t.stats.recent.count} последним
            </div>
          ) : null}
          {t.stats.all && t.stats.all.count > (t.stats.recent?.count ?? 0) ? (
            <div>
              За 90 дней: {dur(t.stats.all.totalMs)} (очередь {dur(t.stats.all.queueMs)} + сборка{" "}
              {dur(t.stats.all.buildMs)}), деплоев {t.stats.all.count}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Вкладка «Деплой» в боковой панели треда. */
export function DeployTab({ threadId, params }: ExperimentalThreadTabProps & { params: JsonValue | null }) {
  const fromParams = (params as { taskId?: number } | null)?.taskId ?? null;
  const fromThread = useThreadDeploys(threadId);
  const own = useEwk<Deploys>(
    fromParams && fromParams !== fromThread.id ? ["weeek", "task", "deploys", String(fromParams)] : null,
  );
  const q = fromParams && fromParams !== fromThread.id ? own : fromThread;
  const taskId = fromParams ?? fromThread.id;

  if (!taskId) return <Muted className="p-3">Тред не привязан к задаче Weeek.</Muted>;
  if (q.error) return <ErrorBox text={q.error} />;
  if (!q.data) return <Loading what="деплой" />;

  // Один деплой одного приложения — одним блоком, даже если в нём несколько PR задачи.
  const blocks = new Map<string, { t: Target; prs: number[] }>();

  for (const t of q.data.targets) {
    const key = [t.app.uuid, t.state, t.delivered?.uuid, t.current?.uuid, t.history[0]?.uuid].join("|");
    const b = blocks.get(key);

    if (b) b.prs.push(t.pr.number);
    else blocks.set(key, { t, prs: [t.pr.number] });
  }

  return (
    <div className="space-y-3 p-3">
      <div className="text-xs text-muted-foreground">Задача #{taskId} — деплой влитых PR</div>
      {[...blocks.values()].map((b) => (
        <TargetBlock key={`${b.t.app.uuid}-${b.prs.join(",")}`} t={b.t} prs={b.prs} />
      ))}
      {!q.data.targets.length ? <Muted>Влитых PR с деплоем в Coolify пока нет.</Muted> : null}
      {q.data.missing.map((m) => (
        <Muted key={m}>{m}: Hub не видит в Coolify приложения из этой ветки.</Muted>
      ))}
    </div>
  );
}
