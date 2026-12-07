// Утро: что ассистенты сделали за ночь (ewk report morning), ждущие одобрения с кнопками и действующие политики.
// Решения по одобрениям проверяет Hub: одобрение одноразовое, на этот коммит, живёт 2 ч.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useWrite } from "./actions";
import { ErrorBox, Loading, Muted, Pill, Section } from "./common";
import { useEwk } from "./data";

interface MorningRun {
  id: number;
  taskId: number | null;
  taskTitle: string | null;
  agent: string;
  cycle: string | null;
  attempt: number;
  status: string;
  summary: string | null;
  costUsd: number | null;
  startedAt: string;
}

interface Morning {
  since: string;
  runs: MorningRun[];
  prs: Array<{
    repo: string;
    number: number;
    title: string | null;
    state: string | null;
    base: string | null;
    taskId: number | null;
  }>;
  deploys: Array<{ app: string; environment: string | null; status: string; commit: string | null; createdAt: string }>;
  refused: Array<{ at: string; agent: string; command: string; error: string }>;
  questions: Array<{ runId: number; taskId: number | null; text: string }>;
  costUsd: number;
}

interface Approval {
  id: number;
  action: string;
  title: string;
  status: string;
  taskId: number | null;
  agent: string | null;
  command: string;
  createdAt: string;
  expiresAt: string;
  decidedBy: string | null;
}

interface Policy {
  night: boolean;
  freezes: Array<{ projectId: number; project: string; reason: string | null; by: string }>;
  stoppedApps: Array<{ app: string; environment: string | null; failed: number }>;
}

const RUN_STATUS: Record<string, { label: string; className: string }> = {
  running: { label: "идёт", className: "text-foreground" },
  done: { label: "сделан", className: "text-success" },
  failed: { label: "не вышло", className: "text-destructive" },
  cancelled: { label: "отменён", className: "text-muted-foreground" },
};

const CYCLE: Record<string, string> = {
  fix: "Фикс",
  feature: "Фича",
  large: "Крупная",
  nocode: "Без кода",
  release: "Релиз",
};

const DEPLOY: Record<string, string> = {
  finished: "прошёл",
  failed: "упал",
  in_progress: "идёт",
  queued: "в очереди",
  cancelled: "отменён",
};

const PR_STATE: Record<string, string> = { open: "открыт", merged: "влит", closed: "закрыт" };

const time = (iso: string) =>
  new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const SINCE = [
  { id: "12h", label: "12 ч" },
  { id: "24h", label: "Сутки" },
  { id: "3d", label: "3 дня" },
] as const;

function Row({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <li className={cn("flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm", className)}>
      {children}
    </li>
  );
}

function List<T>({ items, empty, render }: { items: T[]; empty: string; render: (x: T, i: number) => React.ReactNode }) {
  return items.length ? (
    <ul className="divide-y divide-border">{items.map(render)}</ul>
  ) : (
    <Muted>{empty}</Muted>
  );
}

function Approvals({ onOpen }: { onOpen: (id: number) => void }) {
  const list = useEwk<{ items: Approval[] }>(["approval", "list"]);
  const { write, busy } = useWrite();
  const pending = (list.data?.items ?? []).filter((a) => a.status === "pending");
  const approved = (list.data?.items ?? []).filter((a) => a.status === "approved");

  const decide = (a: Approval, verdict: "approve" | "reject") =>
    void write(
      ["approval", verdict, String(a.id)],
      verdict === "approve" ? `Одобрено #${a.id} на 2 ч` : `Отклонено #${a.id}`,
      undefined,
      list.reload,
    );

  return (
    <Section title={pending.length ? `Ждут одобрения · ${pending.length}` : "Одобрения"}>
      {list.loading && !list.data ? <Loading what="одобрения" /> : null}
      {list.error ? <ErrorBox text={list.error} /> : null}
      {list.data ? (
        <List
          items={[...pending, ...approved]}
          empty="Запросов одобрения нет. Ассистент просит одобрение, когда хочет влить в прод-ветку или выкатить прод."
          render={(a) => (
            <Row key={a.id} className="items-center">
              <span className="min-w-0 flex-1">
                <span className="text-muted-foreground">#{a.id}</span> {a.title}
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {a.agent ?? "ассистент"}
                  {a.taskId ? (
                    <>
                      {", "}
                      <button type="button" className="hover:text-foreground hover:underline" onClick={() => onOpen(a.taskId!)}>
                        задача #{a.taskId}
                      </button>
                    </>
                  ) : null}
                  {a.status === "approved"
                    ? `, одобрил ${a.decidedBy ?? ""}, ждёт повтора до ${time(a.expiresAt)}`
                    : `, запрос до ${time(a.expiresAt)}`}
                </span>
              </span>
              {a.status === "pending" ? (
                <span className="flex shrink-0 gap-2">
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => decide(a, "reject")}>
                    Отклонить
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => decide(a, "approve")}>
                    <Icon name="Check" /> Одобрить
                  </Button>
                </span>
              ) : (
                <Pill>одобрено</Pill>
              )}
            </Row>
          )}
        />
      ) : null}
    </Section>
  );
}

function PolicyBar() {
  const p = useEwk<Policy>(["policy", "show"]);
  const { write, busy } = useWrite();

  if (!p.data) return p.error ? <ErrorBox text={p.error} /> : null;
  const { night, freezes, stoppedApps } = p.data;

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Pill className={cn(night && "border-warning text-warning")}>
        <Icon name="Clock" className="size-3.5" />
        {night ? "Ночь: прод не трогаем до 08:00 МСК" : "День: прод только с одобрением"}
      </Pill>
      {freezes.map((f) => (
        <Pill key={f.projectId} className="border-info text-info">
          Заморожен {f.project}
          {f.reason ? `: ${f.reason}` : ""}
          <button
            type="button"
            disabled={busy}
            aria-label={`Разморозить ${f.project}`}
            className="-mr-0.5 rounded hover:bg-state-hover"
            onClick={() =>
              void write(["project", "unfreeze", String(f.projectId)], `${f.project} разморожен`, undefined, p.reload)
            }
          >
            <Icon name="Close" className="size-3.5" />
          </button>
        </Pill>
      ))}
      {stoppedApps.map((s) => (
        <Pill key={`${s.app}-${s.environment}`} className="border-destructive text-destructive">
          {s.app}
          {s.environment ? ` ${s.environment}` : ""}: {s.failed} деплоя подряд упали, ассистент не деплоит
        </Pill>
      ))}
    </div>
  );
}

export function MorningPage({ onOpen }: { onOpen: (id: number) => void }) {
  const [since, setSince] = useState<(typeof SINCE)[number]["id"]>("12h");
  const r = useEwk<Morning>(["report", "morning", "--since", since]);
  const m = r.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <PolicyBar />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          className="ml-auto"
          value={since}
          onValueChange={(v) => v && setSince(v as typeof since)}
        >
          {SINCE.map((s) => (
            <ToggleGroupItem key={s.id} value={s.id}>
              {s.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <Approvals onOpen={onOpen} />

      {r.error ? <ErrorBox text={r.error} /> : null}
      {!m && r.loading ? <Loading what="утренний отчёт" /> : null}
      {m ? (
        <>
          <Section title="Вопросы">
            <List
              items={m.questions}
              empty="Вопросов от ассистентов нет."
              render={(q, i) => (
                <Row key={i}>
                  {q.taskId ? (
                    <button type="button" className="text-muted-foreground hover:underline" onClick={() => onOpen(q.taskId!)}>
                      #{q.taskId}
                    </button>
                  ) : (
                    <span className="text-muted-foreground">прогон {q.runId}</span>
                  )}
                  <span className="min-w-0 flex-1">{q.text}</span>
                </Row>
              )}
            />
          </Section>

          <Section
            title={`Прогоны · ${m.runs.length}`}
            right={<span className="text-sm text-muted-foreground tabular-nums">${m.costUsd.toFixed(2)}</span>}
          >
            <List
              items={m.runs}
              empty="За это время ассистенты не работали."
              render={(x) => (
                <Row key={x.id}>
                  <span className={cn("w-20 shrink-0", RUN_STATUS[x.status]?.className)}>
                    {RUN_STATUS[x.status]?.label ?? x.status}
                  </span>
                  <span className="min-w-0 flex-1">
                    {x.taskId ? (
                      <button type="button" className="text-left hover:underline" onClick={() => onOpen(x.taskId!)}>
                        #{x.taskId} {x.taskTitle}
                      </button>
                    ) : (
                      <span className="text-muted-foreground">без задачи</span>
                    )}
                    {x.summary ? <span className="mt-0.5 block text-muted-foreground">{x.summary}</span> : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {x.agent}
                    {x.cycle ? `, ${CYCLE[x.cycle] ?? x.cycle}` : ""}
                    {x.attempt > 1 ? `, попытка ${x.attempt}` : ""}, {time(x.startedAt)}
                    {x.costUsd != null ? `, $${x.costUsd.toFixed(2)}` : ""}
                  </span>
                </Row>
              )}
            />
          </Section>

          <div className="grid gap-5 lg:grid-cols-2">
            <Section title={`PR · ${m.prs.length}`}>
              <List
                items={m.prs}
                empty="PR не было."
                render={(p) => (
                  <Row key={`${p.repo}#${p.number}`}>
                    <a
                      href={`https://github.com/${p.repo}/pull/${p.number}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-muted-foreground hover:underline"
                    >
                      {p.repo.split("/")[1]}#{p.number}
                    </a>
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {PR_STATE[p.state ?? ""] ?? p.state}
                      {p.base ? ` в ${p.base}` : ""}
                    </span>
                  </Row>
                )}
              />
            </Section>
            <Section title={`Деплои · ${m.deploys.length}`}>
              <List
                items={m.deploys}
                empty="Деплоев по этим PR не было."
                render={(d, i) => (
                  <Row key={i}>
                    <span className="min-w-0 flex-1">
                      {d.app}
                      {d.environment ? <span className="text-muted-foreground"> {d.environment}</span> : null}
                    </span>
                    <span className={cn("text-xs", d.status === "failed" ? "text-destructive" : "text-muted-foreground")}>
                      {DEPLOY[d.status] ?? d.status}
                      {d.commit ? `, ${d.commit.slice(0, 7)}` : ""}, {time(d.createdAt)}
                    </span>
                  </Row>
                )}
              />
            </Section>
          </div>

          <Section title={`Отклонено Hub · ${m.refused.length}`}>
            <List
              items={m.refused}
              empty="Hub ничего не отклонял."
              render={(c, i) => (
                <Row key={i}>
                  <span className="w-24 shrink-0 text-xs text-muted-foreground">{time(c.at)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-mono text-xs">ewk {c.command}</span>
                    <span className="mt-0.5 block text-muted-foreground">{c.error}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{c.agent}</span>
                </Row>
              )}
            />
          </Section>
        </>
      ) : null}
    </div>
  );
}
