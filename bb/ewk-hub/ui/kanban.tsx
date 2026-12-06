// Канбан задач: колонки и карточки как в Weeek. Клик по карточке открывает задачу.
import { useState, type ReactNode } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { cn } from "@/lib/utils";
import { Avatar } from "./common";
import { BUDGET, budgetTone, fmtDate, fmtMin, PRIORITY, type Task } from "./data";
import { ThreadChips, useTaskThreads, type TaskThreads } from "./threads";

export interface KanbanColumn {
  id: string;
  title: string;
  tasks: Task[];
  /** Сколько всего, если показаны не все (например, закрытые за 2 недели). */
  note?: string;
}

export function TaskTile({
  task,
  onOpen,
  showProject,
  threads,
}: {
  task: Task;
  onOpen: (id: number) => void;
  showProject?: boolean;
  /** Треды bb по задаче — значками со статусом под карточкой. */
  threads?: PluginSidebarThread[];
}) {
  const overdue = task.dueDate && !task.done && new Date(task.dueDate) < new Date(new Date().toDateString());
  const tone = budgetTone(task.loggedMin, task.estimateMin, task.done);
  const prio = task.priority != null && task.priority >= 2 ? PRIORITY[task.priority] : undefined;

  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-card transition-[background-color,transform] duration-150 [content-visibility:auto] has-[>button:hover]:bg-state-hover has-[>button:active]:scale-[0.99]",
        task.done && "opacity-60",
      )}
    >
    <button
      type="button"
      onClick={() => onOpen(task.id)}
      className={cn(
        "w-full space-y-2 rounded-lg px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        threads?.length && "pb-2",
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <span className="shrink-0 font-mono">#{task.id}</span>
        {showProject && task.projectName ? (
          <span className="truncate">
            · {task.projectName}
            {task.board ? ` › ${task.board}` : ""}
          </span>
        ) : null}
      </div>
      <div className={cn("line-clamp-3 break-words text-sm font-medium leading-snug text-foreground", task.done && "line-through")}>
        {task.title}
      </div>
      <div className="flex items-center gap-2 text-xs">
        <div className="flex -space-x-1">
          {task.assignees.slice(0, 3).map((a) => (
            <Avatar key={a} name={a} />
          ))}
        </div>
        {overdue ? <span className="text-destructive">просрочено {fmtDate(task.dueDate)}</span> : null}
        {prio ? <span className={prio.className}>{prio.label}</span> : null}
        {task.estimateMin || task.loggedMin ? (
          <span className={cn("ml-auto tabular-nums text-muted-foreground", BUDGET[tone].text)} title={BUDGET[tone].label || undefined}>
            {fmtMin(task.loggedMin)}
            {task.estimateMin ? <span className="text-muted-foreground"> из {fmtMin(task.estimateMin)}</span> : null}
          </span>
        ) : null}
      </div>
    </button>
    {threads?.length ? (
      <div className="px-3 pb-2.5">
        <ThreadChips threads={threads} />
      </div>
    ) : null}
    </div>
  );
}

const PAGE = 20;

function Column({
  c,
  onOpen,
  showProject,
  threads,
}: {
  c: KanbanColumn;
  onOpen: (id: number) => void;
  showProject?: boolean;
  threads: TaskThreads;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? c.tasks : c.tasks.slice(0, PAGE);

  return (
    <div className="flex min-w-56 max-w-96 flex-1 flex-col gap-2">
      <div className="flex items-baseline justify-between px-1">
        <span className="text-sm font-medium text-foreground">{c.title}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{c.note ?? c.tasks.length}</span>
      </div>
      <div className="flex max-h-[70vh] min-h-24 flex-col gap-2 overflow-y-auto rounded-lg bg-muted/40 p-1.5">
        {c.tasks.length ? (
          shown.map((t) => (
            <TaskTile key={t.id} task={t} onOpen={onOpen} showProject={showProject} threads={threads.byTask.get(t.id)} />
          ))
        ) : (
          <div className="min-h-20 flex-1 rounded-md border border-dashed border-border" aria-label="Нет задач" />
        )}
        {c.tasks.length > shown.length ? (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="rounded-md py-1.5 text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            Ещё {c.tasks.length - shown.length}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function Kanban({
  columns,
  onOpen,
  showProject,
  empty,
}: {
  columns: KanbanColumn[];
  onOpen: (id: number) => void;
  showProject?: boolean;
  empty?: ReactNode;
}) {
  const threads = useTaskThreads();

  if (!columns.some((c) => c.tasks.length)) return <>{empty}</>;

  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {columns.map((c) => (
        <Column key={c.id} c={c} onOpen={onOpen} showProject={showProject} threads={threads} />
      ))}
    </div>
  );
}
