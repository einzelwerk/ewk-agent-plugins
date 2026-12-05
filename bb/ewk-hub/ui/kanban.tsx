// Канбан задач: колонки и карточки как в Weeek. Клик по карточке открывает задачу.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Avatar, Pill } from "./common";
import { BUDGET, budgetTone, fmtMin, PRIORITY, type Task } from "./data";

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
}: {
  task: Task;
  onOpen: (id: number) => void;
  showProject?: boolean;
}) {
  const overdue = task.dueDate && !task.done && new Date(task.dueDate) < new Date(new Date().toDateString());
  const tone = budgetTone(task.loggedMin, task.estimateMin, task.done);

  return (
    <button
      type="button"
      onClick={() => onOpen(task.id)}
      className={cn(
        "w-full space-y-1.5 rounded-lg border border-border bg-card p-2.5 text-left transition-colors hover:bg-state-hover",
        task.done && "opacity-60",
      )}
    >
      <div className="flex flex-wrap items-center gap-1">
        <Pill className="font-mono">#{task.id}</Pill>
        {overdue ? <Pill className="border-destructive/50 text-destructive">срок {task.dueDate}</Pill> : null}
        {task.priority != null && task.priority >= 2 && PRIORITY[task.priority] ? (
          <Pill className={PRIORITY[task.priority]!.className}>{PRIORITY[task.priority]!.label}</Pill>
        ) : null}
      </div>
      {showProject && task.projectName ? (
        <div className="truncate text-xs text-muted-foreground">
          {task.projectName}
          {task.board ? ` › ${task.board}` : ""}
        </div>
      ) : null}
      <div className={cn("text-sm leading-snug text-foreground", task.done && "line-through")}>{task.title}</div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex -space-x-1">
          {task.assignees.slice(0, 3).map((a) => (
            <Avatar key={a} name={a} />
          ))}
        </div>
        {task.estimateMin || task.loggedMin ? (
          <span className={cn("text-xs tabular-nums text-muted-foreground", BUDGET[tone].text)} title={BUDGET[tone].label || undefined}>
            {fmtMin(task.loggedMin)} / {fmtMin(task.estimateMin)}
          </span>
        ) : null}
      </div>
    </button>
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
  if (!columns.some((c) => c.tasks.length)) return <>{empty}</>;

  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {columns.map((c) => (
        <div key={c.id} className="flex w-72 shrink-0 flex-col gap-2">
          <div className="flex items-baseline justify-between px-1">
            <span className="text-sm font-medium text-foreground">{c.title}</span>
            <span className="text-xs text-muted-foreground">{c.note ?? c.tasks.length}</span>
          </div>
          <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto rounded-lg bg-muted/40 p-1.5">
            {c.tasks.length ? (
              c.tasks.map((t) => <TaskTile key={t.id} task={t} onOpen={onOpen} showProject={showProject} />)
            ) : (
              <div className="p-3 text-center text-xs text-muted-foreground">пусто</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
