// EWK Hub для bb — раздел «EWK»: мои задачи (канбан), проекты и их доски, doctor, поиск,
// окно задачи с запуском агента и комментариями. На главной bb — мои задачи, в треде — его задача Weeek.
import { useMemo, useState, type ReactNode } from "react";
import {
  definePluginApp,
  experimental_DetailRow as DetailRow,
  experimental_InfoSection as InfoSection,
  experimental_THREAD_INFO_SECTION_GROUPS as SECTION_GROUPS,
  experimental_useRpcQuery as useRpcQuery,
  useBbNavigate,
  useRpc,
  type ExperimentalThreadInfoProps,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { rpcContract, type ProjectRow } from "./contract";
import { ErrorBox, Ext, Loading, Muted, Pill, Section, Stat, Tabs } from "./ui/common";
import {
  errText,
  fmtAgo,
  fmtMin,
  PANEL,
  STATUS_ORDER,
  STATUS_TITLE,
  useAuth,
  useEwk,
  type Board,
  type DoctorData,
  type ProjectCard,
  type SearchData,
  type Task,
  type TaskCard,
  type WikiHit,
} from "./ui/data";
import { DoctorList } from "./ui/doctor";
import { FolderSelect, useFolder } from "./ui/folders";
import { Kanban, TaskTile, type KanbanColumn } from "./ui/kanban";
import { TaskDialog } from "./ui/task";

type Open = (id: number | null) => void;

// ── подключение ──

function ConnectCard() {
  const rpc = useRpc<typeof rpcContract>();
  const nav = useBbNavigate();
  const [busy, setBusy] = useState(false);

  return (
    <div className="mx-auto max-w-lg space-y-3 rounded-lg border border-border bg-card p-5">
      <h2 className="text-base font-semibold">Подключите EWK Hub</h2>
      <p className="text-sm text-muted-foreground">
        Вход через EWK ID, как в Claude и CLI. Плагин видит то же, что и вы. Агентам — только чтение; писать
        (комментарии, связи) можно только вашими кнопками.
      </p>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);

          try {
            const { url } = await rpc.call("auth.start", null);

            if (!nav.openUrl(url)) window.open(url, "_blank", "noopener");
          } catch (e) {
            toast.error(errText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Icon name="Plug02" /> Подключить
      </Button>
    </div>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const auth = useAuth();

  if (auth.isLoading) return <Loading what="статус" />;
  if (auth.error) return <ErrorBox text={auth.error.message} />;
  if (!auth.data?.connected) return <ConnectCard />;

  return (
    <>
      {auth.data.error ? <ErrorBox text={auth.data.error} /> : null}
      {children}
    </>
  );
}

// ── мои задачи ──

function byStatus(tasks: Task[]): KanbanColumn[] {
  const cols = STATUS_ORDER.map((s) => ({
    id: s,
    title: STATUS_TITLE[s] ?? s,
    tasks: tasks.filter((t) => (t.done ? "готово" : t.status) === s),
  }));

  return cols.filter((c) => c.tasks.length || ["к работе", "в работе", "на проверке", "готово"].includes(c.id));
}

function MyBoard({ onOpen }: { onOpen: Open }) {
  const open = useEwk<Task[]>(["my", "tasks", "--limit", "all"]);
  const done = useEwk<Task[]>(["weeek", "tasks", "--assignee", "me", "--done", "--since", "7d", "--limit", "50"]);
  const [project, setProject] = useState("");
  const all = useMemo(() => [...(open.data ?? []), ...(done.data ?? [])], [open.data, done.data]);
  const projects = useMemo(() => [...new Set(all.map((t) => t.projectName ?? "без проекта"))].sort(), [all]);
  const shown = all.filter((t) => !project || (t.projectName ?? "без проекта") === project);
  const cols = byStatus(shown);
  const doneCol = cols.find((c) => c.id === "готово");

  if (doneCol) doneCol.note = `${doneCol.tasks.length} за 7 дней`;

  return (
    <Section
      title={`Мои задачи${open.data ? ` — ${open.data.length} открыто` : ""}`}
      bare
      right={
        <div className="flex items-center gap-2">
          <select
            className="h-8 rounded-md border border-input bg-transparent px-2 text-sm"
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">Все проекты</option>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <Button size="sm" variant="ghost" aria-label="Обновить" onClick={() => (open.reload(), done.reload())}>
            <Icon name="ArrowReloadHorizontal" />
          </Button>
        </div>
      }
    >
      {open.loading && !open.data ? (
        <Loading what="задачи" />
      ) : open.error ? (
        <ErrorBox text={open.error} />
      ) : (
        <Kanban columns={cols} onOpen={onOpen} showProject empty={<Muted>На вас нет открытых задач.</Muted>} />
      )}
    </Section>
  );
}

// ── проекты ──

function ProjectsList() {
  const nav = useBbNavigate();
  const [all, setAll] = useState(false);
  const [q, setQ] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const overview = useRpcQuery({ contract: rpcContract, method: "projects.overview", input: { all } });

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();

    return (overview.data?.projects ?? []).filter(
      (p: ProjectRow) =>
        (!onlyIssues || p.issues > 0) &&
        (!s ||
          p.name.toLowerCase().includes(s) ||
          (p.client ?? "").toLowerCase().includes(s) ||
          p.repos.some((r) => r.includes(s))),
    );
  }, [overview.data, q, onlyIssues]);

  return (
    <Section
      title={`Проекты${overview.data ? ` — ${rows.length}` : ""}`}
      bare
      right={
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 w-56"
            placeholder="Фильтр: проект, клиент, репо"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Tabs
            value={all ? "all" : "active"}
            onChange={(v) => setAll(v === "all")}
            items={[
              { id: "active", label: "Активные" },
              { id: "all", label: "Все" },
            ]}
          />
          <Button size="sm" variant={onlyIssues ? "secondary" : "ghost"} onClick={() => setOnlyIssues(!onlyIssues)}>
            Требуют внимания
          </Button>
        </div>
      }
    >
      {overview.isLoading ? (
        <Loading what="проекты" />
      ) : overview.error ? (
        <ErrorBox text={overview.error.message} />
      ) : !rows.length ? (
        <Muted>Ничего не найдено.</Muted>
      ) : (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => nav.toPluginPanel(PANEL, { subPath: `projects/${p.id}` })}
              className="space-y-2 rounded-lg border border-border bg-card p-3 text-left transition-colors hover:bg-state-hover"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{p.client ?? "клиент не указан"}</div>
                </div>
                {p.issues ? (
                  <Pill className="shrink-0 border-amber-500/50 text-amber-600 dark:text-amber-400">
                    <Icon name="AlertTriangle" className="size-3" /> {p.issues}
                  </Pill>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <Pill>
                  <Icon name="ListTodo" className="size-3" /> {p.openTasks} открыто
                </Pill>
                {p.repos.slice(0, 3).map((r) => (
                  <Pill key={r}>
                    <Icon name="GitBranch" className="size-3" /> {r}
                  </Pill>
                ))}
                {p.repos.length > 3 ? <Pill>+{p.repos.length - 3}</Pill> : null}
                {p.inactive ? <Pill>неактивен</Pill> : null}
                {p.access === "no-ai" ? <Pill>без AI</Pill> : null}
              </div>
            </button>
          ))}
        </div>
      )}
      {overview.data?.notes.length ? (
        <p className="text-xs text-muted-foreground">{overview.data.notes.join(" ")}</p>
      ) : null}
    </Section>
  );
}

// ── страница проекта ──

const openCount = (b: Board) => b.columns.reduce((s, c) => s + c.open, 0);

function ProjectBoard({ id, onOpen }: { id: number; onOpen: Open }) {
  const boards = useEwk<Board[]>(["weeek", "boards", String(id)]);
  const open = useEwk<Task[]>(["weeek", "tasks", String(id), "--limit", "all"]);
  const done = useEwk<Task[]>(["weeek", "tasks", String(id), "--done", "--since", "14d", "--limit", "200"]);
  const [boardId, setBoardId] = useState<number | null>(null);
  const [q, setQ] = useState("");

  const all = useMemo(() => {
    const s = q.trim().toLowerCase();

    return [...(open.data ?? []), ...(done.data ?? [])].filter(
      (t) =>
        !s ||
        t.title.toLowerCase().includes(s) ||
        String(t.id).includes(s) ||
        t.assignees.some((a) => a.toLowerCase().includes(s)),
    );
  }, [open.data, done.data, q]);

  // Доска по умолчанию — где больше всего открытых задач.
  const list = boards.data ?? [];
  const current = list.find((b) => b.id === boardId) ?? [...list].sort((a, b) => openCount(b) - openCount(a))[0];

  const columns: KanbanColumn[] = current
    ? current.columns.map((c) => ({
        id: String(c.id),
        title: c.name,
        tasks: all.filter((t) => t.columnId === c.id),
        note: c.status === "готово" ? "за 14 дней" : undefined,
      }))
    : byStatus(all);

  const noBoard = current ? all.filter((t) => !t.done && !list.some((b) => b.id === t.boardId)) : [];

  if (noBoard.length) columns.push({ id: "none", title: "Без доски", tasks: noBoard });

  return (
    <Section
      title="Задачи"
      bare
      right={
        <div className="flex flex-wrap items-center gap-2">
          {list.length > 1 ? (
            <Tabs
              value={String(current?.id ?? "")}
              onChange={(v) => setBoardId(Number(v))}
              items={list.map((b) => ({ id: String(b.id), label: `${b.name} ${openCount(b)}` }))}
            />
          ) : current ? (
            <span className="text-xs text-muted-foreground">Доска: {current.name}</span>
          ) : null}
          <Input className="h-8 w-48" placeholder="Фильтр задач" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      }
    >
      {open.loading && !open.data ? (
        <Loading what="задачи" />
      ) : open.error ? (
        <ErrorBox text={open.error} />
      ) : (
        <Kanban columns={columns} onOpen={onOpen} empty={<Muted>Открытых задач нет.</Muted>} />
      )}
    </Section>
  );
}

function ProjectPage({ id, onOpen }: { id: number; onOpen: Open }) {
  const nav = useBbNavigate();
  const card = useEwk<ProjectCard>(["project", String(id)]);
  const doctor = useEwk<DoctorData>(["doctor", String(id)]);
  const p = card.data;
  const repoNames = useMemo(() => (p?.repos ?? []).map((r) => r.name), [p]);
  const { projects, folder, set } = useFolder(id, repoNames, p?.name ?? "");
  const [tab, setTab] = useState<"board" | "repos" | "doctor">("board");

  if (card.loading && !p) return <Loading what="проект" />;
  if (card.error) return <ErrorBox text={card.error} />;
  if (!p) return null;

  const issues = (doctor.data?.checks ?? []).filter((c) => c.level !== "info").reduce((s, c) => s + c.count, 0);
  const t = p.tasks;
  const ratio = t && t.estimate ? t.logged / t.estimate : null;
  const top = p.worked90d.slice(0, 3);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            className="text-xs text-muted-foreground hover:underline"
            onClick={() => nav.toPluginPanel(PANEL, { subPath: "projects" })}
          >
            ← Проекты
          </button>
          <h1 className="text-lg font-semibold">{p.name}</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>{p.client ?? "клиент не указан"}</span>
            <Ext href={p.url}>Weeek</Ext>
            {p.hubBlock.wiki ? <Ext href={p.hubBlock.wiki}>Wiki</Ext> : null}
            {Object.entries(p.hubBlock.links).map(([k, v]) =>
              /^https?:/.test(v) ? (
                <Ext key={k} href={v}>
                  {k}
                </Ext>
              ) : null,
            )}
            {p.access === "no-ai" ? <Pill>без AI</Pill> : null}
          </div>
        </div>
        <FolderSelect projects={projects} value={folder} onChange={(v) => void set(v)} />
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat
          label="Открытых задач"
          value={t?.open ?? 0}
          sub={`закрыто ${t?.done ?? 0}${t?.lastDone ? `, последняя ${fmtAgo(t.lastDone)}` : ""}`}
        />
        <Stat
          label="Затрачено всего"
          value={fmtMin(t?.logged ?? 0)}
          sub={ratio ? `оценка ${fmtMin(t!.estimate)} · факт/оценка ${ratio.toFixed(2)}` : "оценок нет"}
          tone={ratio && ratio > 1.2 ? "warn" : undefined}
        />
        <Stat
          label="Работали за 90 дней"
          value={p.worked90d.length ? `${p.worked90d.length} чел.` : "никто"}
          sub={top.map((w) => `${w.person.split(" ")[0]} ${fmtMin(w.minutes)}`).join(", ")}
        />
        <Stat
          label="Требуют внимания"
          value={doctor.data ? issues : "…"}
          sub={doctor.data ? "ошибки и важное из doctor" : undefined}
          tone={issues ? "warn" : undefined}
        />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "board", label: "Доска" },
          { id: "repos", label: `Репозитории ${p.repos.length}` },
          { id: "doctor", label: `Doctor${doctor.data ? ` ${issues}` : ""}` },
        ]}
      />

      {tab === "board" ? <ProjectBoard id={id} onOpen={onOpen} /> : null}

      {tab === "repos" ? (
        p.repos.length ? (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {p.repos.map((r) => (
              <div key={r.name} className="space-y-1 rounded-lg border border-border bg-card p-3">
                <div className="flex items-center gap-2">
                  <Icon name="Github" className="size-4" />
                  <Ext href={r.url} className="text-sm font-medium">
                    {r.name}
                  </Ext>
                  {r.archived ? <Pill>архив</Pill> : null}
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
                  {r.component ? <Pill>{r.component}</Pill> : null}
                  <Pill>
                    <Icon name="GitPullRequest" className="size-3" /> PR {r.openPulls}
                  </Pill>
                  <Pill>push {fmtAgo(r.pushedAt)}</Pill>
                  <Pill>связь: {r.via.join(", ")}</Pill>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Muted className="rounded-lg border border-border">
            Репозитории не связаны. Это не ошибка, если у проекта нет кода. Похожие репозитории doctor предложит связать
            одной кнопкой (вкладка Doctor).
          </Muted>
        )
      ) : null}

      {tab === "doctor" ? (
        <DoctorList
          data={doctor.data}
          loading={doctor.loading}
          error={doctor.error}
          reload={() => (doctor.reload(), card.reload())}
          compact
        />
      ) : null}
    </div>
  );
}

// ── doctor ──

function DoctorPage() {
  const nav = useBbNavigate();
  const doctor = useEwk<DoctorData>(["doctor", "--top", "500"]);

  return (
    <Section title={doctor.data ? `Doctor: активных проектов ${doctor.data.projects}` : "Doctor"} bare>
      <DoctorList
        data={doctor.data}
        loading={doctor.loading}
        error={doctor.error}
        reload={doctor.reload}
        onOpenProject={(id) => nav.toPluginPanel(PANEL, { subPath: `projects/${id}` })}
      />
    </Section>
  );
}

// ── поиск ──

function SearchPage({ q, onOpen }: { q: string; onOpen: Open }) {
  const nav = useBbNavigate();
  const res = useEwk<SearchData>(q ? ["search", q, "--limit", "30"] : null);
  const wiki = useEwk<WikiHit[]>(q ? ["wiki", "search", q] : null);

  if (!q) return <Muted>Введите запрос в поле поиска.</Muted>;
  if (res.loading && !res.data) return <Loading what="результаты" />;
  if (res.error) return <ErrorBox text={res.error} />;
  const d = res.data;

  if (!d) return null;
  const nothing = !d.projects.length && !d.tasks.length && !d.repos.length && !wiki.data?.length;

  return (
    <div className="space-y-5">
      {nothing && !wiki.loading ? <Muted>По «{q}» ничего не найдено.</Muted> : null}
      {d.projects.length ? (
        <Section title={`Проекты — ${d.projects.length}`}>
          <ul className="divide-y divide-border text-sm">
            {d.projects.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-state-hover"
                  onClick={() => nav.toPluginPanel(PANEL, { subPath: `projects/${p.id}` })}
                >
                  <span>{p.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.client ?? ""}
                    {p.inactive ? " · неактивен" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {d.tasks.length ? (
        <Section title={`Задачи — ${d.tasks.length}`} bare>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
            {d.tasks.map((t) => (
              <TaskTile key={t.id} task={t} onOpen={onOpen} showProject />
            ))}
          </div>
        </Section>
      ) : null}
      {d.repos.length ? (
        <Section title={`Репозитории — ${d.repos.length}`}>
          <ul className="divide-y divide-border text-sm">
            {d.repos.map((r) => (
              <li key={r.name} className="flex items-center gap-2 px-3 py-2">
                <Icon name="Github" className="size-4" />
                <Ext href={r.url}>{r.name}</Ext>
                {r.archived ? <Pill>архив</Pill> : null}
                {r.projectIds.length ? (
                  <button
                    type="button"
                    className="ml-auto text-xs text-muted-foreground hover:underline"
                    onClick={() => nav.toPluginPanel(PANEL, { subPath: `projects/${r.projectIds[0]}` })}
                  >
                    проект →
                  </button>
                ) : (
                  <span className="ml-auto text-xs text-muted-foreground">не связан</span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section title={`Wiki${wiki.data ? ` — ${wiki.data.length}` : ""}`}>
        {wiki.loading && !wiki.data ? (
          <Loading what="документы" />
        ) : wiki.error ? (
          <Muted>{wiki.error}</Muted>
        ) : !wiki.data?.length ? (
          <Muted>Документов не найдено.</Muted>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {wiki.data.slice(0, 15).map((h) => (
              <li key={h.url} className="space-y-0.5 px-3 py-2">
                <Ext href={h.url}>{h.title}</Ext>
                {h.context ? <p className="line-clamp-2 text-xs text-muted-foreground">{h.context}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

// ── раздел целиком ──

function EwkPage({ subPath }: PluginNavPanelProps) {
  const nav = useBbNavigate();
  const [section, arg] = subPath.split("/").map(decodeURIComponent);
  const [q, setQ] = useState(section === "search" ? (arg ?? "") : "");
  const [task, setTask] = useState<number | null>(
    section === "tasks" && arg && /^\d+$/.test(arg) ? Number(arg) : null,
  );
  const go = (sub: string) => nav.toPluginPanel(PANEL, { subPath: sub });

  const tab =
    section === "projects" ? "projects" : section === "doctor" ? "doctor" : section === "search" ? "search" : "my";

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[100rem] space-y-5 p-4 md:p-6">
        <Gate>
          <div className="flex flex-wrap items-center gap-3">
            <Tabs
              value={tab}
              onChange={(v) => go(v === "my" ? "" : v)}
              items={[
                { id: "my", label: "Мои задачи" },
                { id: "projects", label: "Проекты" },
                { id: "doctor", label: "Doctor" },
              ]}
            />
            <form
              className="relative ml-auto w-full max-w-md"
              onSubmit={(e) => {
                e.preventDefault();
                const s = q.trim();

                if (/^#?\d+$/.test(s)) setTask(Number(s.replace("#", "")));
                else if (s) go(`search/${encodeURIComponent(s)}`);
              }}
            >
              <Icon
                name="Search"
                className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground"
              />
              <Input
                className="h-8 pl-8"
                placeholder="Поиск: задачи, проекты, репозитории, wiki · #номер — открыть задачу"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </form>
          </div>

          {tab === "my" ? <MyBoard onOpen={setTask} /> : null}
          {tab === "projects" && arg && /^\d+$/.test(arg) ? <ProjectPage id={Number(arg)} onOpen={setTask} /> : null}
          {tab === "projects" && !arg ? <ProjectsList /> : null}
          {tab === "doctor" ? <DoctorPage /> : null}
          {tab === "search" ? <SearchPage q={arg ?? ""} onOpen={setTask} /> : null}

          <TaskDialog id={task} onOpen={setTask} />
        </Gate>
      </div>
    </div>
  );
}

// ── главная bb: мои задачи ──

function HomeTasks() {
  const nav = useBbNavigate();
  const auth = useAuth();
  const tasks = useEwk<Task[]>(auth.data?.connected ? ["my", "tasks", "--limit", "8"] : null);

  if (auth.isLoading) return null;

  if (!auth.data?.connected) {
    return (
      <Muted className="rounded-lg border border-border">
        EWK Hub не подключён.{" "}
        <button type="button" className="underline" onClick={() => nav.toPluginPanel(PANEL)}>
          Подключить
        </button>
      </Muted>
    );
  }

  if (tasks.loading && !tasks.data) return <Loading what="задачи" />;
  if (tasks.error) return <ErrorBox text={tasks.error} />;
  if (!tasks.data?.length) return <Muted>На вас нет открытых задач.</Muted>;

  return (
    <ul className="divide-y divide-border rounded-lg border border-border text-sm">
      {tasks.data.map((t) => (
        <li key={t.id}>
          <button
            type="button"
            className="flex w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-state-hover"
            onClick={() => nav.toPluginPanel(PANEL, { subPath: `tasks/${t.id}` })}
          >
            <span className="font-mono text-xs text-muted-foreground">#{t.id}</span>
            <span className="min-w-0 flex-1 truncate">{t.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {t.projectName ?? ""} · {STATUS_TITLE[t.status] ?? t.status}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ── тред: его задача Weeek ──

function ThreadTask({ threadId }: ExperimentalThreadInfoProps) {
  const nav = useBbNavigate();
  const link = useRpcQuery({ contract: rpcContract, method: "thread.task", input: { threadId } });
  const id = link.data?.taskId ?? null;
  const card = useEwk<TaskCard[]>(id ? ["weeek", "task", String(id)] : null);
  const t = card.data?.[0];

  if (!id) return null;

  return (
    <InfoSection label="Задача Weeek">
      <div className="space-y-1 text-sm">
        <DetailRow label="Задача" icon="ListTodo">
          <button
            type="button"
            className={cn("text-left hover:underline", !t && "text-muted-foreground")}
            onClick={() => nav.toPluginPanel(PANEL, { subPath: `tasks/${id}` })}
          >
            #{id} {t?.title ?? ""}
          </button>
        </DetailRow>
        {t ? (
          <>
            <DetailRow label="Где">{[t.projectName, t.column].filter(Boolean).join(" › ")}</DetailRow>
            <DetailRow label="Время">
              {fmtMin(t.loggedMin)} из {fmtMin(t.estimateMin)}
            </DetailRow>
            <DetailRow label="Weeek">
              <Ext href={t.url}>открыть</Ext>
            </DetailRow>
          </>
        ) : null}
      </div>
    </InfoSection>
  );
}

// ── настройки ──

function AuthSettings() {
  const auth = useAuth();
  const rpc = useRpc<typeof rpcContract>();

  if (auth.isLoading) return <Loading what="статус" />;
  if (!auth.data?.connected) return <ConnectCard />;

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-4 text-sm">
      <span>
        Подключено к {auth.data.hubUrl}: {auth.data.name ?? "?"}
        {auth.data.email ? ` <${auth.data.email}>` : ""}
      </span>
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          await rpc.call("auth.logout", null);
          void auth.refetch();
        }}
      >
        Выйти
      </Button>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({ id: "ewk", title: "EWK", icon: "GridView", path: PANEL, component: EwkPage });
  app.slots.homepageSection({ id: "ewk-my-tasks", title: "Мои задачи в Weeek", component: HomeTasks });
  app.slots.settingsSection({
    id: "ewk-hub-auth",
    title: "EWK Hub",
    description: "Вход через EWK ID",
    component: AuthSettings,
  });
  app.slots.experimental_threadInfoSection({
    id: "ewk-task",
    group: SECTION_GROUPS.related,
    order: 0,
    component: ThreadTask,
  });
});
