// Окно задачи: всё как в карточке Weeek — описание, люди, время, связи, файлы, комментарии —
// плюс запуск агента (оценка, ТЗ, работа) и комментарий прямо отсюда.
import { useState } from "react";
import { Markdown, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { rpcContract } from "../contract";
import { Avatar, ErrorBox, Ext, Loading, Pill, Section, Stat } from "./common";
import { errText, fmtAgo, fmtDate, fmtMin, STATUS_TITLE, useEwk, type ProjectCard, type TaskCard } from "./data";
import { FolderSelect, useFolder, useStartThread } from "./folders";

const ACTIONS = [
  { kind: "estimate", label: "Оценить", icon: "Clock", hint: "агент оценит по похожим задачам и коду, сохранит оценку в wiki и оставит комментарий" },
  { kind: "spec", label: "Написать ТЗ", icon: "FileText", hint: "агент оформит ТЗ в wiki и оставит ссылку в задаче" },
  { kind: "take", label: "Взять в работу", icon: "Play", hint: "агент разберётся в задаче и коде и предложит план" },
] as const;

function TaskBody({ id, onOpen }: { id: number; onOpen: (id: number) => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const card = useEwk<TaskCard[]>(["weeek", "task", String(id), "--comments"]);
  const t = card.data?.[0];
  const project = useEwk<ProjectCard>(t?.projectId ? ["project", String(t.projectId)] : null);
  const { projects, folder, set } = useFolder(
    t?.projectId ?? null,
    (project.data?.repos ?? []).map((r) => r.name),
    t?.projectName ?? "",
  );
  const [picked, setPicked] = useState<string | null>(null);
  const { start, busy } = useStartThread();
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);

  if (card.loading && !t) return <Loading what="задачу" />;
  if (card.error) return <ErrorBox text={card.error} />;
  if (!t) return <ErrorBox text="Задача не найдена." />;

  const target = picked ?? folder;
  const over = t.estimateMin && t.loggedMin > t.estimateMin;
  const links = [
    ...(t.parent ? [{ ...t.parent, rel: "родитель" }] : []),
    ...t.subTasks.map((s) => ({ ...s, rel: "подзадача" })),
    ...t.mentions.map((s) => ({ ...s, rel: "упоминает" })),
    ...t.mentionedBy.map((s) => ({ ...s, rel: "упомянута в" })),
  ];

  const send = async () => {
    if (!comment.trim()) return;
    setSending(true);

    try {
      const r = await rpc.call("ewk.write", { argv: ["weeek", "task", "comment", String(t.id), comment.trim()] });

      if (r.exitCode !== 0) throw new Error(r.stderr || r.stdout);
      setComment("");
      toast.success("Комментарий добавлен в Weeek");
      card.reload();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1.5 pr-8">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Pill className="font-mono">#{t.id}</Pill>
          <span>{[t.projectName ?? "без проекта", t.board, t.column].filter(Boolean).join(" › ")}</span>
          {t.done ? <Pill>закрыта {fmtDate(t.completedAt)}</Pill> : null}
          {t.tags.map((tag) => (
            <Pill key={tag}>{tag}</Pill>
          ))}
        </div>
        <DialogTitle className="text-lg font-semibold leading-snug">{t.title}</DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          Автор {t.author ?? "—"} · создана {fmtDate(t.createdAt)} · обновлена {fmtAgo(t.updatedAt)} ·{" "}
          <Ext href={t.url}>открыть в Weeek</Ext>
        </DialogDescription>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="Оценка" value={fmtMin(t.estimateMin)} />
        <Stat
          label="Факт"
          value={fmtMin(t.loggedMin)}
          tone={over ? "warn" : undefined}
          sub={over && t.estimateMin ? `в ${(t.loggedMin / t.estimateMin).toFixed(1)} раза больше оценки` : t.lastLoggedAt ? `последнее ${fmtDate(t.lastLoggedAt)}` : undefined}
        />
        <Stat label="Исполнители" value={t.assignees.length ? t.assignees.join(", ") : "—"} />
        <Stat label="Срок" value={t.dueDate ? fmtDate(t.dueDate) : "—"} sub={t.column ? STATUS_TITLE[t.column.toLowerCase()] ?? t.column : undefined} />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 p-2">
        {ACTIONS.map((a) => (
          <Button
            key={a.kind}
            size="sm"
            variant={a.kind === "take" ? "default" : "outline"}
            aria-label={a.hint}
            disabled={busy !== null}
            onClick={() => void start(a.kind, { bbProjectId: target, kind: a.kind, taskId: t.id, title: t.title })}
          >
            <Icon name={a.icon} /> {busy === a.kind ? "Запускаю…" : a.label}
          </Button>
        ))}
        <div className="flex-1" />
        <FolderSelect
          projects={projects}
          value={target}
          onChange={(v) => {
            setPicked(v);
            void set(v);
          }}
        />
      </div>

      <Section title="Описание" bare>
        {t.description.trim() ? (
          <div className="rounded-lg border border-border bg-card p-3 text-sm">
            <Markdown content={t.description} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Без описания.</p>
        )}
      </Section>

      {links.length ? (
        <Section title="Связанные задачи" bare>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
            {links.map((l) => (
              <li key={`${l.rel}:${l.id}`}>
                <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-state-hover" onClick={() => onOpen(l.id)}>
                  <span className="w-24 shrink-0 text-xs text-muted-foreground">{l.rel}</span>
                  <span className="font-mono text-xs text-muted-foreground">#{l.id}</span>
                  <span className="min-w-0 flex-1 truncate">{l.title ?? ""}</span>
                  {l.status ? <span className="text-xs text-muted-foreground">{l.status}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        {Object.keys(t.timeByPerson).length ? (
          <Section title="Время по людям" bare>
            <ul className="space-y-1 text-sm">
              {Object.entries(t.timeByPerson)
                .sort((a, b) => b[1] - a[1])
                .map(([who, m]) => (
                  <li key={who} className="flex items-center gap-2">
                    <Avatar name={who} />
                    <span className="flex-1 truncate">{who}</span>
                    <span className="tabular-nums text-muted-foreground">{fmtMin(m)}</span>
                  </li>
                ))}
            </ul>
          </Section>
        ) : null}
        {t.files.length ? (
          <Section title={`Файлы — ${t.files.length}`} bare>
            <ul className="space-y-1 text-sm">
              {t.files.map((f) => (
                <li key={f.ref} className="flex items-center gap-2">
                  <Icon name="FileAttachment" className="size-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="text-xs text-muted-foreground">{f.where}</span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>

      <Section title={`Комментарии — ${t.commentsCount}`} bare>
        <div className="space-y-3">
          {t.comments.map((c) => (
            <div key={c.id} className="flex gap-2">
              <Avatar name={c.author} />
              <div className="min-w-0 flex-1 rounded-lg border border-border bg-card p-2.5">
                <div className="mb-1 text-xs text-muted-foreground">
                  {c.author}
                  {c.replyToAuthor ? ` → ${c.replyToAuthor}` : ""} · {fmtAgo(c.at)}
                </div>
                <div className="text-sm">
                  <Markdown content={c.text} />
                </div>
              </div>
            </div>
          ))}
          <div className="space-y-2">
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
              }}
              rows={3}
              placeholder="Комментарий в Weeek (Markdown). Опубликуется от «EWK Agent» с подписью «ваше имя через EWK Hub». Ctrl+Enter — отправить"
              className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            <div className="flex justify-end">
              <Button size="sm" disabled={sending || !comment.trim()} onClick={() => void send()}>
                <Icon name="Sent" /> {sending ? "Отправляю…" : "Отправить"}
              </Button>
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}

/** Окно задачи поверх любой страницы. id = null — закрыто. */
export function TaskDialog({ id, onOpen }: { id: number | null; onOpen: (id: number | null) => void }) {
  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onOpen(null)}>
      <DialogContent className="max-h-[90vh] w-[min(56rem,95vw)] max-w-none overflow-y-auto">
        {id !== null ? <TaskBody key={id} id={id} onOpen={onOpen} /> : null}
      </DialogContent>
    </Dialog>
  );
}
