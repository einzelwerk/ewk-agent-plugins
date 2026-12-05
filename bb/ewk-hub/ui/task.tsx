// Карточка задачи: слева — суть (название, агент, описание, связи, файлы, время, обсуждение),
// справа — свойства одной колонкой. В шапке — таймер и «Завершить»; статус и доску можно сменить.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { LogDialog, MoveDialog, TimerButton } from "./actions";
import { AgentLauncher } from "./agent";
import { Avatar, ErrorBox, Ext, Loading, PersonChip, Pill, Prop, RichText } from "./common";
import {
  errText,
  fmtAgo,
  fmtDate,
  fmtMin,
  fmtRel,
  PANEL,
  PRIORITY,
  STATUS_DOT,
  STATUS_TITLE,
  statusOf,
  useEwk,
  type Board,
  type ProjectCard,
  type TaskCard,
  type TimeEntry,
} from "./data";

const FILE_URL = /https:\/\/api\.weeek\.net\/ws\/\d+\/files\/[^\s)]+/g;

function StatusDot({ status, className }: { status: string; className?: string }) {
  return <span className={cn("inline-block size-2 shrink-0 rounded-full", STATUS_DOT[status] ?? "bg-muted-foreground/50", className)} />;
}

function Block({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

/** Длинный текст свёрнут до ~14 строк, кнопка «Показать полностью». */
function Collapsible({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (ref.current) setLong(ref.current.scrollHeight > 340);
  }, [children]);

  return (
    <div>
      <div ref={ref} className={cn("relative", long && !open && "max-h-80 overflow-hidden")}>
        {children}
        {long && !open ? <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-background to-transparent" /> : null}
      </div>
      {long ? (
        <button type="button" onClick={() => setOpen(!open)} className="mt-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <Icon name={open ? "ChevronDown" : "ChevronRight"} className="size-4" />
          {open ? "Свернуть" : "Показать полностью"}
        </button>
      ) : null}
    </div>
  );
}

function Sidebar({
  t,
  onProject,
  onMove,
}: {
  t: TaskCard;
  onProject: (id: number) => void;
  onMove: () => void;
}) {
  const status = statusOf(t.column, t.done);
  const overdue = t.dueDate && !t.done && new Date(t.dueDate) < new Date(new Date().toDateString());

  return (
    <div className="divide-y divide-border">
      <div className="pb-2">
        <Prop label="Статус">
          <button type="button" onClick={onMove} className="-mx-1.5 inline-flex max-w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-state-hover" title="Переместить или закрыть">
            <StatusDot status={status} />
            <span className="truncate">{t.done ? "Закрыта" : (t.column ?? STATUS_TITLE[status])}</span>
            <Icon name="ChevronDown" className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
          {t.done ? (
            <span className="block text-xs text-muted-foreground">
              {fmtDate(t.completedAt)}
              {t.column ? ` · в колонке «${t.column}»` : ""}
            </span>
          ) : null}
        </Prop>
        <Prop label="Проект">
          {t.projectId ? (
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-1">
              <button type="button" className="truncate text-left hover:underline" onClick={() => onProject(t.projectId!)}>
                {t.projectName}
              </button>
              {t.board ? (
                <button type="button" onClick={onMove} className="text-muted-foreground hover:text-foreground hover:underline" title="Сменить доску">
                  · {t.board}
                </button>
              ) : null}
            </span>
          ) : (
            <span className="text-muted-foreground">без проекта</span>
          )}
        </Prop>
        <Prop label="Исполнители">
          {t.assignees.length ? (
            <span className="flex flex-col gap-1">
              {t.assignees.map((a) => (
                <PersonChip key={a} name={a} />
              ))}
            </span>
          ) : (
            <span className="text-muted-foreground">не назначены</span>
          )}
        </Prop>
        <Prop label="Срок">
          {t.dueDate ? (
            <span className={cn(overdue && "text-destructive")}>
              {fmtDate(t.dueDate)}
              {!t.done ? <span className={cn("text-muted-foreground", overdue && "text-destructive/80")}> · {fmtRel(t.dueDate)}</span> : null}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </Prop>
        <Prop label="Приоритет">
          {t.priority != null && PRIORITY[t.priority] ? (
            <span className={PRIORITY[t.priority]!.className}>{PRIORITY[t.priority]!.label}</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </Prop>
        {t.tags.length ? (
          <Prop label="Теги">
            <span className="flex flex-wrap gap-1">
              {t.tags.map((tag) => (
                <Pill key={tag}>{tag}</Pill>
              ))}
            </span>
          </Prop>
        ) : null}
      </div>
      <div className="pt-2">
        <Prop label="Автор">{t.author ? <PersonChip name={t.author} /> : "—"}</Prop>
        <Prop label="Создана">{fmtDate(t.createdAt)}</Prop>
        <Prop label="Обновлена">{fmtAgo(t.updatedAt)}</Prop>
      </div>
    </div>
  );
}

/** Время как в Weeek: итог, обычное и сверхурочное отдельно, записи по дням. Плюс подзадачи — Weeek их не суммирует. */
function TimeBlock({ t, onLog, onOpen }: { t: TaskCard; onLog: () => void; onOpen: (id: number) => void }) {
  const sub = t.subtaskTime ?? null;
  const own = t.timeEntries ?? [];
  const [scope, setScope] = useState<"all" | "own">("all");
  const entries: TimeEntry[] = (scope === "all" && sub ? [...own, ...sub.entries] : own).sort((a, b) => b.date.localeCompare(a.date));
  const sum = (xs: TimeEntry[]) => xs.reduce((s, e) => s + e.minutes, 0);
  const regular = sum(entries.filter((e) => !e.overtime));
  const overtime = sum(entries.filter((e) => e.overtime));
  const total = regular + overtime;
  const estimate = scope === "all" && sub ? (t.estimateMin ?? sub.estimateMin) : t.estimateMin;
  // Оценка из подзадач, когда оценены не все, — неполная: превышение по ней не показываем.
  const partial = scope === "all" && sub && !t.estimateMin && (sub.estimated ?? sub.tasks) < sub.tasks;
  const over = estimate && !partial ? total > estimate : false;
  const pct = estimate ? Math.min(100, Math.round((total / estimate) * 100)) : 0;
  const max = Math.max(1, ...entries.map((e) => e.minutes));
  const [all, setAll] = useState(false);
  const shown = all ? entries : entries.slice(0, 8);

  return (
    <Block
      title="Время"
      right={
        <div className="flex items-center gap-2">
          {sub ? (
            <div className="flex rounded-md border border-border p-0.5 text-xs">
              {(
                [
                  ["all", `С подзадачами · ${sub.tasks}`],
                  ["own", "Только эта"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setScope(k)}
                  className={cn("rounded px-2 py-0.5", scope === k ? "bg-state-active text-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <Button size="sm" variant="ghost" onClick={onLog}>
            <Icon name="Clock" /> Списать время
          </Button>
        </div>
      }
    >
      <div className="space-y-3 rounded-lg border border-border p-3">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
          <span>
            <span className={cn("text-lg font-semibold tabular-nums", over && "text-destructive")}>{fmtMin(total)}</span>
            <span className="text-muted-foreground"> из {fmtMin(estimate)}</span>
          </span>
          <span className="text-muted-foreground">
            обычное <span className="tabular-nums text-foreground">{fmtMin(regular)}</span>
          </span>
          <span className="text-muted-foreground">
            сверхурочно <span className={cn("tabular-nums", overtime ? "text-amber-600 dark:text-amber-400" : "text-foreground")}>{fmtMin(overtime)}</span>
          </span>
          {over && estimate ? <span className="text-xs text-destructive">в {(total / estimate).toFixed(1)} раза больше оценки</span> : null}
        </div>
        {sub && scope === "all" ? (
          <p className="text-xs text-muted-foreground">
            в задаче {fmtMin(sum(own))} · в подзадачах {fmtMin(sub.loggedMin)}
            {sub.estimateMin ? ` (оценка подзадач ${fmtMin(sub.estimateMin)})` : ""}
            {partial ? ` · оценка есть у ${sub.estimated ?? 0} из ${sub.tasks}` : ""}
            {t.estimateMin && sub.estimateMin ? " · за оценку взята оценка самой задачи" : ""}
          </p>
        ) : null}
        {estimate ? (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", over ? "bg-destructive" : partial ? "bg-muted-foreground/40" : "bg-sky-500")} style={{ width: `${pct}%` }} />
          </div>
        ) : null}
        {entries.length ? (
          <ul className="space-y-1.5">
            {shown.map((e, i) => (
              <li key={i} className="grid grid-cols-[5.5rem_minmax(0,16rem)_1fr_4.5rem] items-center gap-3 text-sm">
                <span className="text-xs text-muted-foreground">{fmtDate(e.date)}</span>
                <span className="min-w-0">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Avatar name={e.person} size="xs" />
                    <span className="truncate">{e.person}</span>
                  </span>
                  {e.taskId ? (
                    <button
                      type="button"
                      onClick={() => onOpen(e.taskId!)}
                      className="block max-w-full truncate text-left text-xs text-muted-foreground hover:text-foreground hover:underline"
                      title={e.taskTitle}
                    >
                      #{e.taskId} {e.taskTitle}
                    </button>
                  ) : null}
                </span>
                <span className="h-2 overflow-hidden rounded-full bg-muted">
                  <span
                    className={cn("block h-full rounded-full", e.overtime ? "bg-amber-500" : "bg-sky-500/70")}
                    style={{ width: `${Math.max(4, Math.round((e.minutes / max) * 100))}%` }}
                  />
                </span>
                <span className="text-right tabular-nums">
                  {fmtMin(e.minutes)}
                  {e.overtime ? <span className="block text-[10px] text-amber-600 dark:text-amber-400">сверхурочно</span> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Время ещё не списывали.</p>
        )}
        {entries.length > shown.length ? (
          <button type="button" onClick={() => setAll(true)} className="text-sm text-muted-foreground hover:text-foreground">
            Все записи — {entries.length}
          </button>
        ) : null}
      </div>
    </Block>
  );
}

function Comments({ t, reload }: { t: TaskCard; reload: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);

    try {
      const r = await rpc.call("ewk.write", { argv: ["weeek", "task", "comment", String(t.id), text.trim()] });

      if (r.exitCode !== 0) throw new Error(r.stderr || r.stdout);
      setText("");
      toast.success("Комментарий добавлен в Weeek");
      reload();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Block title={t.commentsCount ? `Обсуждение · ${t.commentsCount}` : "Обсуждение"}>
      <div className="space-y-4">
        {t.comments.map((c) => (
          <div key={c.id} className="flex gap-3">
            <Avatar name={c.author} size="md" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-medium">{c.author}</span>
                {c.replyToAuthor ? <span className="text-xs text-muted-foreground">ответ {c.replyToAuthor}</span> : null}
                <span className="text-xs text-muted-foreground">{fmtAgo(c.at)}</span>
              </div>
              <RichText text={c.text.replace(FILE_URL, "(вложение)")} />
            </div>
          </div>
        ))}
        {!t.comments.length ? <p className="text-sm text-muted-foreground">Комментариев пока нет.</p> : null}

        <div className="rounded-lg border border-border bg-card focus-within:ring-1 focus-within:ring-ring">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
            }}
            rows={2}
            placeholder="Написать комментарий в Weeek…"
            className="block w-full resize-y bg-transparent px-3 py-2 text-sm outline-none"
          />
          <div className="flex items-center justify-between gap-2 border-t border-border px-2 py-1.5">
            <span className="text-xs text-muted-foreground">Уйдёт от «EWK Agent» с подписью «ваше имя через EWK Hub» · Ctrl+Enter</span>
            <Button size="sm" disabled={sending || !text.trim()} onClick={() => void send()}>
              <Icon name="Sent" /> {sending ? "Отправляю…" : "Отправить"}
            </Button>
          </div>
        </div>
      </div>
    </Block>
  );
}

function TaskBody({ id, onOpen }: { id: number; onOpen: (id: number | null) => void }) {
  const nav = useBbNavigate();
  const card = useEwk<TaskCard>(["weeek", "task", String(id), "--comments"]);
  // Hub отдаёт объект; на всякий случай принимаем и массив из одной задачи.
  const t = (Array.isArray(card.data) ? card.data[0] : card.data) as TaskCard | undefined;
  const project = useEwk<ProjectCard>(t?.projectId ? ["project", String(t.projectId)] : null);
  const boards = useEwk<Board[]>(t?.projectId ? ["weeek", "boards", String(t.projectId)] : null);
  const [move, setMove] = useState<"close" | "move" | null>(null);
  const [log, setLog] = useState<{ minutes?: number } | null>(null);

  if (!t) {
    if (card.error) return <ErrorBox text={card.error} />;
    if (card.loading || card.data === undefined) return <Loading what={`задачу #${id}`} />;

    return <ErrorBox text={`Задача #${id} не найдена.`} />;
  }

  const links = [
    ...(t.parent ? [{ ...t.parent, rel: "Родитель" }] : []),
    ...t.subTasks.map((s) => ({
      ...s,
      rel: s.loggedMin || s.estimateMin ? `Подзадача · ${fmtMin(s.loggedMin ?? 0)} / ${fmtMin(s.estimateMin ?? null)}` : "Подзадача",
    })),
    ...t.mentions.map((s) => ({ ...s, rel: "Ссылается на" })),
    ...t.mentionedBy.map((s) => ({ ...s, rel: "Упомянута в" })),
  ];
  const toProject = (pid: number) => {
    onOpen(null);
    nav.toPluginPanel(PANEL, { subPath: `projects/${pid}` });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-2 pr-12 text-sm">
        <button
          type="button"
          className="rounded-md border border-border px-1.5 py-0.5 font-mono text-xs text-muted-foreground hover:text-foreground"
          aria-label="Скопировать ссылку на задачу"
          onClick={() => void navigator.clipboard.writeText(t.url).then(() => toast.success("Ссылка скопирована"))}
        >
          #{t.id}
        </button>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {t.projectName ?? "без проекта"}
          {t.board ? ` › ${t.board}` : ""}
        </span>
        <TimerButton taskId={t.id} title={t.title} onStop={(minutes) => setLog({ minutes })} />
        <Button size="sm" variant={t.done ? "outline" : "default"} disabled={!t.projectId} onClick={() => setMove("close")}>
          <Icon name={t.done ? "ArrowReloadHorizontal" : "Check"} /> {t.done ? "Открыть снова" : "Завершить"}
        </Button>
        <Ext href={t.url} className="inline-flex items-center gap-1 px-1 text-xs text-muted-foreground">
          <Icon name="ExternalLink" className="size-3.5" /> Weeek
        </Ext>
      </div>

      <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-h-0 space-y-6 overflow-y-auto px-6 py-5">
          <div className="space-y-1">
            <DialogTitle className="text-xl font-semibold leading-snug">{t.title}</DialogTitle>
            <DialogDescription className="sr-only">Задача Weeek #{t.id}</DialogDescription>
          </div>

          <AgentLauncher
            task={{ id: t.id, title: t.title, projectId: t.projectId, projectName: t.projectName }}
            repos={(project.data?.repos ?? []).filter((r) => !r.archived).map((r) => r.name)}
          />

          <Block title="Описание">
            {t.description.trim() ? (
              <Collapsible>
                <RichText text={t.description.replace(FILE_URL, "(вложение)")} />
              </Collapsible>
            ) : (
              <p className="text-sm text-muted-foreground">Без описания.</p>
            )}
          </Block>

          {links.length ? (
            <Block title={`Связи · ${links.length}`}>
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border text-sm">
                {links.map((l) => (
                  <li key={`${l.rel}:${l.id}`}>
                    <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-state-hover" onClick={() => onOpen(l.id)}>
                      <StatusDot status={l.status ?? "другое"} />
                      <span className="font-mono text-xs text-muted-foreground">#{l.id}</span>
                      <span className="min-w-0 flex-1 truncate">{l.title ?? ""}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{l.rel}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Block>
          ) : null}

          {t.files.length ? (
            <Block title={`Файлы · ${t.files.length}`}>
              <div className="flex flex-wrap gap-2">
                {t.files.map((f) => (
                  <span key={f.ref} className="inline-flex max-w-full items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-sm">
                    <Icon name="FileAttachment" className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{f.name}</span>
                    {f.size ? <span className="shrink-0 text-xs text-muted-foreground">{Math.max(1, Math.round(f.size / 1024))} КБ</span> : null}
                  </span>
                ))}
              </div>
            </Block>
          ) : null}

          <TimeBlock t={t} onLog={() => setLog({})} onOpen={onOpen} />

          <Comments t={t} reload={card.reload} />
        </div>

        <aside className="min-h-0 overflow-y-auto border-t border-border bg-muted/20 px-4 py-3 md:border-l md:border-t-0">
          <Sidebar t={t} onProject={toProject} onMove={() => t.projectId && setMove("move")} />
        </aside>
      </div>

      <MoveDialog
        task={{ id: t.id, done: t.done, boardId: t.boardId, columnId: t.columnId }}
        boards={boards.data ?? []}
        open={move !== null}
        mode={move ?? "move"}
        onClose={() => setMove(null)}
        onDone={() => (card.reload(), boards.reload())}
      />
      <LogDialog taskId={t.id} open={log !== null} minutes={log?.minutes} onClose={() => setLog(null)} onDone={card.reload} />
    </div>
  );
}

/** Окно задачи поверх любой страницы. id = null — закрыто. */
export function TaskDialog({ id, onOpen }: { id: number | null; onOpen: (id: number | null) => void }) {
  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onOpen(null)}>
      <DialogContent className="flex h-[88vh] w-[min(80rem,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0">
        {id !== null ? <TaskBody key={id} id={id} onOpen={onOpen} /> : null}
      </DialogContent>
    </Dialog>
  );
}
