// Треды bb ↔ задачи Weeek: какие треды работают по задаче (канбан, окно задачи) и задача в самом треде
// (карточка справа сверху, плашка над полем ввода, метка в списке тредов, меню треда).
// Статусы тредов — живые из bb (experimental_useSidebarThreads), связи — метаданные тредов (сервер плагина).
import { useEffect, useMemo, useState } from "react";
import {
  experimental_ThreadContextCardRow as CardRow,
  experimental_ThreadStatusGlyph as StatusGlyph,
  experimental_useRpcQuery as useRpcQuery,
  experimental_useSidebarThreads as useSidebarThreads,
  useBbNavigate,
  useRpc,
  type ExperimentalThreadContextCardProps,
  type ExperimentalThreadContextSegmentProps,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { clock, LogDialog, useTick, useWrite } from "./actions";
import { Picker } from "./common";
import { BUDGET, budgetTone, errText, fmtAgo, fmtMin, itemsOf, normTask, normTaskCard, useEwk, type TaskCard } from "./data";
import { TaskDialog } from "./task";

type Thread = PluginSidebarThread;

const PROVIDER: Record<string, string> = { "claude-code": "Claude", codex: "Codex" };

export const providerName = (id: string) => PROVIDER[id] ?? id;

const BUSY = new Set(["starting", "active", "stopping"]);

/** Что с тредом сейчас — коротко и с тоном. Порядок важен: «ждёт вас» важнее «работает». */
export function threadState(t: Thread): { label: string; rank: number; tone: string } {
  if (t.hasPendingInteraction || t.indicator === "waiting-for-input")
    return { label: "ждёт вашего ответа", rank: 0, tone: "text-amber-600 dark:text-amber-400" };
  if (t.status === "error" || t.indicator === "unread-error")
    return { label: "ошибка", rank: 1, tone: "text-red-600 dark:text-red-400" };
  if (BUSY.has(t.status)) return { label: "работает", rank: 2, tone: "text-sky-600 dark:text-sky-400" };
  if (t.indicator === "unread-success") return { label: "закончил, не прочитан", rank: 3, tone: "text-foreground" };

  return { label: "закончил", rank: 4, tone: "text-muted-foreground" };
}

/** Сначала то, что требует внимания, потом свежие. */
const byAttention = (a: Thread, b: Thread) =>
  threadState(a).rank - threadState(b).rank || b.latestAttentionAt - a.latestAttentionAt;

/** Связи тред → задача для набора тредов одним запросом. */
function useLinks(threads: readonly Thread[]) {
  const key = threads
    .map((t) => t.id)
    .sort()
    .join(",");
  const threadIds = useMemo(() => (key ? key.split(",") : []), [key]);
  const q = useRpcQuery({
    contract: rpcContract,
    method: "thread.tasks",
    input: { threadIds },
    enabled: threadIds.length > 0,
  });

  return q.data?.links ?? EMPTY;
}

const EMPTY: Record<string, number> = {};

/** Все активные треды bb и их задачи. */
export function useTaskThreads() {
  const sidebar = useSidebarThreads();
  const links = useLinks(sidebar.threads);

  return useMemo(() => {
    const byTask = new Map<number, Thread[]>();

    for (const t of sidebar.threads) {
      const id = links[t.id];

      if (id) byTask.set(id, [...(byTask.get(id) ?? []), t]);
    }

    for (const list of byTask.values()) list.sort(byAttention);

    return { all: sidebar.threads, links, byTask };
  }, [sidebar.threads, links]);
}

export type TaskThreads = ReturnType<typeof useTaskThreads>;

function Glyph({ t }: { t: Thread }) {
  return t.indicator === "none" ? (
    <span className="inline-flex size-3.5 items-center justify-center" aria-hidden>
      <span className="size-1.5 rounded-full bg-muted-foreground/50" />
    </span>
  ) : (
    <StatusGlyph indicator={t.indicator} size="compact" />
  );
}

// ── канбан: значки тредов на карточке ──

const CHIPS = 2;

export function ThreadChips({ threads }: { threads: Thread[] | undefined }) {
  const nav = useBbNavigate();

  if (!threads?.length) return null;

  const shown = threads.slice(0, CHIPS);

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex min-w-0 items-center gap-1">
        {shown.map((t) => (
          <Tooltip key={t.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => nav.toThread(t.id)}
                className={cn(
                  "inline-flex h-6 min-w-0 items-center gap-1 rounded-md border border-border px-1.5 text-xs transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                  threadState(t).tone,
                )}
                aria-label={`Тред ${t.displayTitle}: ${providerName(t.providerId)}, ${threadState(t).label}`}
              >
                <Glyph t={t} />
                <span className="truncate">{providerName(t.providerId)}</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>
              {t.displayTitle} · {threadState(t).label}
            </TooltipContent>
          </Tooltip>
        ))}
        {threads.length > CHIPS ? (
          <span className="text-xs text-muted-foreground">+{threads.length - CHIPS}</span>
        ) : null}
      </div>
    </TooltipProvider>
  );
}

// ── окно задачи: раздел «Треды» ──

/** Треды задачи деревом: дочерний (ревьюер) — под родителем, если родитель тоже про эту задачу. */
function tree(list: Thread[]) {
  const ids = new Set(list.map((t) => t.id));
  const roots = list.filter((t) => !t.parentThreadId || !ids.has(t.parentThreadId));

  return roots.flatMap((r) => [
    { t: r, child: false },
    ...list.filter((c) => c.parentThreadId === r.id).map((t) => ({ t, child: true })),
  ]);
}

export function TaskThreadsSection({ taskId, threads }: { taskId: number; threads: TaskThreads }) {
  const nav = useBbNavigate();
  const rpc = useRpc<typeof rpcContract>();
  const mine = threads.byTask.get(taskId) ?? [];
  const free = threads.all.filter((t) => !threads.links[t.id]).slice(0, 30);

  const link = async (threadId: string, id: number | null) => {
    try {
      await rpc.call("thread.link", { threadId, taskId: id });
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex min-h-8 items-center gap-2">
        <h3 className="text-sm font-semibold">Треды</h3>
        {mine.length ? <span className="text-sm tabular-nums text-muted-foreground">{mine.length}</span> : null}
        {free.length ? (
          <div className="ml-auto">
            <Picker
              label="Привязать тред к задаче"
              value={null}
              onChange={(v) => v && void link(v, taskId)}
              placeholder="Привязать тред"
              options={free.map((t) => ({ value: t.id, label: `${t.displayTitle} · ${providerName(t.providerId)}` }))}
            />
          </div>
        ) : null}
      </div>
      {mine.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {tree(mine).map(({ t, child }) => {
            const s = threadState(t);

            return (
              <li key={t.id} className={cn("group flex items-center gap-2 px-3 py-2 text-sm", child && "pl-8")}>
                <Glyph t={t} />
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left hover:underline"
                  onClick={() => nav.toThread(t.id)}
                  title={t.displayTitle}
                >
                  {t.displayTitle}
                </button>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {providerName(t.providerId)} · <span className={s.tone}>{s.label}</span> ·{" "}
                  {fmtAgo(new Date(t.latestAttentionAt).toISOString())}
                </span>
                <button
                  type="button"
                  className="shrink-0 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-state-hover hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                  aria-label={`Отвязать тред «${t.displayTitle}» от задачи`}
                  title="Отвязать от задачи"
                  onClick={() => void link(t.id, null)}
                >
                  <Icon name="CircleX" className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Тредов по задаче нет. Запустите агента кнопкой выше или привяжите открытый тред.
        </p>
      )}
    </section>
  );
}

/** Главный тред задачи для кнопки «Открыть тред»: тот, что ждёт вас, иначе работающий, иначе свежий. */
export function OpenThreadButton({ threads }: { threads: Thread[] | undefined }) {
  const nav = useBbNavigate();
  const t = threads?.[0];

  if (!t) return null;

  return (
    <Button size="sm" variant="outline" onClick={() => nav.toThread(t.id)} aria-label={`Открыть тред: ${t.displayTitle}`}>
      <Glyph t={t} /> Открыть тред
      {threads.length > 1 ? <span className="text-muted-foreground">· {threads.length}</span> : null}
    </Button>
  );
}

// ── сам тред: его задача ──

/** Задача треда и её карточка; перечитывается при записях и раз в минуту (таймер — чаще). */
function useThreadTask(threadId: string) {
  const link = useRpcQuery({ contract: rpcContract, method: "thread.task", input: { threadId } });
  const id = link.data?.taskId ?? null;
  const card = useEwk(id ? ["task", "show", String(id)] : null, normTaskCard);
  const t = card.data;
  const running = Boolean(t?.timer?.mine);
  const { reload } = card;

  useEffect(() => {
    if (!id) return;
    const every = setInterval(() => document.visibilityState === "visible" && reload(), running ? 15_000 : 60_000);

    return () => clearInterval(every);
  }, [id, running, reload]);

  return { id, t, card };
}

function TimeText({ t }: { t: TaskCard }) {
  const mine = t.timer?.mine && t.timer.startedAt;

  useTick(Boolean(mine));

  if (mine)
    return (
      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-sky-600 dark:text-sky-400">
        <span className="size-1.5 rounded-full bg-sky-500 motion-safe:animate-pulse" aria-hidden />
        {clock(Date.now() - Date.parse(t.timer!.startedAt))}
      </span>
    );

  if (!t.loggedMin && !t.estimateMin) return null;
  const tone = budgetTone(t.loggedMin, t.estimateMin, t.done);

  return (
    <span className={cn("tabular-nums text-muted-foreground", BUDGET[tone].text)}>
      {fmtMin(t.loggedMin)}
      {t.estimateMin ? ` из ${fmtMin(t.estimateMin)}` : ""}
    </span>
  );
}

/** Быстрые действия по задаче треда. */
function TaskMenu({
  threadId,
  t,
  onOpen,
  onLog,
  reload,
}: {
  threadId: string;
  t: TaskCard;
  onOpen: () => void;
  onLog: () => void;
  reload: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const { write, busy } = useWrite();
  const mine = Boolean(t.timer?.mine);

  const check = async () => {
    try {
      // --dry-run: и «можно», и «рано» — в stdout с кодом 0, ответ — в data.ready; ошибка — в stderr.
      const r = await rpc.call("ewk.write", { argv: ["task", "review", String(t.id), "--dry-run"] });
      const text = (r.stdout || r.stderr).trim();
      const ready = (r.data as { ready?: boolean } | null)?.ready === true;

      if (r.exitCode === 0 && ready) toast.success(text, { duration: 10000 });
      else toast.warning(text || "Проверка не прошла", { duration: 15000 });
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label={`Действия с задачей #${t.id}`}
        >
          <Icon name="MoreHorizontal" className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onSelect={onOpen}>
          <Icon name="ListTodo" /> Открыть задачу
        </DropdownMenuItem>
        {!t.done ? (
          <DropdownMenuItem
            disabled={busy}
            onSelect={() =>
              void write(
                ["timer", mine ? "stop" : "start", "--task", String(t.id)],
                mine ? "Таймер остановлен, время списано" : "Таймер Weeek запущен",
                undefined,
                reload,
              )
            }
          >
            <Icon name={mine ? "Clock" : "Play"} /> {mine ? "Остановить таймер" : "Запустить таймер"}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={onLog}>
          <Icon name="Clock" /> Списать время…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void check()}>
          <Icon name="CircleCheck" /> Проверить PR и деплой
        </DropdownMenuItem>
        {!t.done ? (
          <DropdownMenuItem
            disabled={busy}
            onSelect={() => void write(["task", "review", String(t.id)], undefined, undefined, reload)}
          >
            <Icon name="Check" /> В «На проверке»
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => window.open(t.url, "_blank", "noopener")}>
          <Icon name="ExternalLink" /> Открыть в Weeek
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() =>
            void rpc.call("thread.link", { threadId, taskId: null }).catch((e: unknown) => toast.error(errText(e)))
          }
        >
          <Icon name="CircleX" /> Отвязать тред от задачи
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Окно задачи и списание поверх треда. */
function useTaskOverlays(id: number | null, reload: () => void) {
  const [open, setOpen] = useState<number | null>(null);
  const [log, setLog] = useState(false);

  return {
    openTask: () => id && setOpen(id),
    openLog: () => setLog(true),
    overlays: (
      <>
        <TaskDialog id={open} onOpen={setOpen} />
        {id ? <LogDialog taskId={id} open={log} onClose={() => setLog(false)} onDone={reload} /> : null}
      </>
    ),
  };
}

/** Строка в карточке треда справа сверху: «#9540 · На проверке  0:42:10  ⋯». */
export function ThreadTaskCardRow({ threadId }: ExperimentalThreadContextCardProps) {
  const { id, t, card } = useThreadTask(threadId);
  const o = useTaskOverlays(id, card.reload);

  if (!id) return null;

  return (
    <>
      <CardRow
        icon="ListTodo"
        label={
          <span className="truncate">
            <span className="font-mono">#{id}</span>
            {t?.column ? <span className="text-muted-foreground"> · {t.column}</span> : null}
          </span>
        }
        title={t ? `#${id} ${t.title} — открыть задачу` : `Задача #${id}`}
        trailing={t ? <TimeText t={t} /> : null}
        action={
          t ? (
            <TaskMenu threadId={threadId} t={t} onOpen={o.openTask} onLog={o.openLog} reload={card.reload} />
          ) : undefined
        }
        onClick={o.openTask}
      />
      {o.overlays}
    </>
  );
}

/** То же над полем ввода, где карточки нет (узкое окно, телефон, тред в панели). */
export function ThreadTaskBanner({ threadId }: ExperimentalThreadContextSegmentProps) {
  const { id, t, card } = useThreadTask(threadId);
  const o = useTaskOverlays(id, card.reload);

  if (!id) return null;

  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs">
      <button
        type="button"
        onClick={o.openTask}
        className="inline-flex min-w-0 items-center gap-1.5 rounded-md px-1 hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        title={t ? `#${id} ${t.title}` : undefined}
      >
        <Icon name="ListTodo" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="font-mono">#{id}</span>
        {t?.column ? <span className="truncate text-muted-foreground">{t.column}</span> : null}
        {t ? <TimeText t={t} /> : null}
      </button>
      {t ? <TaskMenu threadId={threadId} t={t} onOpen={o.openTask} onLog={o.openLog} reload={card.reload} /> : null}
      {o.overlays}
    </span>
  );
}

/** Секция на вкладке Info треда: клик открывает окно задачи здесь же. */
export function useThreadTaskInfo(threadId: string) {
  const { id, t, card } = useThreadTask(threadId);
  const o = useTaskOverlays(id, card.reload);

  return { id, t, ...o };
}

// ── список тредов: метка #задачи; меню треда: привязать ──

/** Для метки в строке треда: задачи всех тредов списка одним запросом. */
export function useRowLinks({ threads }: { threads: readonly Thread[] }) {
  return useLinks(threads);
}

export function ThreadRowTask({ thread, data }: { thread: Thread; data: Record<string, number> }) {
  const id = data?.[thread.id];

  return id ? <span className="font-mono text-muted-foreground">#{id}</span> : null;
}

const LINKABLE = new Set(["в работе", "на проверке", "блокер"]);
const MY_TASKS = itemsOf(normTask);

/** Для меню треда: связи и задачи, к которым его можно привязать (мои — в работе, на проверке, блокер). */
export function useThreadActionData({ threadIds }: { threadIds: readonly string[] }) {
  const rpc = useRpc<typeof rpcContract>();
  const key = [...threadIds].sort().join(",");
  const ids = useMemo(() => (key ? key.split(",") : []), [key]);
  const q = useRpcQuery({ contract: rpcContract, method: "thread.tasks", input: { threadIds: ids }, enabled: ids.length > 0 });
  const tasks = useEwk(["task", "list", "--assignee", "me", "--limit", "all"], MY_TASKS);

  return {
    links: q.data?.links ?? EMPTY,
    tasks: (tasks.data ?? []).filter((t) => LINKABLE.has(t.status)).slice(0, 15),
    link: (threadId: string, taskId: number | null) =>
      rpc.call("thread.link", { threadId, taskId }).then(
        () => toast.success(taskId ? `Тред привязан к задаче #${taskId}` : "Тред отвязан от задачи"),
        (e: unknown) => toast.error(errText(e)),
      ),
  };
}

export type ThreadActionData = ReturnType<typeof useThreadActionData>;
