// Деплой задачи треда: строка в карточке треда («Деплой stage ≈ 13:37»), плашка над полем ввода и раздел «Деплой»
// во вкладке Info (клик по деплою — его лог, «Логи» — лог приложения). Человеку важно одно — когда задеплоится: одно время и одна полоса, без очереди и сборки по
// отдельности. Данные — «task deploys» из Hub (нужен доступ к Coolify).
import { useEffect, useState } from "react";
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
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { useTick } from "./actions";
import { useEwk } from "./data";
import { LogDialog, type LogTarget } from "./logs";

type State =
  "none" | "queued" | "building" | "cold" | "deployed" | "failed" | "cancelled";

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

/** Обычное время деплоя (медиана последних), секунды. */
interface Stats {
  count: number;
  queueSec: number;
  buildSec: number;
  totalSec: number;
  p90Sec: number;
}

interface Target {
  pr: {
    repo: string;
    number: number;
    title: string | null;
    base: string;
    mergedAt: string | null;
  };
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
  /** Когда идущий деплой обычно закончится. */
  etaAt: string | null;
  stalled: boolean;
}

interface Deploys {
  targets: Target[];
  missing: string[];
}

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
  queued: {
    text: "в очереди",
    icon: "Clock",
    tone: "text-amber-600 dark:text-amber-400",
  },
  building: {
    text: "идёт",
    icon: "ArrowReloadHorizontal",
    tone: "text-sky-600 dark:text-sky-400",
  },
  cold: {
    text: "сервер сборки просыпается",
    icon: "ArrowReloadHorizontal",
    tone: "text-sky-600 dark:text-sky-400",
  },
  deployed: {
    text: "задеплоен",
    icon: "CircleCheck",
    tone: "text-emerald-600 dark:text-emerald-400",
  },
  failed: { text: "упал", icon: "CircleX", tone: "text-destructive" },
  cancelled: {
    text: "отменён",
    icon: "CircleX",
    tone: "text-muted-foreground",
  },
};

// Что показать одной строкой, если приложений несколько: сначала то, что требует внимания.
const RANK: Record<State, number> = {
  failed: 0,
  building: 1,
  cold: 2,
  queued: 3,
  none: 4,
  cancelled: 5,
  deployed: 6,
};

const hm = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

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
  const link = useRpcQuery({
    contract: rpcContract,
    method: "thread.task",
    input: { threadId },
  });
  const id = link.data?.taskId ?? null;
  const q = useEwk<Deploys>(
    id ? ["task", "deploys", String(id)] : null,
  );
  const busy = Boolean(q.data?.targets.some((t) => BUSY.includes(t.state)));
  const { reload } = q;

  useEffect(() => {
    if (!id) return;
    const every = setInterval(
      () => document.visibilityState === "visible" && reload(),
      busy ? 15_000 : 120_000,
    );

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
const lastOk = (t: Target) =>
  t.history.find((d) => d.status === "finished") ?? t.delivered!;

/** Через сколько закончится по прогнозу Hub; null — прогноза нет (мало истории). */
function etaOf(t: Target, now: number) {
  if (!t.etaAt || !t.current) return null;
  const start = Date.parse(t.current.createdAt);
  const end = Date.parse(t.etaAt);

  return {
    end,
    left: end - now,
    part: Math.min(1, Math.max(0.03, (now - start) / Math.max(1, end - start))),
  };
}

/** Коротко для строки в карточке треда: «≈ 13:37», «13:36», «упал 10:30». */
function Short({ t }: { t: Target }) {
  useTick(BUSY.includes(t.state));
  const eta = etaOf(t, Date.now());

  switch (t.state) {
    case "queued":
    case "building":
      if (t.stalled) return <>дольше обычного</>;

      return eta && eta.left > 0 ? <>≈ {hm(t.etaAt)}</> : <>вот-вот</>;
    case "deployed":
      return <>{hm(lastOk(t).finishedAt)}</>;
    case "failed":
      return (
        <>упал {hm(t.history[0]?.finishedAt ?? t.history[0]?.createdAt)}</>
      );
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
        (state === "building" || state === "cold") &&
          "motion-safe:animate-spin",
        className,
      )}
    />
  );
}

/** Открыть вкладку Info треда: там раздел «Деплой». */
function useOpenInfo() {
  const panel = useAppPanel();

  return () => {
    const info = panel.getTabs().tabs.find((x) => x.detail.kind === "info");

    if (info) panel.selectTab(info.key);
  };
}

/** Строка в карточке треда: «Деплой stage ≈ 13:37». Нет влитых PR с деплоем — не видна. */
export function DeployCardRow({
  threadId,
}: ExperimentalThreadContextCardProps) {
  const { id, data } = useThreadDeploys(threadId);
  const open = useOpenInfo();

  if (!id || !data?.targets.length) return null;
  const { t, apps } = headline(data.targets);

  return (
    <CardRow
      icon="Zap"
      label={
        <span className="truncate">
          Деплой {env(t)}
          {apps > 1 ? (
            <span className="text-muted-foreground"> +{apps - 1}</span>
          ) : null}
        </span>
      }
      title={`${t.app.name}: ${STATE[t.state].text} — подробнее`}
      trailing={
        <span
          className={cn(
            "inline-flex items-center gap-1 tabular-nums",
            STATE[t.state].tone,
          )}
        >
          <StateIcon state={t.state} />
          <Short t={t} />
        </span>
      }
      onClick={open}
    />
  );
}

/** То же над полем ввода, где карточки нет. */
export function DeployBanner({
  threadId,
}: ExperimentalThreadContextSegmentProps) {
  const { id, data } = useThreadDeploys(threadId);
  const open = useOpenInfo();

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

/** «Merge pull request #112 from org/fix/x» → «#112 · fix/x». */
const commitText = (d: Item) => {
  if (d.commit === "HEAD") return null;
  const m = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)/.exec(
    d.message ?? "",
  );

  return m
    ? `#${m[1]} · ${m[2]}`
    : (d.message ?? d.commit?.slice(0, 7) ?? null);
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

    return eta && eta.left > 0 && !t.stalled
      ? `≈ ${hm(t.etaAt)}`
      : `идёт ${dur(now - Date.parse(d.createdAt))}`;
  }

  if (st === "deployed" && d.finishedAt)
    return `${dayHm(d.createdAt)} · ${dur(Date.parse(d.finishedAt) - Date.parse(d.createdAt))}`;

  return dayHm(d.createdAt);
}

export function ThreadDeploySection({ threadId }: ExperimentalThreadInfoProps) {
  const { id, data } = useThreadDeploys(threadId);
  const [log, setLog] = useState<LogTarget | null>(null);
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
      if (seen.has(d.uuid) || /cancel/.test(d.status) || d.cold === "retried")
        continue;
      seen.add(d.uuid);
      rows.push({ d, t: x });
    }
  }

  rows.sort((a, b) => Date.parse(b.d.createdAt) - Date.parse(a.d.createdAt));
  const apps = new Set(data.targets.map((x) => x.app.uuid)).size;

  return (
    <>
      <LogDialog target={log} onClose={() => setLog(null)} />
      <InfoSection
        label="Деплой"
        count={rows.length || undefined}
        trailing={
          <span
            className={cn(
              "inline-flex items-center gap-1 text-xs tabular-nums",
              STATE[t.state].tone,
            )}
          >
            <StateIcon state={t.state} />
            <Short t={t} />
          </span>
        }
      >
        <InfoList
          items={[null, ...rows]}
          getKey={(r) => r?.d.uuid ?? "logs"}
          renderItem={(r) => {
            // Первая строка — логи работающего приложения (и соседей по окружению, с переходом на прод).
            if (!r)
              return (
                <InfoListRow
                  leading={
                    <Icon
                      name="FileText"
                      className="size-3.5 text-muted-foreground"
                    />
                  }
                  name={`Логи ${env(t)}`}
                  title="Логи приложения, его сервисов и баз; можно переключить окружение"
                  trailing={
                    <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                      {t.app.name}
                      <Icon name="ChevronRight" className="size-3" />
                    </span>
                  }
                  onSelect={() =>
                    setLog({ kind: "resource", uuid: t.app.uuid })
                  }
                />
              );
            const { d, t: x } = r;
            const st = stateOf(d);

            return (
              <InfoListRow
                leading={
                  <span className={cn("block size-2 rounded-full", DOT[st])} />
                }
                leadingLabel={STATE[st].text}
                name={commitText(d) ?? (d.cold ? COLD[d.cold] : "деплой")}
                title={`${x.app.name} · ${env(x)}: ${STATE[st].text}`}
                context={
                  [
                    apps > 1 ? env(x) : null,
                    d.trigger && d.trigger !== "push"
                      ? TRIGGER[d.trigger]
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || undefined
                }
                trailing={
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      BUSY.includes(st)
                        ? STATE[st].tone
                        : "text-muted-foreground",
                    )}
                  >
                    {rowTrailing(d, x, now)}
                  </span>
                }
                onSelect={() =>
                  setLog({
                    kind: "deploy",
                    uuid: d.uuid,
                    title: commitText(d) ?? x.app.name,
                    subtitle: [
                      x.app.name,
                      env(x),
                      STATE[st].text,
                      rowTrailing(d, x, Date.now()),
                    ].join(" · "),
                    url: d.url,
                  })
                }
              />
            );
          }}
        />
      </InfoSection>
    </>
  );
}
