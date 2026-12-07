// EWK Hub для bb — раздел «EWK»: мои задачи (канбан), проекты и их доски, doctor, поиск,
// окно задачи с запуском агента и комментариями. На главной bb — мои задачи, в треде — его задача Weeek.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { MorningPage } from "./ui/morning";
import {
  definePluginApp,
  experimental_DetailRow as DetailRow,
  experimental_InfoSection as InfoSection,
  experimental_THREAD_INFO_SECTION_GROUPS as SECTION_GROUPS,
  experimental_THREAD_INFO_ROW_GROUPS as ROW_GROUPS,
  experimental_THREAD_ACTION_GROUPS as ACTION_GROUPS,
  experimental_useRpcQuery as useRpcQuery,
  useBbNavigate,
  useRpc,
  type ExperimentalThreadInfoProps,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { rpcContract, type ProjectRow } from "./contract";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import {
  Avatar,
  ErrorBox,
  Ext,
  Loading,
  Muted,
  Picker,
  Pill,
  SearchField,
  Section,
  Tabs,
} from "./ui/common";
import {
  errText,
  fmtAgo,
  fmtMin,
  itemsOf,
  normBoard,
  normDoctor,
  normProjectCard,
  normTask,
  PANEL,
  STATUS_ORDER,
  STATUS_TITLE,
  useAuth,
  useEwk,
  type Board,
  type DoctorData,
  type ProjectCard,
  type Task,
  type TaskCard,
} from "./ui/data";
import { DoctorList } from "./ui/doctor";
import { FolderSelect, useFolder } from "./ui/folders";
import { Kanban, type KanbanColumn } from "./ui/kanban";
import { SearchPalette } from "./ui/palette";
import { TimerChip, WeeekKeyDialog, WeeekKeyForm } from "./ui/actions";
import { FollowProject, ResourceList, ServersPage } from "./ui/servers";
import { EventToasts } from "./ui/notify";
import { TaskDialog } from "./ui/task";
import {
  ThreadRowTask,
  ThreadTaskBanner,
  ThreadTaskCardRow,
  useRowLinks,
  useThreadActionData,
  useThreadTaskInfo,
  type ThreadActionData,
} from "./ui/threads";
import { DeployBanner, DeployCardRow, ThreadDeploySection } from "./ui/deploy";

type Open = (id: number | null) => void;

/** task list --json → задачи ({items, total}, пустые поля Hub не выводит). */
const tasksOf = itemsOf(normTask);

// ── подключение ──

function ConnectCard() {
  const rpc = useRpc<typeof rpcContract>();
  const nav = useBbNavigate();
  const [busy, setBusy] = useState(false);

  return (
    <div className="mx-auto max-w-lg space-y-3 rounded-lg border border-border bg-card p-5">
      <h2 className="text-base font-semibold">Подключите EWK Hub</h2>
      <p className="text-sm text-muted-foreground">
        Вход через EWK ID, как в Claude и CLI. Плагин видит то же, что и вы.
        Агентам — только чтение; писать (комментарии, связи) можно только вашими
        кнопками.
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

  return cols.filter(
    (c) =>
      c.tasks.length ||
      ["к работе", "в работе", "на проверке", "готово"].includes(c.id),
  );
}

function MyBoard({ onOpen }: { onOpen: Open }) {
  const open = useEwk<Task[]>(["task", "list", "--assignee", "me", "--limit", "all"], tasksOf);
  const done = useEwk<Task[]>(
    ["task", "list", "--assignee", "me", "--state", "done", "--since", "7d", "--limit", "50"],
    tasksOf,
  );
  const [project, setProject] = useState("");
  const [q, setQ] = useState("");
  const all = useMemo(
    () => [...(open.data ?? []), ...(done.data ?? [])],
    [open.data, done.data],
  );
  const projects = useMemo(
    () => [...new Set(all.map((t) => t.projectName ?? "без проекта"))].sort(),
    [all],
  );
  const s = q.trim().toLowerCase();
  const shown = all.filter(
    (t) =>
      (!project || (t.projectName ?? "без проекта") === project) &&
      (!s ||
        t.title.toLowerCase().includes(s) ||
        String(t.id).includes(s.replace("#", ""))),
  );
  const cols = byStatus(shown);
  const doneCol = cols.find((c) => c.id === "готово");

  if (doneCol) doneCol.note = `${doneCol.tasks.length} за 7 дней`;

  return (
    <Section
      title={`Мои задачи${open.data ? ` · ${open.data.length} открыто` : ""}`}
      bare
      right={
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            className="w-60"
            value={q}
            onChange={setQ}
            placeholder="Название или номер"
          />
          <Picker
            label="Проект"
            value={project || null}
            onChange={(v) => setProject(v ?? "")}
            placeholder={`Все проекты · ${projects.length}`}
            options={projects.map((p) => ({ value: p, label: p }))}
          />
          <Button
            size="sm"
            variant="ghost"
            aria-label="Обновить"
            onClick={() => (open.reload(), done.reload())}
          >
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
        <Kanban
          columns={cols}
          onOpen={onOpen}
          showProject
          empty={<Muted>На вас нет открытых задач.</Muted>}
        />
      )}
    </Section>
  );
}

// ── проекты ──

type ProjectFilter = "active" | "issues" | "all";

function ProjectsList() {
  const nav = useBbNavigate();
  const [filter, setFilter] = useState<ProjectFilter>("active");
  const [q, setQ] = useState("");
  const overview = useRpcQuery({
    contract: rpcContract,
    method: "projects.overview",
    input: { all: filter === "all" },
  });
  const list = overview.data?.projects ?? [];
  const issues = list.filter((p: ProjectRow) => p.issues > 0).length;

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();

    return list.filter(
      (p: ProjectRow) =>
        (filter !== "issues" || p.issues > 0) &&
        (!s ||
          p.name.toLowerCase().includes(s) ||
          (p.client ?? "").toLowerCase().includes(s) ||
          p.repos.some((r) => r.includes(s))),
    );
  }, [list, q, filter]);

  return (
    <Section
      title={`Проекты${overview.data ? ` · ${rows.length}` : ""}`}
      bare
      right={
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            className="w-72"
            value={q}
            onChange={setQ}
            placeholder="Проект, клиент или репозиторий"
          />
          <Tabs
            value={filter}
            onChange={setFilter}
            items={[
              { id: "active", label: "Активные" },
              {
                id: "issues",
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Icon
                      name="AlertTriangle"
                      className="size-3.5 text-amber-500"
                    />
                    Требуют внимания
                    {overview.data && filter !== "all" ? ` ${issues}` : ""}
                  </span>
                ),
              },
              { id: "all", label: "Все" },
            ]}
          />
        </div>
      }
    >
      {overview.isLoading ? (
        <Loading what="проекты" />
      ) : overview.error ? (
        <ErrorBox text={overview.error.message} />
      ) : !rows.length ? (
        <Muted className="rounded-lg border border-dashed border-border">
          {q ? `По «${q}» проектов нет.` : "Проектов нет."}
        </Muted>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-normal">Проект</th>
                <th className="px-3 py-2 font-normal">Клиент</th>
                <th className="px-3 py-2 text-right font-normal">Открыто</th>
                <th className="px-3 py-2 font-normal">Репозитории</th>
                <th className="px-3 py-2 text-right font-normal">Проблемы</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[...rows]
                .sort(
                  (a, b) =>
                    b.openTasks - a.openTasks ||
                    a.name.localeCompare(b.name, "ru"),
                )
                .map((p) => {
                  const open = () =>
                    nav.toPluginPanel(PANEL, { subPath: `projects/${p.id}` });

                  return (
                    <tr
                      key={p.id}
                      onClick={open}
                      className={cn(
                        "cursor-pointer transition-colors hover:bg-state-hover",
                        !p.openTasks && "text-muted-foreground",
                      )}
                    >
                      <td className="max-w-80 px-3 py-2">
                        <button
                          type="button"
                          onClick={(e) => (e.stopPropagation(), open())}
                          className="truncate text-left font-medium text-foreground hover:underline"
                        >
                          {p.name}
                        </button>
                        {p.inactive || p.access === "no-ai" ? (
                          <span className="ml-2 text-xs text-muted-foreground">
                            {[
                              p.inactive ? "неактивен" : null,
                              p.access === "no-ai" ? "без AI" : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        ) : null}
                      </td>
                      <td className="max-w-56 truncate px-3 py-2 text-muted-foreground">
                        {p.client ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {p.openTasks || "—"}
                      </td>
                      <td
                        className="max-w-64 truncate px-3 py-2 text-muted-foreground"
                        translate="no"
                      >
                        {p.repos.length
                          ? `${p.repos[0]}${p.repos.length > 1 ? ` +${p.repos.length - 1}` : ""}`
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {p.issues ? (
                          <span className="text-amber-600 dark:text-amber-400">
                            {p.issues}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}
      {overview.data?.notes.length ? (
        <p className="text-xs text-muted-foreground">
          {overview.data.notes.join(" ")}
        </p>
      ) : null}
    </Section>
  );
}

// ── страница проекта ──

const openCount = (b: Board) => b.columns.reduce((s, c) => s + c.open, 0);

function ProjectBoard({
  id,
  onOpen,
  boardId,
  setBoardId,
}: {
  id: number;
  onOpen: Open;
  boardId: number | null;
  setBoardId: (b: number) => void;
}) {
  const boards = useEwk<Board[]>(["board", "list", "--project", String(id), "--limit", "all"], itemsOf(normBoard));
  const open = useEwk<Task[]>(["task", "list", "--project", String(id), "--limit", "all"], tasksOf);
  const done = useEwk<Task[]>(
    ["task", "list", "--project", String(id), "--state", "done", "--since", "14d", "--limit", "200"],
    tasksOf,
  );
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
  const current =
    list.find((b) => b.id === boardId) ??
    [...list].sort((a, b) => openCount(b) - openCount(a))[0];

  const columns: KanbanColumn[] = current
    ? current.columns.map((c) => ({
        id: String(c.id),
        title: c.name,
        tasks: all.filter((t) => t.columnId === c.id),
        note: c.status === "готово" ? "за 14 дней" : undefined,
      }))
    : byStatus(all);

  const noBoard = current
    ? all.filter((t) => !t.done && !list.some((b) => b.id === t.boardId))
    : [];

  if (noBoard.length)
    columns.push({ id: "none", title: "Без доски", tasks: noBoard });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {list.length > 1 ? (
          <div className="min-w-0 flex-1 overflow-x-auto">
            <Tabs
              label="Доска"
              value={String(current?.id ?? "")}
              onChange={(v) => setBoardId(Number(v))}
              items={list.map((b) => ({
                id: String(b.id),
                label: (
                  <>
                    {b.name}{" "}
                    <span className="ml-1 text-xs tabular-nums text-muted-foreground">
                      {openCount(b)}
                    </span>
                  </>
                ),
              }))}
            />
          </div>
        ) : (
          <span className="flex-1 text-sm text-muted-foreground">
            {current ? `Доска ${current.name}` : ""}
          </span>
        )}
        <SearchField
          className="w-64"
          value={q}
          onChange={setQ}
          placeholder="Задача, номер или человек"
        />
      </div>
      {open.loading && !open.data ? (
        <Loading what="задачи" />
      ) : open.error ? (
        <ErrorBox text={open.error} />
      ) : (
        <Kanban
          columns={columns}
          onOpen={onOpen}
          empty={<Muted>Открытых задач нет.</Muted>}
        />
      )}
    </div>
  );
}

function Fact({
  label,
  value,
  sub,
  warn,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  warn?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={cn("font-medium tabular-nums", warn && "text-destructive")}
      >
        {value}
      </span>
      {sub ? (
        <span className="text-xs text-muted-foreground">{sub}</span>
      ) : null}
    </div>
  );
}

function ProjectPage({
  id,
  onOpen,
  view,
  board,
}: {
  id: number;
  onOpen: Open;
  view?: string;
  board?: string;
}) {
  const navTo = useBbNavigate();
  // Вкладка и доска — в адресе: projects/<id>/<вкладка>/<доска>.
  const tab =
    view === "repos" || view === "doctor" || view === "coolify"
      ? view
      : "board";
  const setTab = (v: "board" | "repos" | "doctor" | "coolify") =>
    navTo.toPluginPanel(PANEL, {
      subPath: `projects/${id}${v === "board" ? "" : `/${v}`}`,
    });
  const boardId = board && /^\d+$/.test(board) ? Number(board) : null;
  const setBoardId = (b: number) =>
    navTo.toPluginPanel(PANEL, { subPath: `projects/${id}/board/${b}` });
  const nav = useBbNavigate();
  const card = useEwk<ProjectCard>(["project", "show", String(id)], normProjectCard);
  const doctor = useEwk<DoctorData>(["doctor", "--project", String(id), "--limit", "all"], normDoctor);
  const p = card.data;
  const repoNames = useMemo(() => (p?.repos ?? []).map((r) => r.name), [p]);
  const { projects, folder, set } = useFolder(id, repoNames, p?.name ?? "");

  if (card.loading && !p) return <Loading what="проект" />;
  if (card.error) return <ErrorBox text={card.error} />;
  if (!p) return null;

  const issues = (doctor.data?.checks ?? [])
    .filter((c) => c.level !== "info")
    .reduce((s, c) => s + c.count, 0);
  const t = p.tasks;
  const ratio = t && t.estimate ? t.logged / t.estimate : null;
  const top = p.worked90d.slice(0, 6);

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => nav.toPluginPanel(PANEL, { subPath: "projects" })}
        >
          <Icon name="ChevronLeft" className="size-3.5" /> Проекты
        </button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl font-semibold">{p.name}</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>{p.client ?? "клиент не указан"}</span>
              <Ext
                href={p.url}
                className="inline-flex items-center gap-1 text-muted-foreground"
              >
                <Icon name="ExternalLink" className="size-3.5" /> Weeek
              </Ext>
              {p.hubBlock.wiki ? (
                <Ext
                  href={p.hubBlock.wiki}
                  className="inline-flex items-center gap-1 text-muted-foreground"
                >
                  <Icon name="FileText" className="size-3.5" /> Wiki
                </Ext>
              ) : null}
              {Object.entries(p.hubBlock.links).map(([k, v]) =>
                /^https?:/.test(v) ? (
                  <Ext key={k} href={v} className="text-muted-foreground">
                    {k}
                  </Ext>
                ) : null,
              )}
              {p.access === "no-ai" ? <Pill>без AI</Pill> : null}
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Icon name="Folder" className="size-4" />
            Папка агента
            <FolderSelect
              projects={projects}
              value={folder}
              onChange={(v) => void set(v)}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm">
          <Fact
            label="Открыто"
            value={t?.open ?? 0}
            sub={`закрыто ${t?.done ?? 0}`}
          />
          <Fact
            label="Потрачено"
            value={fmtMin(t?.logged ?? 0)}
            sub={ratio ? `из оценки ${fmtMin(t!.estimate)}` : "оценок нет"}
            warn={Boolean(ratio && ratio > 1.1)}
          />
          <Fact
            label="Последнее закрытие"
            value={t?.lastDone ? fmtAgo(t.lastDone) : "—"}
          />
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              Команда за 90 дней
            </span>
            {p.worked90d.length ? (
              <HoverCard openDelay={200}>
                <HoverCardTrigger asChild>
                  <button
                    type="button"
                    className="flex -space-x-1.5 rounded-full"
                    aria-label={`Команда: ${top.map((w) => w.person).join(", ")}`}
                  >
                    {p.worked90d.slice(0, 6).map((w) => (
                      <Avatar key={w.person} name={w.person} />
                    ))}
                  </button>
                </HoverCardTrigger>
                <HoverCardContent
                  align="start"
                  className="w-64 space-y-1.5 p-3"
                >
                  {p.worked90d.slice(0, 15).map((w) => (
                    <div
                      key={w.person}
                      className="flex items-center gap-2 text-sm"
                    >
                      <Avatar name={w.person} size="xs" />
                      <span className="min-w-0 flex-1 truncate">
                        {w.person}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {fmtMin(w.minutes)}
                      </span>
                    </div>
                  ))}
                </HoverCardContent>
              </HoverCard>
            ) : (
              <span>никто</span>
            )}
          </div>
          {doctor.data && issues ? (
            <button
              type="button"
              className="ml-auto inline-flex items-center gap-1.5 text-amber-600 hover:underline dark:text-amber-400"
              onClick={() => setTab("doctor")}
            >
              <Icon name="AlertTriangle" className="size-4" /> {issues} требуют
              внимания
            </button>
          ) : null}
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "board", label: "Доска" },
          { id: "repos", label: `Репозитории ${p.repos.length}` },
          { id: "doctor", label: `Проверки${doctor.data ? ` ${issues}` : ""}` },
          ...(p.coolify?.length
            ? [{ id: "coolify" as const, label: `Coolify ${p.coolify.length}` }]
            : []),
        ]}
      />

      {tab === "coolify" ? (
        p.coolify?.length ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Приложения из репозиториев проекта. Провалы деплоев видят все;
                успешные — автор коммита и подписчики.
              </span>
              <FollowProject projectId={id} />
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-1">
              <ResourceList
                items={p.coolify.map((r) => ({
                  ...r,
                  project: null,
                  detail: null,
                  repo: null,
                  // Ключ Hub: unhealthy — работает, но проверка не проходит.
                  up: r.status === "running" || r.status === "unhealthy",
                  server: r.server ? { uuid: "", name: r.server } : null,
                }))}
              />
            </div>
          </div>
        ) : (
          <Muted className="rounded-lg border border-border">
            В Coolify нет приложений из репозиториев этого проекта.
          </Muted>
        )
      ) : null}

      {tab === "board" ? (
        <ProjectBoard
          id={id}
          onOpen={onOpen}
          boardId={boardId}
          setBoardId={setBoardId}
        />
      ) : null}

      {tab === "repos" ? (
        p.repos.length ? (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {p.repos.map((r) => (
              <div
                key={r.name}
                className="space-y-1 rounded-lg border border-border bg-card p-3"
              >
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
                    <Icon name="GitPullRequest" className="size-3" /> PR{" "}
                    {r.openPulls}
                  </Pill>
                  <Pill>push {fmtAgo(r.pushedAt)}</Pill>
                  <Pill>связь: {r.via.join(", ")}</Pill>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Muted className="rounded-lg border border-border">
            Репозитории не связаны. Это не ошибка, если у проекта нет кода.
            Похожие репозитории doctor предложит связать одной кнопкой (вкладка
            «Проверки»).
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
  const doctor = useEwk<DoctorData>(["doctor", "--limit", "all"], normDoctor);

  return (
    <Section
      title={
        doctor.data
          ? `Проверки · ${doctor.data.projects} активных проектов`
          : "Проверки"
      }
      bare
    >
      <DoctorList
        data={doctor.data}
        loading={doctor.loading}
        error={doctor.error}
        reload={doctor.reload}
        onOpenProject={(id) =>
          nav.toPluginPanel(PANEL, { subPath: `projects/${id}` })
        }
      />
    </Section>
  );
}

// ── раздел целиком ──

function EwkPage({ subPath }: PluginNavPanelProps) {
  const nav = useBbNavigate();
  // Адрес: <страница>[/task/<id>] — открытая задача живёт в адресе: ссылкой можно поделиться, «назад» её закрывает.
  const parts = subPath.split("/").filter(Boolean).map(decodeURIComponent);
  const ti = parts.indexOf("task");
  const task =
    ti >= 0 && /^\d+$/.test(parts[ti + 1] ?? "") ? Number(parts[ti + 1]) : null;
  const base = ti >= 0 ? parts.slice(0, ti) : parts;
  const [section, arg] = base;
  const [search, setSearch] = useState(false);
  const go = (sub: string) => nav.toPluginPanel(PANEL, { subPath: sub });
  const setTask = (id: number | null) =>
    go([...base, ...(id === null ? [] : ["task", String(id)])].join("/"));
  const tab =
    section === "projects" || section === "doctor" || section === "servers" || section === "morning"
      ? section
      : "my";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch(true);
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto [&_a:focus-visible]:outline-none [&_a:focus-visible]:ring-1 [&_a:focus-visible]:ring-ring [&_button:focus-visible]:outline-none [&_button:focus-visible]:ring-1 [&_button:focus-visible]:ring-ring">
      <div className="mx-auto w-full max-w-[100rem] space-y-5 p-4 md:p-6">
        <Gate>
          <div className="flex flex-wrap items-center gap-3">
            <Tabs
              value={tab}
              onChange={(v) => go(v === "my" ? "" : v)}
              items={[
                { id: "my", label: "Мои задачи" },
                { id: "morning", label: "Утро" },
                { id: "projects", label: "Проекты" },
                { id: "doctor", label: "Проверки" },
                { id: "servers", label: "Серверы" },
              ]}
            />
            <button
              type="button"
              onClick={() => setSearch(true)}
              className="ml-auto flex h-8 w-full max-w-sm items-center gap-2 rounded-md border border-input px-2.5 text-sm text-muted-foreground transition-colors hover:bg-state-hover"
            >
              <Icon name="Search" className="size-4" />
              <span className="flex-1 truncate text-left">
                Поиск задач, проектов, wiki…
              </span>
              <kbd className="rounded border border-border px-1.5 font-mono text-[10px]">
                Ctrl K
              </kbd>
            </button>
            <TimerChip onOpen={setTask} />
          </div>

          {tab === "my" ? <MyBoard onOpen={setTask} /> : null}
          {tab === "projects" && arg && /^\d+$/.test(arg) ? (
            <ProjectPage
              id={Number(arg)}
              onOpen={setTask}
              view={base[2]}
              board={base[3]}
            />
          ) : null}
          {tab === "projects" && !arg ? <ProjectsList /> : null}
          {tab === "morning" ? <MorningPage onOpen={setTask} /> : null}
          {tab === "doctor" ? <DoctorPage /> : null}
          {tab === "servers" ? <ServersPage /> : null}

          <TaskDialog id={task} onOpen={setTask} />
          <WeeekKeyDialog />
          <SearchPalette
            open={search}
            onClose={() => setSearch(false)}
            onOpenTask={setTask}
          />
        </Gate>
      </div>
    </div>
  );
}

// ── главная bb: мои задачи ──

function HomeTasks() {
  const nav = useBbNavigate();
  const auth = useAuth();
  const tasks = useEwk<Task[]>(
    auth.data?.connected ? ["task", "list", "--assignee", "me", "--limit", "8"] : null,
    tasksOf,
  );

  if (auth.isLoading) return null;

  if (!auth.data?.connected) {
    return (
      <Muted className="rounded-lg border border-border">
        EWK Hub не подключён.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => nav.toPluginPanel(PANEL)}
        >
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
            onClick={() =>
              nav.toPluginPanel(PANEL, { subPath: `task/${t.id}` })
            }
          >
            <span className="font-mono text-xs text-muted-foreground">
              #{t.id}
            </span>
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
  const { id, t, openTask, overlays } = useThreadTaskInfo(threadId);

  if (!id) return null;

  return (
    <InfoSection label="Задача Weeek">
      <div className="space-y-1 text-sm">
        <DetailRow label="Задача" icon="ListTodo">
          <button
            type="button"
            className={cn(
              "text-left hover:underline",
              !t && "text-muted-foreground",
            )}
            onClick={openTask}
          >
            #{id} {t?.title ?? ""}
          </button>
        </DetailRow>
        {t ? (
          <>
            <DetailRow label="Где">
              {[t.projectName, t.column].filter(Boolean).join(" › ")}
            </DetailRow>
            <DetailRow label="Время">
              {fmtMin(t.loggedMin)} из {fmtMin(t.estimateMin)}
            </DetailRow>
            <DetailRow label="Weeek">
              <Ext href={t.url}>открыть</Ext>
            </DetailRow>
          </>
        ) : null}
      </div>
      {overlays}
    </InfoSection>
  );
}

// ── настройки ──

function AuthSettings() {
  const auth = useAuth();
  const rpc = useRpc<typeof rpcContract>();
  const [confirm, setConfirm] = useState(false);

  if (auth.isLoading) return <Loading what="статус" />;
  if (!auth.data?.connected) return <ConnectCard />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-4 text-sm">
        <span>
          Подключено к {auth.data.hubUrl}: {auth.data.name ?? "?"}
          {auth.data.email ? ` <${auth.data.email}>` : ""}
        </span>
        {confirm ? (
          <span className="flex shrink-0 items-center gap-2">
            <span className="text-muted-foreground">
              Отключить EWK на этом компьютере?
            </span>
            <Button
              size="sm"
              variant="destructive"
              onClick={async () => {
                await rpc.call("auth.logout", null);
                setConfirm(false);
                void auth.refetch();
              }}
            >
              Выйти
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
              Отмена
            </Button>
          </span>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setConfirm(true)}>
            Выйти
          </Button>
        )}
      </div>
      <div className="space-y-2 rounded-lg border border-border p-4">
        <h3 className="text-sm font-medium">Личный ключ Weeek</h3>
        <WeeekKeyForm />
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "ewk",
    title: "EWK",
    icon: "GridView",
    path: PANEL,
    component: EwkPage,
  });
  app.slots.experimental_appOverlay({
    id: "ewk-events",
    component: EventToasts,
  });
  app.slots.homepageSection({
    id: "ewk-my-tasks",
    title: "Мои задачи в Weeek",
    component: HomeTasks,
  });
  app.slots.settingsSection({
    id: "ewk-hub-auth",
    title: "EWK Hub",
    description: "Вход через EWK ID и личный ключ Weeek",
    component: AuthSettings,
  });
  app.slots.experimental_threadInfoSection({
    id: "ewk-task",
    group: SECTION_GROUPS.related,
    order: 0,
    component: ThreadTask,
  });
  app.slots.experimental_threadInfoSection({
    id: "ewk-deploy",
    group: SECTION_GROUPS.related,
    order: 1,
    component: ThreadDeploySection,
  });
  // Задача треда: строка в карточке справа сверху, а где карточки нет — плашка над полем ввода.
  app.slots.experimental_threadContextItem({
    id: "ewk-thread-task",
    title: "Задача Weeek",
    group: ROW_GROUPS.thread,
    order: 50,
    card: { row: ThreadTaskCardRow },
    banner: { summary: ThreadTaskBanner },
  });
  // Деплой задачи треда: строка в карточке (или плашка), по клику — вкладка Info с разделом «Деплой».
  app.slots.experimental_threadContextItem({
    id: "ewk-thread-deploy",
    title: "Деплой задачи",
    group: ROW_GROUPS.thread,
    order: 51,
    card: { row: DeployCardRow },
    banner: { summary: DeployBanner },
  });

  // #задачи в строке треда в списке (видно, если в bb включено Organize → Rows → Metadata).
  app.slots.experimental_threadRowMetadata<Record<string, number>>({
    id: "ewk-thread-task",
    useData: useRowLinks,
    component: ThreadRowTask,
  });
  // Меню треда: привязать к задаче (мои в работе, на проверке, блокер) или отвязать.
  app.slots.experimental_threadAction<ThreadActionData>({
    id: "ewk-link-task",
    title: "Задача Weeek",
    icon: "ListTodo",
    group: ACTION_GROUPS.organize,
    useData: useThreadActionData,
    item({ thread, data }) {
      const linked = data?.links[thread.id] ?? null;
      const tasks = data?.tasks ?? [];

      if (!linked && !tasks.length) return null;

      return {
        label: linked ? `Задача #${linked}` : "Привязать к задаче Weeek",
        detail: linked ? "сменить или отвязать" : undefined,
        icon: "ListTodo",
        choices: {
          heading: "Задача Weeek",
          hint: "Другую задачу — в окне задачи: раздел «Треды» → «Привязать тред».",
          items: [
            ...tasks.map((t) => ({
              id: String(t.id),
              label: `#${t.id} ${t.title}`.slice(0, 70),
              selected: t.id === linked,
            })),
            ...(linked ? [{ id: "unlink", label: "Отвязать от задачи", icon: "CircleX" }] : []),
          ],
        },
        run({ value }) {
          if (!value || !data) return;
          void data.link(thread.id, value === "unlink" ? null : Number(value));
        },
      };
    },
  });
});
