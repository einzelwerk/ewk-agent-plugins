// Данные страницы: типы ответов Hub, загрузка команд ewk, форматирование.
import { useCallback, useEffect, useState } from "react";
import { experimental_useRpcQuery as useRpcQuery, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { rpcContract, type RunResult } from "../contract";

export const PANEL = "ewk";

export interface Task {
  id: number;
  title: string;
  url: string;
  projectId: number | null;
  projectName: string | null;
  board: string | null;
  boardId: number | null;
  column: string | null;
  columnId: number | null;
  status: string;
  done: boolean;
  assignees: string[];
  estimateMin: number | null;
  loggedMin: number;
  overrun: number | null;
  dueDate: string | null;
  priority: number | null;
  tags: string[];
  updatedAt: string | null;
  completedAt: string | null;
}

export interface TaskCode {
  branches: Array<{ repo: string; name: string; url: string | null }>;
  pulls: Array<{
    repo: string;
    number: number;
    title: string | null;
    state: string | null;
    author: string | null;
    branch: string | null;
    url: string | null;
    at: string | null;
  }>;
  commits: Array<{ repo: string; sha: string; title: string | null; author: string | null; branch: string | null; url: string | null; at: string | null }>;
}

export interface TaskCard {
  id: number;
  title: string;
  url: string;
  projectId: number | null;
  projectName: string | null;
  board: string | null;
  column: string | null;
  done: boolean;
  assignees: string[];
  author: string | null;
  estimateMin: number | null;
  loggedMin: number;
  timeByPerson: Array<{ person: string; loggedMin: number }>;
  /** День последнего списания, ГГГГ-ММ-ДД. */
  lastLoggedDate: string | null;
  dueDate: string | null;
  priority: number | null;
  tags: string[];
  customFields: Array<{ name: string; value: unknown }>;
  createdAt: string | null;
  updatedAt: string | null;
  completedAt: string | null;
  parent: TaskLink | null;
  subTasks: Array<{ id: number; title?: string; status?: string; done?: boolean; loggedMin?: number; estimateMin?: number | null }>;
  mentions: TaskLink[];
  mentionedBy: TaskLink[];
  /** where: task — вложение задачи, description — картинка в описании, comment — в комментарии commentId. */
  files: Array<{
    ref: string;
    name: string;
    size: number | null;
    where: "task" | "description" | "comment" | string;
    commentId?: number | null;
    service: string | null;
  }>;
  /** Ветки, PR и коммиты задачи; null — нет или нет доступа к GitHub в Hub. */
  code?: TaskCode | null;
  /** Деплой влитых PR задачи по приложениям (нужен доступ к Coolify). */
  deploys: Array<{
    app: string;
    appUuid: string;
    environment: string | null;
    pr: number;
    state: string;
    finishedAt: string | null;
  }>;
  description: string;
  commentsCount: number;
  comments: Array<{ id: number; author: string; createdAt: string; replyToAuthor: string | null; text: string }>;
  timeEntries: TimeEntry[];
  timer: { person: string | null; startedAt: string; mine?: boolean } | null;
  /** Время всего дерева подзадач — Weeek его в родителя не суммирует. */
  subtaskTime?: {
    tasks: number;
    estimateMin: number | null;
    estimated?: number;
    loggedMin: number;
    entries: Array<TimeEntry & { taskId: number; taskTitle: string }>;
  } | null;
  boardId: number | null;
  columnId: number | null;
  /** Цикл задачи в Hub (docs/autonomy.md Hub); null — не задан. */
  cycle?: { cycle: Cycle; autonomy: Autonomy; setBy: string; setAt: string } | null;
  /** Кто держит задачу: человек, ассистент, попытка, до какого времени; null — свободна. */
  claim?: { person: string; holder: string; attempt: number; expiresAt: string } | null;
  /** Сколько было захватов задачи. */
  attempts?: number;
}

export type Cycle = "fix" | "feature" | "large" | "nocode" | "release";
export type Autonomy = "none" | "pr" | "stage";

/** Циклы задач: подпись и что делает ассистент. Тот же список, что в Hub (src/autonomy/cycles.ts). */
export const CYCLES: Array<{ id: Cycle; label: string; hint: string }> = [
  { id: "fix", label: "Фикс", hint: "ветка, PR в интеграционную ветку, стейдж" },
  { id: "feature", label: "Фича", hint: "план, PR в dev, стейдж, передача фронту" },
  { id: "large", label: "Крупная", hint: "исследование, план с подтверждением, ревью другим ассистентом" },
  { id: "nocode", label: "Без кода", hint: "исследование, оценка, ТЗ, документ" },
  { id: "release", label: "Релиз", hint: "PR из dev в main, только человек" },
];

export const AUTONOMY: Array<{ id: Autonomy; label: string }> = [
  { id: "none", label: "только советует" },
  { id: "pr", label: "сам до PR" },
  { id: "stage", label: "сам до стейджа" },
];

/** Родительская задача и ссылки: коротко. */
export interface TaskLink {
  id: number;
  title?: string;
  status?: string;
  done?: boolean;
  column?: string | null;
}

export interface TimeEntry {
  /** id записи в Weeek; mine — своя, её можно исправить или удалить. */
  id?: string | null;
  mine?: boolean;
  date: string;
  person: string;
  minutes: number;
  overtime: boolean;
  taskId?: number;
  taskTitle?: string;
}

export interface Board {
  id: number;
  name: string;
  columns: Array<{ id: number; name: string; status: string; open: number }>;
}

export interface ProjectCard {
  id: number;
  name: string;
  url: string;
  client: string | null;
  portfolio: string | null;
  access: string;
  team: string[];
  /** Hub отдаёт timeSec; нормализатор переводит в минуты. */
  worked90d: Array<{ person: string; minutes: number }>;
  /** Минуты (в Hub — estimateSec, loggedSec, lastDoneAt). */
  tasks: { open: number; done: number; estimate: number; logged: number; lastDone: string | null } | null;
  /** Проблемы проекта: Coolify, блокеры, просроченные задачи. */
  problems: string[];
  hubBlock: { found: boolean; wiki?: string; links: Record<string, string> };
  repos: Array<{
    name: string;
    url: string;
    archived: boolean;
    component: string | null;
    openPulls: number;
    pushedAt: string | null;
    via: string[];
  }>;
  /** Ресурсы Coolify из связанных репозиториев; null — нет доступа к Coolify. */
  coolify?: Array<{
    uuid: string;
    name: string;
    kind: "application" | "database" | "service";
    environment: string | null;
    /** Окружение по Hub. */
    env?: "prod" | "stage" | null;
    /** Ключ Hub: running, unhealthy, exited… */
    status: string;
    branch: string | null;
    domains: string[];
    server: string | null;
    buildPack: string | null;
    lastDeployment: { status: string; createdAt: string; commit: string | null; message: string | null } | null;
    problems: string[];
  }> | null;
}

export type FixAction =
  | { kind: "run"; label: string; argv: string[]; confirm: string }
  | { kind: "agent"; label: string; prompt: string; repo?: string }
  | {
      kind: "manual";
      label: string;
      title: string;
      steps: string[];
      text?: string;
      url?: string;
      urlLabel?: string;
      input?: { label: string; placeholder?: string; options: string[]; value?: string; template: string };
    }
  | { kind: "details"; label: string; argv: string[] };

export type Level = "error" | "warning" | "info";

export interface DoctorItem {
  projectId?: number;
  project?: string;
  repo?: string;
  text: string;
  actions?: FixAction[];
}

export interface DoctorCheck {
  service: "weeek" | "wiki" | "github" | "coolify";
  code: string;
  level: Level;
  title: string;
  hint: string;
  count: number;
  items: DoctorItem[];
}

export interface DoctorData {
  scope: string;
  projects: number;
  checks: DoctorCheck[];
  notes: string[];
}

export interface SearchData {
  projects: Array<{ id: number; name: string; client: string | null; inactive: boolean }>;
  tasks: Task[];
  repos: Array<{ name: string; url: string; archived: boolean; projectIds: number[] }>;
}

export interface WikiHit {
  title: string;
  url: string;
  context?: string;
}

// ── Ответы Hub → типы страницы ──
// Hub не выводит в JSON пустые поля (null, "", [], {}), списки отдаёт как {items, total}.
// Нормализаторы возвращают пропущенные поля, чтобы страница работала с полными типами.

type Raw = Record<string, unknown>;

const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});

/** Список из ответа {items, total}; каждый элемент — через norm. */
export function itemsOf<T>(norm: (raw: unknown) => T): (raw: unknown) => T[] {
  return (raw) => {
    const items = obj(raw).items;

    return Array.isArray(items) ? items.map(norm) : [];
  };
}

const TASK_DEFAULTS = {
  projectId: null,
  projectName: null,
  board: null,
  boardId: null,
  column: null,
  columnId: null,
  done: false,
  assignees: [],
  estimateMin: null,
  loggedMin: 0,
  overrun: null,
  dueDate: null,
  priority: null,
  tags: [],
  updatedAt: null,
  completedAt: null,
};

export const normTask = (raw: unknown): Task => ({ ...TASK_DEFAULTS, ...obj(raw) }) as unknown as Task;

export const normTimeEntry = (raw: unknown): TimeEntry => ({ overtime: false, minutes: 0, ...obj(raw) }) as unknown as TimeEntry;

export const normBoard = (raw: unknown): Board => {
  const b = obj(raw);

  return { ...b, columns: Array.isArray(b.columns) ? b.columns.map((c) => ({ open: 0, ...obj(c) })) : [] } as unknown as Board;
};

export function normTaskCard(raw: unknown): TaskCard {
  const r = obj(raw);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const code = r.code ? obj(r.code) : null;
  const sub = r.subtaskTime ? obj(r.subtaskTime) : null;

  return {
    ...TASK_DEFAULTS,
    author: null,
    lastLoggedDate: null,
    createdAt: null,
    parent: null,
    description: "",
    commentsCount: 0,
    timer: null,
    ...r,
    timeByPerson: list(r.timeByPerson),
    customFields: list(r.customFields),
    mentions: list(r.mentions),
    mentionedBy: list(r.mentionedBy),
    subTasks: list(r.subTasks),
    deploys: list(r.deploys),
    files: list(r.files).map((f) => ({ size: null, where: "", service: null, ...obj(f) })),
    code: code
      ? {
          branches: list(code.branches).map((b) => ({ url: null, ...obj(b) })),
          pulls: list(code.pulls).map((p) => ({
            title: null,
            state: null,
            author: null,
            branch: null,
            url: null,
            at: null,
            ...obj(p),
          })),
          commits: list(code.commits).map((c) => ({ title: null, author: null, branch: null, url: null, at: null, ...obj(c) })),
        }
      : null,
    comments: list(r.comments).map((c) => ({ replyToAuthor: null, text: "", ...obj(c) })),
    timeEntries: list(r.timeEntries).map(normTimeEntry),
    subtaskTime: sub
      ? { tasks: 0, estimateMin: null, loggedMin: 0, ...sub, entries: list(sub.entries).map(normTimeEntry) }
      : null,
  } as unknown as TaskCard;
}

export function normProjectCard(raw: unknown): ProjectCard {
  const r = obj(raw);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const hub = obj(r.hubBlock);
  const t = r.tasks ? obj(r.tasks) : null;
  const min = (sec: unknown) => Math.round((Number(sec) || 0) / 60);

  return {
    client: null,
    portfolio: null,
    access: "",
    ...r,
    tasks: t
      ? {
          open: Number(t.open) || 0,
          done: Number(t.done) || 0,
          estimate: min(t.estimateSec),
          logged: min(t.loggedSec),
          lastDone: typeof t.lastDoneAt === "string" ? t.lastDoneAt : null,
        }
      : null,
    problems: list(r.problems),
    team: list(r.team),
    worked90d: list(r.worked90d).map((w) => ({ person: String(obj(w).person ?? ""), minutes: min(obj(w).timeSec) })),
    hubBlock: { found: false, ...hub, links: obj(hub.links) },
    repos: list(r.repos).map((x) => ({
      archived: false,
      component: null,
      openPulls: 0,
      pushedAt: null,
      via: [],
      ...obj(x),
    })),
    coolify: Array.isArray(r.coolify)
      ? r.coolify.map((x) => {
          const c = obj(x);

          return {
            environment: null,
            branch: null,
            domains: [],
            server: null,
            buildPack: null,
            problems: [],
            ...c,
            lastDeployment: c.lastDeployment ? { commit: null, message: null, ...obj(c.lastDeployment) } : null,
          };
        })
      : null,
  } as unknown as ProjectCard;
}

export function normDoctor(raw: unknown): DoctorData {
  const r = obj(raw);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);

  return {
    scope: "",
    projects: 0,
    ...r,
    checks: list(r.checks).map((c) => ({ hint: "", count: 0, ...obj(c), items: list(obj(c).items) })),
    notes: list(r.notes),
  } as unknown as DoctorData;
}

export function normSearch(raw: unknown): SearchData {
  const r = obj(raw);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);

  return {
    projects: list(r.projects).map((p) => ({ client: null, inactive: false, ...obj(p) })),
    tasks: list(r.tasks).map(normTask),
    repos: list(r.repos).map((x) => ({ archived: false, projectIds: [], ...obj(x) })),
  } as unknown as SearchData;
}

export const normPerson = (raw: unknown): Person =>
  ({ email: null, position: null, avatar: null, openTasks: 0, projects: [], ...obj(raw) }) as unknown as Person;

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Команда ewk с --json: данные, загрузка, ошибка, перезагрузка. argv = null — не загружать.
 * norm — привести ответ Hub к типу страницы (itemsOf(normTask), normProjectCard…); без него — как есть.
 */
export function useEwk<T>(argv: string[] | null, norm?: (raw: unknown) => T) {
  const rpc = useRpc<typeof rpcContract>();
  const key = argv ? JSON.stringify(argv) : "";
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: Boolean(argv) });
  const [tick, setTick] = useState(0);

  // После любой записи в Weeek (с этой или другой страницы) — тихо перечитать. Поиск не трогаем.
  useRealtime("ewk-hub-tasks", () => {
    if (argv && argv[0] !== "search" && argv[0] !== "doc") setTick((n) => n + 1);
  });

  useEffect(() => {
    if (!argv) {
      setState({ loading: false });

      return;
    }

    let live = true;

    setState((s) => ({ ...s, loading: true }));
    rpc.call("ewk.run", { argv: [...argv, "--json"] }).then(
      (r: RunResult) => {
        if (!live) return;
        if (r.exitCode !== 0) setState({ loading: false, error: (r.stderr || r.stdout).trim() || "ошибка" });
        else setState({ loading: false, data: norm ? norm(r.data) : (r.data as T) });
      },
      (e: unknown) => live && setState({ loading: false, error: errText(e) }),
    );

    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  return {
    ...state,
    reload,
    /** Оптимистично поправить данные на месте, пока запись идёт в Weeek. */
    mutate: (fn: (d: T) => T) => setState((s) => (s.data === undefined ? s : { ...s, data: fn(s.data) })),
  };
}

export function useAuth() {
  const q = useRpcQuery({ contract: rpcContract, method: "auth.status", input: null });

  useRealtime("ewk-hub-auth", () => void q.refetch());

  return q;
}

export const fmtMin = (m: number | null | undefined) => {
  if (m == null) return "—";
  if (m === 0) return "0";
  const h = Math.floor(m / 60);
  const r = m % 60;

  return h ? (r ? `${h}ч ${r}м` : `${h}ч`) : `${r}м`;
};

/** «5 дек. 26» — год двумя цифрами. */
export const fmtDate = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = new Date(s);

  return `${d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })} ${String(d.getFullYear()).slice(2)}`;
};

/** «сегодня», «вчера», «через 3 дн.», «2 дн. назад» — для сроков и дат записей. */
export const fmtRel = (s: string | null | undefined) => {
  if (!s) return "";
  const d = Math.round((new Date(s.slice(0, 10)).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);

  return d === 0 ? "сегодня" : d === -1 ? "вчера" : d === 1 ? "завтра" : d > 0 ? `через ${d} дн.` : `${-d} дн. назад`;
};

/** Сегодня, ГГГГ-ММ-ДД по местному времени. */
export const todayIso = () => {
  const d = new Date();

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const fmtAgo = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = Math.round((Date.now() - new Date(s).getTime()) / 86_400_000);

  return d <= 0 ? "сегодня" : d === 1 ? "вчера" : d < 30 ? `${d} дн. назад` : fmtDate(s);
};

/** Общие статусы Hub в порядке работы — колонки «Моих задач». */
export const STATUS_ORDER = ["к работе", "в работе", "на проверке", "блокер", "другое", "готово"];

export const STATUS_TITLE: Record<string, string> = {
  "к работе": "К работе",
  "в работе": "В работе",
  "на проверке": "На проверке",
  блокер: "Блокер",
  другое: "Другое",
  готово: "Готово",
  закрыта: "Закрыта",
};

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Приоритет Weeek: 0 низкий, 1 средний, 2 высокий, 3 заморожен. */
export const PRIORITY: Record<number, { label: string; className: string }> = {
  0: { label: "Низкий", className: "text-muted-foreground" },
  1: { label: "Средний", className: "text-amber-600 dark:text-amber-400" },
  2: { label: "Высокий", className: "text-destructive" },
  3: { label: "Заморожен", className: "text-sky-600 dark:text-sky-400" },
};

/** Цвет точки статуса. */
export const STATUS_DOT: Record<string, string> = {
  "к работе": "bg-muted-foreground/60",
  "в работе": "bg-sky-500",
  "на проверке": "bg-violet-500",
  блокер: "bg-destructive",
  другое: "bg-muted-foreground/40",
  готово: "bg-emerald-500",
  закрыта: "bg-emerald-500",
};

export interface Person {
  id: string;
  name: string;
  email: string | null;
  position: string | null;
  avatar: string | null;
  openTasks: number;
  projects: Array<{ id: number; name: string; minutes: number }>;
}

let peopleCache: Promise<Person[]> | null = null;
const peopleListeners = new Set<(p: Person[]) => void>();
let peopleNow: Person[] | null = null;

/** Люди Weeek (аватары, должности) — один запрос на страницу. */
export function usePeople(): Person[] | null {
  const rpc = useRpc<typeof rpcContract>();
  const [list, setList] = useState<Person[] | null>(peopleNow);

  useEffect(() => {
    peopleListeners.add(setList);
    peopleCache ??= rpc.call("ewk.run", { argv: ["person", "list", "--limit", "all", "--json"] }).then(
      (r) => (r.exitCode === 0 ? itemsOf(normPerson)(r.data) : []),
      () => [],
    );
    void peopleCache.then((p) => {
      peopleNow = p;
      for (const l of peopleListeners) l(p);
    });

    return () => {
      peopleListeners.delete(setList);
    };
  }, [rpc]);

  return list;
}

/** Состояние задачи по колонке Weeek (как у Hub: к работе, в работе, на проверке, блокер, готово). */
export function statusOf(column: string | null, done: boolean): string {
  if (done) return "готово";
  const c = (column ?? "").toLowerCase();

  if (/готов|done|закры/.test(c)) return "готово";

  if (/блок|block|ожида|hold/.test(c)) return "блокер";
  if (/провер|review|тест|qa/.test(c)) return "на проверке";
  if (/работ|progress|делаю|разраб/.test(c) && !/к работе|todo|to do/.test(c)) return "в работе";

  return "к работе";
}

/**
 * Факт против оценки, одна шкала на весь плагин (пороги как у RAG-статусов в разработке:
 * ±10% — в рамках, до +25% — внимание, дальше — красная зона). Цель команды — вписываться
 * в оценку и оставлять запас, поэтому «≤ 90%» выделен отдельно.
 * Открытая задача ниже оценки — нейтрально: работа идёт, хвалить рано.
 */
export type BudgetTone = "under" | "on" | "warn" | "over" | "neutral";

export function budgetTone(logged: number, estimate: number | null | undefined, done: boolean): BudgetTone {
  if (!estimate || !logged) return "neutral";
  const r = logged / estimate;

  if (r > 1.25) return "over";
  if (r > 1.1) return "warn";
  if (!done) return r > 1 ? "on" : "neutral";

  return r <= 0.9 ? "under" : "on";
}

export const BUDGET: Record<BudgetTone, { text: string; label: string }> = {
  under: { text: "text-emerald-600 dark:text-emerald-400 font-semibold", label: "с запасом" },
  on: { text: "text-green-600 dark:text-green-400", label: "в оценке" },
  warn: { text: "text-amber-600 dark:text-amber-400", label: "выше оценки" },
  over: { text: "text-red-600 dark:text-red-400", label: "сильно выше оценки" },
  neutral: { text: "", label: "" },
};
