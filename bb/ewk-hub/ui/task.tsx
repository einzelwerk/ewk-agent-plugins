// Карточка задачи в духе привычных трекеров: шапка с действиями (таймер, агент, завершить),
// слева — суть (описание, подзадачи, время, комментарии), справа — свойства.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyIconButton, useCopiedFeedback } from "@/components/ui/copy-button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Collapsible as FoldRoot, CollapsibleContent as FoldContent, CollapsibleTrigger as FoldTrigger } from "@/components/ui/collapsible";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { askWeeekKey, LogDialog, MoveDialog, TimerButton, useWeeekKey, useWrite } from "./actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AgentComposer, AgentMenu, type Kind } from "./agent";
import { OpenThreadButton, TaskThreadsSection, useTaskThreads } from "./threads";
import { Avatar, ErrorBox, Ext, Loading, PersonChip, Pill, Prop, RichText } from "./common";
import {
  AUTONOMY,
  BUDGET,
  budgetTone,
  CYCLES,
  type Autonomy,
  type Cycle,
  errText,
  fmtAgo,
  fmtDate,
  fmtMin,
  fmtRel,
  itemsOf,
  normBoard,
  normProjectCard,
  normTaskCard,
  PANEL,
  PRIORITY,
  STATUS_DOT,
  STATUS_TITLE,
  statusOf,
  useEwk,
  type TaskCard,
  type TaskCode,
  type TimeEntry,
} from "./data";

const FILE_URL = /https:\/\/api\.weeek\.net\/ws\/\d+\/files\/[^\s)]+/g;
const WEEKDAY = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const BOARDS = itemsOf(normBoard);

function StatusDot({ status, className }: { status: string; className?: string }) {
  return <span className={cn("inline-block size-2 shrink-0 rounded-full", STATUS_DOT[status] ?? "bg-muted-foreground/50", className)} />;
}

function useStoredFlag(key: string, initial: boolean) {
  const [v, setV] = useState(() => {
    try {
      const x = localStorage.getItem(key);

      return x == null ? initial : x === "1";
    } catch {
      return initial;
    }
  });

  return [
    v,
    (next: boolean) => {
      setV(next);
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        /* хранилище недоступно — просто не запоминаем */
      }
    },
  ] as const;
}

/**
 * Раздел карточки: заголовок обычным регистром, счётчик приглушён, действия справа.
 * fold — раздел сворачивается (аккордеон), состояние запоминается; свёрнутый показывает summary.
 */
function Section({
  title,
  count,
  right,
  fold,
  summary,
  children,
}: {
  title: string;
  count?: ReactNode;
  right?: ReactNode;
  fold?: string;
  summary?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useStoredFlag(`ewk-hub:fold:${fold ?? title}`, false);

  if (!fold) {
    return (
      <section className="space-y-3">
        <div className="flex min-h-8 items-center gap-2">
          <h3 className="text-sm font-semibold">{title}</h3>
          {count != null ? <span className="text-sm tabular-nums text-muted-foreground">{count}</span> : null}
          {right ? <div className="ml-auto flex items-center gap-1">{right}</div> : null}
        </div>
        {children}
      </section>
    );
  }

  return (
    <FoldRoot open={open} onOpenChange={setOpen} asChild>
      <section className="space-y-3">
        <div className="flex min-h-8 items-center gap-2">
          <h3 className="m-0">
            <FoldTrigger className="-ml-2 flex items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
              <Icon
                name="ChevronRight"
                className={cn("size-4 text-muted-foreground transition-transform duration-150", open && "rotate-90")}
              />
              <span className="text-sm font-semibold">{title}</span>
              {count != null ? <span className="text-sm tabular-nums text-muted-foreground">{count}</span> : null}
            </FoldTrigger>
          </h3>
          <div className="ml-auto flex items-center gap-1 text-sm">{open ? right : summary}</div>
        </div>
        <FoldContent className="space-y-3">{children}</FoldContent>
      </section>
    </FoldRoot>
  );
}

/** Длинное описание свёрнуто, «Показать полностью». */
function Clamp({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (ref.current) setLong(ref.current.scrollHeight > 300);
  }, [children]);

  return (
    <div>
      <div
        ref={ref}
        className={cn(long && !open && "max-h-72 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]")}
      >
        {children}
      </div>
      {long ? (
        <Button size="sm" variant="ghost" className="-ml-3 mt-1 text-muted-foreground" onClick={() => setOpen(!open)}>
          {open ? "Свернуть" : "Показать полностью"}
        </Button>
      ) : null}
    </div>
  );
}

const timeOf = (logged?: number, est?: number | null, done = false) =>
  logged || est ? (
    <span
      className={cn("tabular-nums text-muted-foreground", BUDGET[budgetTone(logged ?? 0, est, done)].text)}
      title={BUDGET[budgetTone(logged ?? 0, est, done)].label || undefined}
    >
      {fmtMin(logged ?? 0)}
      {est ? <span className="text-muted-foreground"> / {fmtMin(est)}</span> : null}
    </span>
  ) : null;

type Rel = {
  id: number;
  title?: string;
  status?: string;
  done?: boolean;
  loggedMin?: number;
  estimateMin?: number | null;
};

function TaskList({ items, onOpen, note }: { items: Rel[]; onOpen: (id: number) => void; note?: (r: Rel) => ReactNode }) {
  return (
    <ul className="-mx-2">
      {items.map((l) => (
        <li key={l.id}>
          <button
            type="button"
            onClick={() => onOpen(l.id)}
            className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <StatusDot status={l.done ? "готово" : (l.status ?? "другое")} />
            <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">{l.id}</span>
            <span className={cn("min-w-0 flex-1 truncate", l.done && "text-muted-foreground")}>{l.title ?? ""}</span>
            <span className="shrink-0 text-xs">{note?.(l)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const PR_STATE: Record<string, { label: string; className: string }> = {
  open: { label: "открыт", className: "border-emerald-500/40 text-emerald-600 dark:text-emerald-400" },
  draft: { label: "черновик", className: "" },
  merged: { label: "влит", className: "border-violet-500/40 text-violet-600 dark:text-violet-400" },
  closed: { label: "закрыт", className: "border-red-500/40 text-red-600 dark:text-red-400" },
};
const repoShort = (repo: string) => repo.split("/")[1] ?? repo;

function CodeRow({ href, children }: { href: string | null; children: ReactNode }) {
  const cls = "flex w-full min-w-0 items-center gap-3 rounded-md px-2 py-1.5 text-sm";

  return href ? (
    <Ext href={href} className={cn(cls, "no-underline transition-colors hover:bg-state-hover hover:no-underline")}>
      {children}
    </Ext>
  ) : (
    <div className={cls}>{children}</div>
  );
}

/** Код задачи: PR, ветки без PR, коммиты — по номеру задачи в ветке, коммитах и PR. */
function CodeSection({ code }: { code: TaskCode }) {
  const prBranches = new Set(code.pulls.map((p) => `${p.repo}:${p.branch}`));
  const branches = code.branches.filter((b) => !prBranches.has(`${b.repo}:${b.name}`));
  const [all, setAll] = useState(false);
  const commits = all ? code.commits : code.commits.slice(0, 5);
  const last = code.commits[0]?.at;

  return (
    <Section
      title="Код"
      fold="code"
      count={code.pulls.length + branches.length + code.commits.length}
      summary={
        <span className="text-muted-foreground">
          {[
            code.pulls.length ? `PR ${code.pulls.length}` : null,
            code.commits.length ? `коммитов ${code.commits.length}` : null,
            last ? fmtRel(last) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      }
    >
      <ul className="-mx-2">
        {code.pulls.map((p) => {
          const st = PR_STATE[p.state ?? ""];

          return (
            <li key={`pr:${p.repo}:${p.number}`}>
              <CodeRow href={p.url}>
                <Icon name="GitBranch" className="size-4 shrink-0 text-muted-foreground" />
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {repoShort(p.repo)}#{p.number}
                </span>
                <span className="min-w-0 flex-1 truncate">{p.title ?? p.branch ?? ""}</span>
                {p.author ? <span className="shrink-0 text-xs text-muted-foreground">{p.author}</span> : null}
                <Pill className={cn("shrink-0", st?.className)}>{st?.label ?? p.state ?? "?"}</Pill>
              </CodeRow>
            </li>
          );
        })}
        {branches.map((b) => (
          <li key={`br:${b.repo}:${b.name}`}>
            <CodeRow href={b.url}>
              <Icon name="GitBranch" className="size-4 shrink-0 text-muted-foreground" />
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{repoShort(b.repo)}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{b.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">ветка без PR</span>
            </CodeRow>
          </li>
        ))}
        {commits.map((c) => (
          <li key={`c:${c.repo}:${c.sha}`}>
            <CodeRow href={c.url}>
              <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{c.sha.slice(0, 7)}</span>
              <span className="min-w-0 flex-1 truncate">{c.title ?? ""}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {[c.author, repoShort(c.repo), fmtRel(c.at)].filter(Boolean).join(" · ")}
              </span>
            </CodeRow>
          </li>
        ))}
      </ul>
      {code.commits.length > 5 ? (
        <Button size="sm" variant="ghost" className="-ml-2 text-muted-foreground" onClick={() => setAll(!all)}>
          {all ? "Свернуть" : `Все коммиты (${code.commits.length})`}
        </Button>
      ) : null}
    </Section>
  );
}

const dayTitle = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);

  return `${WEEKDAY[d.getDay()]}, ${fmtDate(iso)}`;
};

/**
 * Время как в трекерах времени (Toggl, Harvest, Weeek): итоги строкой, ниже журнал по дням
 * с суммой за день. Подзадачи суммируем сами — Weeek этого не делает.
 */
function TimeSection({
  t,
  onOpen,
  onEdit,
  reload,
}: {
  t: TaskCard;
  onOpen: (id: number) => void;
  onEdit: (e: TimeEntry) => void;
  reload: () => void;
}) {
  const { write } = useWrite();
  // Удалить свою запись; «Отменить» — списать её заново (уже подтверждено, поэтому --confirm large).
  const remove = (e: TimeEntry) =>
    void write(
      ["time", "delete", e.id!],
      `Удалено ${fmtMin(e.minutes)}`,
      () =>
        void write(
          [
            "time",
            "add",
            "--task",
            String(t.id),
            "--duration",
            String(e.minutes),
            "--date",
            e.date,
            "--confirm",
            "large",
            ...(e.overtime ? ["--overtime"] : []),
          ],
          "Запись возвращена",
          undefined,
          reload,
        ),
      reload,
    );
  const sub = t.subtaskTime ?? null;
  const [scope, setScope] = useState<"all" | "own">("all");
  const [allDays, setAllDays] = useState(false);
  const withSubs = scope === "all" && sub;
  const entries: TimeEntry[] = [...(t.timeEntries ?? []), ...(withSubs ? sub.entries : [])];
  const sum = (xs: TimeEntry[]) => xs.reduce((s, e) => s + e.minutes, 0);
  const total = sum(entries);
  const overtime = sum(entries.filter((e) => e.overtime));
  const estimate = withSubs ? (t.estimateMin ?? sub.estimateMin) : t.estimateMin;
  const partial = withSubs && !t.estimateMin && (sub.estimated ?? sub.tasks) < sub.tasks;
  const tone = partial ? "neutral" : budgetTone(total, estimate, t.done);
  const diff = estimate ? total - estimate : 0;
  const verdict =
    estimate && !partial && total
      ? diff <= 0
        ? `${t.done ? "уложились" : "осталось"} ${fmtMin(-diff) === "0" ? "ровно" : fmtMin(-diff)}`
        : `больше оценки на ${fmtMin(diff)} (+${Math.round((diff / estimate) * 100)}%)`
      : null;

  const days = new Map<string, Array<TimeEntry & { count: number }>>();

  // Как в Toggl: за день одна строка на человека, задачу и вид времени — с суммой и числом записей.
  const merged = new Map<string, TimeEntry & { count: number }>();

  for (const e of entries) {
    // Свои записи этой задачи не склеиваем: их можно исправить или удалить по одной.
    const own = e.mine && e.id && !e.taskId;
    const k = own ? `id|${e.id}` : [e.date, e.person, e.taskId ?? "", e.overtime].join("|");
    const m = merged.get(k);

    if (m) ((m.minutes += e.minutes), (m.count += 1));
    else merged.set(k, { ...e, count: 1 });
  }

  // Внутри дня — в порядке Weeek (как записи созданы), чтобы списки совпадали.
  for (const e of [...merged.values()].sort((a, b) => b.date.localeCompare(a.date))) {
    days.set(e.date, [...(days.get(e.date) ?? []), e]);
  }
  const dayList = [...days];
  const shownDays = allDays ? dayList : dayList.slice(0, 4);

  const pct = estimate ? Math.min(100, (total / estimate) * 100) : 0;
  const BAR: Record<string, string> = { under: "bg-emerald-500", on: "bg-green-500", warn: "bg-amber-500", over: "bg-red-500" };

  return (
    <Section
      title="Время"
      fold="time"
      summary={
        total ? (
          <span className="tabular-nums">
            <span className={cn(BUDGET[tone].text || "text-foreground")}>{fmtMin(total)}</span>
            {estimate ? <span className="text-muted-foreground"> из {fmtMin(estimate)}</span> : null}
          </span>
        ) : (
          <span className="text-muted-foreground">не списывали</span>
        )
      }
      right={
        sub ? (
          <ToggleGroup
            type="single"
            size="sm"
            value={scope}
            onValueChange={(v) => v && setScope(v as "all" | "own")}
            aria-label="Чьё время"
          >
            <ToggleGroupItem value="all" className="h-7 px-2 text-xs">
              С подзадачами
            </ToggleGroupItem>
            <ToggleGroupItem value="own" className="h-7 px-2 text-xs">
              Только эта
            </ToggleGroupItem>
          </ToggleGroup>
        ) : null
      }
    >
      <div className="space-y-2">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className={cn("text-xl font-semibold tabular-nums", BUDGET[tone].text)}>{fmtMin(total)}</span>
          {estimate ? (
            <span className="text-muted-foreground">
              из {fmtMin(estimate)}
              {partial ? ` (оценка есть у ${sub!.estimated ?? 0} из ${sub!.tasks} подзадач)` : ""}
            </span>
          ) : (
            <span className="text-muted-foreground">оценки нет</span>
          )}
          {verdict ? <span className={cn("text-muted-foreground", tone !== "neutral" && BUDGET[tone].text)}>· {verdict}</span> : null}
        </p>
        {estimate && !partial ? (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="presentation">
            <div className={cn("h-full rounded-full", BAR[tone] ?? "bg-sky-500")} style={{ width: `${pct}%` }} />
          </div>
        ) : null}
        {overtime > 0 ? (
          <p className="text-xs text-muted-foreground">
            из них сверхурочно <span className="tabular-nums text-amber-600 dark:text-amber-400">{fmtMin(overtime)}</span>
          </p>
        ) : null}
      </div>

      {dayList.length ? (
        <div className="space-y-3 pt-1">
          {shownDays.map(([day, list]) => (
            <div key={day}>
              <div className="flex items-baseline justify-between border-b border-border pb-1 text-xs text-muted-foreground">
                <span>{dayTitle(day)}</span>
                {list.length > 1 ? <span className="tabular-nums">{fmtMin(sum(list))}</span> : null}
              </div>
              <ul>
                {list.map((e, i) => (
                  <li key={i} className="flex items-center gap-3 py-1.5 text-sm">
                    <Avatar name={e.person} size="xs" />
                    <span className="shrink-0">{e.person}</span>
                    {e.taskId ? (
                      <button
                        type="button"
                        onClick={() => onOpen(e.taskId!)}
                        className="min-w-0 truncate text-left text-muted-foreground hover:text-foreground hover:underline"
                        title={e.taskTitle}
                      >
                        {e.taskTitle}
                      </button>
                    ) : (
                      <span className="flex-1" />
                    )}
                    <span className="ml-auto flex shrink-0 items-center gap-2">
                      {e.overtime ? (
                        <Badge variant="outline" className="border-amber-500/40 px-1.5 py-0 font-normal text-amber-600 dark:text-amber-400">
                          сверхурочно
                        </Badge>
                      ) : null}
                      {e.count > 1 ? <span className="text-xs tabular-nums text-muted-foreground">×{e.count}</span> : null}
                      <span className="w-14 text-right tabular-nums">{fmtMin(e.minutes)}</span>
                      {e.mine && e.id && !e.taskId ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="icon" variant="ghost" className="size-6 text-muted-foreground" aria-label="Действия с записью">
                              <Icon name="MoreHorizontal" className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => onEdit(e)}>Исправить</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => remove(e)} className="text-destructive">
                              Удалить
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <span className="size-6" aria-hidden />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {dayList.length > shownDays.length ? (
            <Button size="sm" variant="ghost" className="-ml-3 text-muted-foreground" onClick={() => setAllDays(true)}>
              Показать все дни · {dayList.length}
            </Button>
          ) : null}
        </div>
      ) : (
        <EmptyState icon="Clock" message="Время ещё не списывали — «Старт» или «Списать» в шапке." />
      )}
    </Section>
  );
}

/**
 * Цикл задачи (Hub): что ассистенту можно по задаче. Меняет только человек — кнопкой здесь; «Релиз» ассистент не
 * запускает. Список — один выпадающий: циклы и докуда ассистент идёт сам.
 */
function CycleProp({ t, reload }: { t: TaskCard; reload: () => void }) {
  const { write, busy } = useWrite();
  const cur = t.cycle ?? null;
  const label = CYCLES.find((c) => c.id === cur?.cycle)?.label;
  const auto = AUTONOMY.find((a) => a.id === cur?.autonomy)?.label;

  const set = (cycle: Cycle, autonomy: Autonomy) =>
    void write(
      ["task", "update", String(t.id), "--cycle", cycle, "--autonomy", autonomy],
      `Цикл: ${CYCLES.find((c) => c.id === cycle)?.label}, ассистент ${AUTONOMY.find((a) => a.id === autonomy)?.label}`,
      undefined,
      reload,
    );

  return (
    <Prop label="Цикл">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={busy}
            aria-label={`Цикл: ${label ?? "не задан"}. Изменить`}
            className="-mx-1.5 inline-flex max-w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {cur ? (
              <span className="truncate">
                {label}
                <span className="text-muted-foreground"> · {auto}</span>
              </span>
            ) : (
              <span className="text-muted-foreground">не задан</span>
            )}
            <Icon name="ChevronDown" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Цикл</DropdownMenuLabel>
          {CYCLES.map((c) => (
            <DropdownMenuItem key={c.id} onSelect={() => set(c.id, cur?.autonomy ?? "pr")}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={cn(cur?.cycle === c.id && "font-medium")}>{c.label}</span>
                <span className="truncate text-xs text-muted-foreground">{c.hint}</span>
              </span>
              {cur?.cycle === c.id ? <Icon name="Check" className="size-4 shrink-0" aria-hidden /> : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Ассистент</DropdownMenuLabel>
          {AUTONOMY.map((a) => (
            <DropdownMenuItem key={a.id} disabled={!cur} onSelect={() => cur && set(cur.cycle, a.id)}>
              <span className="flex-1">{a.label}</span>
              {cur?.autonomy === a.id ? <Icon name="Check" className="size-4 shrink-0" aria-hidden /> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {t.claim ? (
        <span className="mt-0.5 block text-xs text-muted-foreground">
          Держит {t.claim.holder}, попытка {t.claim.attempt}, до {fmtTime(t.claim.expiresAt)}
        </span>
      ) : t.attempts ? (
        <span className="mt-0.5 block text-xs text-muted-foreground">Попыток: {t.attempts}</span>
      ) : null}
    </Prop>
  );
}

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Sidebar({
  t,
  onProject,
  onMove,
  reload,
}: {
  t: TaskCard;
  onProject: (id: number) => void;
  onMove: () => void;
  reload: () => void;
}) {
  const status = statusOf(t.column, t.done);
  const overdue = t.dueDate && !t.done && new Date(t.dueDate) < new Date(new Date().toDateString());

  return (
    <div className="divide-y divide-border">
      <div className="pb-2">
        <Prop label="Статус">
          {t.done ? (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Icon name="CircleCheck" className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
              Выполнена
              {t.completedAt ? <span className="text-muted-foreground">· {fmtDate(t.completedAt)}</span> : null}
            </span>
          ) : (
            <span>Открыта</span>
          )}
        </Prop>
        <Prop label="Колонка">
          <button
            type="button"
            onClick={onMove}
            aria-label={`Колонка: ${t.column ?? "нет"}. Перенести`}
            className="-mx-1.5 inline-flex max-w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <StatusDot status={statusOf(t.column, false)} />
            <span className="truncate">{t.column ?? STATUS_TITLE[status] ?? "—"}</span>
            <Icon name="ChevronDown" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
          {t.done && t.column && statusOf(t.column, false) !== "готово" ? (
            <span className="mt-0.5 block text-xs text-amber-600 dark:text-amber-400">Выполнена, но не в «Готово»</span>
          ) : null}
        </Prop>
        <Prop label="Проект">
          {t.projectId ? (
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-1">
              <button type="button" className="truncate text-left hover:underline" onClick={() => onProject(t.projectId!)}>
                {t.projectName}
              </button>
              {t.board ? (
                <button
                  type="button"
                  onClick={onMove}
                  className="text-muted-foreground hover:text-foreground hover:underline"
                  title="Сменить доску"
                >
                  · {t.board}
                </button>
              ) : null}
            </span>
          ) : (
            <span className="text-muted-foreground">без проекта</span>
          )}
        </Prop>
        <CycleProp t={t} reload={reload} />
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
              {!t.done ? (
                <span className={cn("text-muted-foreground", overdue && "text-destructive/80")}> · {fmtRel(t.dueDate)}</span>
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
      <div className="pt-2">
        <Prop label="Автор">{t.author ? <PersonChip name={t.author} /> : "—"}</Prop>
        <Prop label="Создана">{fmtDate(t.createdAt)}</Prop>
        <Prop label="Обновлена">{fmtAgo(t.updatedAt)}</Prop>
      </div>
    </div>
  );
}

function Comments({ t, reload, canWrite }: { t: TaskCard; reload: () => void; canWrite: boolean }) {
  const rpc = useRpc<typeof rpcContract>();
  // Черновик переживает закрытие окна: по ключу задачи в localStorage.
  const draftKey = `ewk-hub:draft:${t.id}`;
  const [text, setTextRaw] = useState(() => {
    try {
      return localStorage.getItem(draftKey) ?? "";
    } catch {
      return "";
    }
  });
  const [pending, setPending] = useState<string | null>(null);

  const setText = (v: string) => {
    setTextRaw(v);
    try {
      if (v) localStorage.setItem(draftKey, v);
      else localStorage.removeItem(draftKey);
    } catch {
      /* без черновика */
    }
  };

  // Комментарий появляется в ленте сразу; при ошибке возвращается в поле.
  const send = async () => {
    const body = text.trim();

    if (!body || pending) return;
    setPending(body);
    setText("");

    try {
      const r = await rpc.call("ewk.write", { argv: ["comment", "create", "--task", String(t.id), "--text", body] });

      if (r.exitCode !== 0) throw new Error(r.stderr || r.stdout);
      reload();
    } catch (e) {
      setText(body);
      toast.error(`Комментарий не отправлен: ${errText(e)}`);
    } finally {
      setPending(null);
    }
  };
  const sending = pending !== null;

  return (
    <Section title="Комментарии" count={t.commentsCount || undefined}>
      <div className="space-y-4">
        {t.comments.map((c) => (
          <div key={c.id} className="flex gap-3">
            <Avatar name={c.author} size="md" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-medium">{c.author}</span>
                {c.replyToAuthor ? <span className="text-xs text-muted-foreground">ответ {c.replyToAuthor}</span> : null}
                <span className="text-xs text-muted-foreground">{fmtAgo(c.createdAt)}</span>
              </div>
              <RichText text={c.text.replace(FILE_URL, "(вложение)")} />
            </div>
          </div>
        ))}

        {pending ? (
          <div className="flex gap-3 opacity-60" aria-live="polite">
            <Avatar name="Вы" size="md" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs text-muted-foreground">отправляется…</div>
              <RichText text={pending} />
            </div>
          </div>
        ) : null}

        <div className="rounded-lg border border-border bg-card focus-within:ring-1 focus-within:ring-ring">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
            }}
            rows={2}
            disabled={!canWrite}
            placeholder={canWrite ? "Написать комментарий…" : "Чтобы писать в Weeek от своего имени, подключите личный ключ Weeek"}
            aria-label="Комментарий в Weeek"
            className="block w-full resize-y bg-transparent px-3 py-2 text-sm outline-none"
          />
          <div className="flex items-center justify-between gap-2 border-t border-border px-2 py-1.5">
            {canWrite ? (
              <span className="text-xs text-muted-foreground">Ctrl+Enter — отправить</span>
            ) : (
              <Button size="sm" variant="link" className="h-auto px-1 text-xs" onClick={askWeeekKey}>
                Подключить ключ Weeek
              </Button>
            )}
            <Button size="sm" disabled={sending || !text.trim() || !canWrite} onClick={() => void send()}>
              <Icon name="Sent" aria-hidden /> Отправить
            </Button>
          </div>
        </div>
      </div>
    </Section>
  );
}

function TaskBody({ id, onOpen }: { id: number; onOpen: (id: number | null) => void }) {
  const nav = useBbNavigate();
  const card = useEwk(["task", "show", String(id), "--comments", "all"], normTaskCard);
  const t = card.data;
  const project = useEwk(t?.projectId ? ["project", "show", String(t.projectId)] : null, normProjectCard);
  const boards = useEwk(t?.projectId ? ["board", "list", "--project", String(t.projectId), "--limit", "all"] : null, BOARDS);
  const [move, setMove] = useState<"close" | "move" | null>(null);
  const [log, setLog] = useState<{ entry?: TimeEntry } | null>(null);
  const key = useWeeekKey();
  const canWrite = key.connected !== false;
  const [agent, setAgent] = useState<Kind | null>(null);
  const copy = useCopiedFeedback();
  const weeekTimer = Boolean(t?.timer);
  const { reload } = card;
  const threads = useTaskThreads();

  // Таймер в Weeek могут запустить или остановить там — перечитываем карточку: пока он идёт — часто,
  // иначе раз в минуту и при возврате в окно. Перечитывание тихое, без скелетона.
  useEffect(() => {
    const every = setInterval(() => document.visibilityState === "visible" && reload(), weeekTimer ? 15_000 : 60_000);
    const onShow = () => document.visibilityState === "visible" && reload();

    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);

    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [weeekTimer, reload]);

  if (!t) {
    if (card.error) return <ErrorBox text={card.error} />;
    if (card.loading || card.data === undefined) return <Loading what={`задачу #${id}`} />;

    return <ErrorBox text={`Задача #${id} не найдена.`} />;
  }

  const related: Array<Rel & { rel: string }> = [
    ...(t.parent ? [{ ...t.parent, rel: "родительская" }] : []),
    ...t.mentions.map((s) => ({ ...s, rel: "ссылается" })),
    ...t.mentionedBy.map((s) => ({ ...s, rel: "упомянута в" })),
  ];
  const subLogged = t.subTasks.reduce((a, s) => a + (s.loggedMin ?? 0), 0);
  const toProject = (pid: number) => {
    onOpen(null);
    nav.toPluginPanel(PANEL, { subPath: `projects/${pid}` });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border pl-5 pr-12 text-sm">
        <nav className="flex min-w-0 flex-1 items-center gap-1.5 text-muted-foreground" aria-label="Где задача">
          {t.projectId ? (
            <button type="button" className="truncate hover:text-foreground" onClick={() => toProject(t.projectId!)}>
              {t.projectName}
            </button>
          ) : (
            <span>без проекта</span>
          )}
          {t.board ? (
            <>
              <Icon name="ChevronRight" className="size-3.5 shrink-0" />
              <span className="truncate">{t.board}</span>
            </>
          ) : null}
          <Icon name="ChevronRight" className="size-3.5 shrink-0" />
          <span className="font-mono text-xs text-foreground">#{t.id}</span>
          <CopyIconButton
            copied={copy.copied}
            onCopy={() => void navigator.clipboard.writeText(t.url).then(copy.markCopied)}
            label="Скопировать ссылку на задачу"
          />
        </nav>
        {canWrite ? (
          <TimerButton
            taskId={t.id}
            done={t.done}
            timer={t.timer}
            onTimer={(timer) => card.mutate((d) => ({ ...d, timer }))}
            onChanged={reload}
            onLog={() => setLog({})}
          />
        ) : (
          <Button size="sm" variant="outline" onClick={askWeeekKey}>
            Подключить Weeek
          </Button>
        )}
        <OpenThreadButton threads={threads.byTask.get(t.id)} />
        <AgentMenu onPick={setAgent} />
        <Button size="sm" variant={t.done ? "ghost" : "default"} disabled={!t.projectId || !canWrite} onClick={() => setMove("close")}>
          <Icon name={t.done ? "ArrowReloadHorizontal" : "Check"} /> {t.done ? "Открыть снова" : "Завершить"}
        </Button>
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Ext
                href={t.url}
                aria-label="Открыть в Weeek"
                className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground"
              >
                <Icon name="ExternalLink" className="size-4" />
              </Ext>
            </TooltipTrigger>
            <TooltipContent>Открыть в Weeek</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </header>

      <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-h-0 overflow-y-auto">
          <div className="mx-auto max-w-3xl space-y-8 px-8 py-6">
            <div className="space-y-4">
              <DialogTitle className="text-2xl font-semibold leading-tight tracking-tight [text-wrap:balance]">{t.title}</DialogTitle>
              <DialogDescription className="sr-only">Задача Weeek #{t.id}</DialogDescription>
              {agent ? (
                <AgentComposer
                  task={{
                    id: t.id,
                    title: t.title,
                    projectId: t.projectId,
                    projectName: t.projectName,
                  }}
                  repos={(project.data?.repos ?? []).filter((r) => !r.archived).map((r) => r.name)}
                  kind={agent}
                  onClose={() => setAgent(null)}
                />
              ) : null}
              {t.description.trim() ? (
                <Clamp>
                  <RichText text={t.description.replace(FILE_URL, "(вложение)")} />
                </Clamp>
              ) : (
                <Ext href={t.url} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
                  Добавить описание в Weeek <Icon name="ExternalLink" className="size-3.5" aria-hidden />
                </Ext>
              )}
              {t.files.length ? (
                <div className="flex flex-wrap gap-2">
                  {t.files.map((f) => (
                    <span key={f.ref} className="inline-flex max-w-full items-center gap-2 rounded-md bg-muted/60 px-2 py-1 text-xs">
                      <Icon name="FileAttachment" className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{f.name}</span>
                      {f.size ? <span className="shrink-0 text-muted-foreground">{Math.max(1, Math.round(f.size / 1024))} КБ</span> : null}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            {t.subTasks.length ? (
              <Section
                title="Подзадачи"
                fold="subtasks"
                count={`${t.subTasks.filter((s) => s.done).length}/${t.subTasks.length}`}
                summary={subLogged ? <span className="tabular-nums text-muted-foreground">{fmtMin(subLogged)}</span> : null}
                right={subLogged ? <span className="tabular-nums text-muted-foreground">{fmtMin(subLogged)}</span> : null}
              >
                <TaskList items={t.subTasks} onOpen={onOpen} note={(s) => timeOf(s.loggedMin, s.estimateMin, s.done)} />
              </Section>
            ) : null}

            {related.length ? (
              <Section title="Связанные" count={related.length}>
                <TaskList
                  items={related}
                  onOpen={onOpen}
                  note={(r) => <span className="text-muted-foreground">{(r as Rel & { rel: string }).rel}</span>}
                />
              </Section>
            ) : null}

            <TaskThreadsSection taskId={t.id} threads={threads} />

            {t.code && (t.code.pulls.length || t.code.branches.length || t.code.commits.length) ? <CodeSection code={t.code} /> : null}

            <TimeSection t={t} onOpen={onOpen} onEdit={(entry) => setLog({ entry })} reload={card.reload} />

            <Comments t={t} reload={card.reload} canWrite={canWrite} />
          </div>
        </div>

        <aside className="min-h-0 overflow-y-auto border-t border-border bg-muted/20 px-4 py-4 md:border-l md:border-t-0">
          <Sidebar
            t={t}
            onProject={toProject}
            onMove={() => (canWrite ? t.projectId && setMove("move") : askWeeekKey())}
            reload={card.reload}
          />
        </aside>
      </div>

      <MoveDialog
        task={{
          id: t.id,
          done: t.done,
          boardId: t.boardId,
          columnId: t.columnId,
        }}
        boards={boards.data ?? []}
        open={move !== null}
        mode={move ?? "move"}
        onClose={() => setMove(null)}
        onApply={(patch) => card.mutate((d) => ({ ...d, ...patch, completedAt: patch.done ? new Date().toISOString() : d.completedAt }))}
        onRevert={card.reload}
      />
      <LogDialog taskId={t.id} open={log !== null} entry={log?.entry} onClose={() => setLog(null)} onDone={card.reload} />
    </div>
  );
}

/** Окно задачи поверх любой страницы. id = null — закрыто. */
export function TaskDialog({ id, onOpen }: { id: number | null; onOpen: (id: number | null) => void }) {
  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onOpen(null)}>
      <DialogContent className="flex h-[90vh] w-[min(84rem,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 [&_a:focus-visible]:outline-none [&_a:focus-visible]:ring-1 [&_a:focus-visible]:ring-ring [&_button:focus-visible]:outline-none [&_button:focus-visible]:ring-1 [&_button:focus-visible]:ring-ring">
        {id !== null ? <TaskBody key={id} id={id} onOpen={onOpen} /> : null}
      </DialogContent>
    </Dialog>
  );
}
