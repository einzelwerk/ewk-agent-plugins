// Карточка задачи: слева — суть (название, агент, описание, связи, файлы, обсуждение),
// справа — свойства одной колонкой (статус, люди, сроки, время), как в современных трекерах.
import { useState, type ReactNode } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { AgentLauncher } from "./agent";
import { Avatar, ErrorBox, Ext, Loading, PersonChip, Pill, Prop, RichText } from "./common";
import {
  errText,
  fmtAgo,
  fmtDate,
  fmtMin,
  PANEL,
  PRIORITY,
  STATUS_DOT,
  STATUS_TITLE,
  statusOf,
  useEwk,
  type ProjectCard,
  type TaskCard,
} from "./data";

const FILE_URL = /https:\/\/api\.weeek\.net\/ws\/\d+\/files\/[^\s)]+/g;

function StatusDot({ status, className }: { status: string; className?: string }) {
  return <span className={cn("inline-block size-2 shrink-0 rounded-full", STATUS_DOT[status] ?? "bg-muted-foreground/50", className)} />;
}

function Block({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function daysTo(date: string): number {
  return Math.round((new Date(date).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);
}

function Sidebar({ t, onProject }: { t: TaskCard; onProject: (id: number) => void }) {
  const status = statusOf(t.column, t.done);
  const over = t.estimateMin ? t.loggedMin > t.estimateMin : false;
  const pct = t.estimateMin ? Math.min(100, Math.round((t.loggedMin / t.estimateMin) * 100)) : 0;
  const due = t.dueDate && !t.done ? daysTo(t.dueDate) : null;
  const people = Object.entries(t.timeByPerson).sort((a, b) => b[1] - a[1]);

  return (
    <div className="divide-y divide-border">
      <div className="pb-2">
        <Prop label="Статус">
          <span className="inline-flex items-center gap-2">
            <StatusDot status={status} />
            {t.column ?? STATUS_TITLE[status]}
            {t.done && t.completedAt ? <span className="text-xs text-muted-foreground">{fmtDate(t.completedAt)}</span> : null}
          </span>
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
        <Prop label="Проект">
          {t.projectId ? (
            <button type="button" className="text-left hover:underline" onClick={() => onProject(t.projectId!)}>
              {t.projectName}
            </button>
          ) : (
            <span className="text-muted-foreground">без проекта</span>
          )}
          {t.board ? <span className="block text-xs text-muted-foreground">доска {t.board}</span> : null}
        </Prop>
        <Prop label="Срок">
          {t.dueDate ? (
            <span className={cn(due !== null && due < 0 && "text-destructive")}>
              {fmtDate(t.dueDate)}
              {due !== null ? (
                <span className="block text-xs text-muted-foreground">
                  {due < 0 ? `просрочен на ${-due} дн.` : due === 0 ? "сегодня" : `через ${due} дн.`}
                </span>
              ) : null}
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

      <div className="py-2">
        <Prop label="Время">
          <span className={cn("tabular-nums", over && "text-destructive")}>
            {fmtMin(t.loggedMin)} <span className="text-muted-foreground">из {fmtMin(t.estimateMin)}</span>
          </span>
          {t.estimateMin ? (
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
              <span className={cn("block h-full rounded-full", over ? "bg-destructive" : "bg-foreground/60")} style={{ width: `${pct}%` }} />
            </span>
          ) : null}
          {over && t.estimateMin ? (
            <span className="mt-1 block text-xs text-destructive">в {(t.loggedMin / t.estimateMin).toFixed(1)} раза больше оценки</span>
          ) : null}
        </Prop>
        {people.length > 1 || (people.length === 1 && !t.assignees.includes(people[0]![0])) ? (
          <div className="space-y-1 pb-1 pl-[7.5rem] pr-0 text-xs">
            {people.map(([who, m]) => (
              <div key={who} className="flex items-center gap-1.5">
                <Avatar name={who} size="xs" />
                <span className="min-w-0 flex-1 truncate">{who}</span>
                <span className="tabular-nums text-muted-foreground">{fmtMin(m)}</span>
              </div>
            ))}
          </div>
        ) : null}
        {t.lastLoggedAt ? <Prop label="Последнее время">{fmtDate(t.lastLoggedAt)}</Prop> : null}
      </div>

      <div className="pt-2">
        <Prop label="Автор">{t.author ? <PersonChip name={t.author} /> : "—"}</Prop>
        <Prop label="Создана">{fmtDate(t.createdAt)}</Prop>
        <Prop label="Обновлена">{fmtAgo(t.updatedAt)}</Prop>
      </div>
    </div>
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
            <span className="text-xs text-muted-foreground">
              Уйдёт от «EWK Agent» с подписью «ваше имя через EWK Hub» · Ctrl+Enter
            </span>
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

  if (!t) {
    if (card.error) return <ErrorBox text={card.error} />;
    if (card.loading || card.data === undefined) return <Loading what={`задачу #${id}`} />;

    return <ErrorBox text={`Задача #${id} не найдена.`} />;
  }

  const links = [
    ...(t.parent ? [{ ...t.parent, rel: "Родитель" }] : []),
    ...t.subTasks.map((s) => ({ ...s, rel: "Подзадача" })),
    ...t.mentions.map((s) => ({ ...s, rel: "Ссылается на" })),
    ...t.mentionedBy.map((s) => ({ ...s, rel: "Упомянута в" })),
  ];
  const toProject = (pid: number) => {
    onOpen(null);
    nav.toPluginPanel(PANEL, { subPath: `projects/${pid}` });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-5 py-2.5 pr-12 text-sm">
        <button
          type="button"
          className="rounded-md border border-border px-1.5 py-0.5 font-mono text-xs text-muted-foreground hover:text-foreground"
          aria-label="Скопировать ссылку на задачу"
          onClick={() => void navigator.clipboard.writeText(t.url).then(() => toast.success("Ссылка скопирована"))}
        >
          #{t.id}
        </button>
        <span className="min-w-0 truncate text-muted-foreground">
          {t.projectName ?? "без проекта"}
          {t.board ? ` › ${t.board}` : ""}
        </span>
        <div className="flex-1" />
        <Ext href={t.url} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Icon name="ExternalLink" className="size-3.5" /> Weeek
        </Ext>
      </div>

      <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_20rem]">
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
              <RichText text={t.description.replace(FILE_URL, "(вложение)")} />
            ) : (
              <p className="text-sm text-muted-foreground">Без описания.</p>
            )}
          </Block>

          {links.length ? (
            <Block title={`Связи · ${links.length}`}>
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border text-sm">
                {links.map((l) => (
                  <li key={`${l.rel}:${l.id}`}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-state-hover"
                      onClick={() => onOpen(l.id)}
                    >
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
              <p className="text-xs text-muted-foreground">Агент читает файлы сам: ewk weeek file {t.files[0]!.ref}</p>
            </Block>
          ) : null}

          <Comments t={t} reload={card.reload} />
        </div>

        <aside className="min-h-0 overflow-y-auto border-t border-border bg-muted/20 px-4 py-3 md:border-l md:border-t-0">
          <Sidebar t={t} onProject={toProject} />
        </aside>
      </div>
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
