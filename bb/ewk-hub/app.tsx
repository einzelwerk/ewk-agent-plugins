// EWK Hub для bb — страница «EWK»: проекты, страница проекта (задачи, репозитории, doctor),
// запуск агента по задаче, подключение к Hub в настройках и «Мои задачи» на главной.
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  definePluginApp,
  experimental_useRpcQuery as useRpcQuery,
  useBbNavigate,
  useRealtime,
  useRpc,
  useSdk,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { rpcContract, type ProjectRow, type RunResult, type ThreadKind } from "./contract";

const PANEL = "ewk";

// ── данные ──

interface Task {
  id: number;
  title: string;
  url: string;
  column: string | null;
  status: string;
  assignees: string[];
  estimateMin: number | null;
  loggedMin: number;
  projectName?: string;
}

interface ProjectCard {
  id: number;
  name: string;
  url: string;
  client: string | null;
  worked90d: Array<{ person: string; minutes: number }>;
  tasks: { open: number; done: number; estimate: number; logged: number } | null;
  hubBlock: { found: boolean; wiki?: string; links: Record<string, string> };
  repos: Array<{ name: string; url: string; archived: boolean; openPulls: number; pushedAt: string | null }>;
}

interface DoctorCheck {
  service: "weeek" | "wiki" | "github";
  code: string;
  title: string;
  count: number;
  items: Array<{ text: string; fix?: string; projectId?: number }>;
}

interface DoctorData {
  scope: string;
  projects: number;
  checks: DoctorCheck[];
  notes: string[];
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** --json команды ewk: данные, загрузка, ошибка. */
function useEwk<T>(argv: string[] | null) {
  const rpc = useRpc<typeof rpcContract>();
  const key = argv ? JSON.stringify(argv) : "";
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!argv) return;
    let live = true;

    setState((s) => ({ ...s, loading: true }));
    rpc.call("ewk.run", { argv: [...argv, "--json"] }).then(
      (r: RunResult) => {
        if (!live) return;
        if (r.exitCode !== 0) setState({ loading: false, error: (r.stderr || r.stdout).trim() || "ошибка" });
        else setState({ loading: false, data: r.data as T });
      },
      (e: unknown) => live && setState({ loading: false, error: errText(e) }),
    );

    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);

  return { ...state, reload: () => setTick((t) => t + 1) };
}

const fmtMin = (m: number | null | undefined) => {
  if (!m) return m === 0 ? "0" : "—";
  const h = Math.floor(m / 60);
  const r = m % 60;

  return h ? (r ? `${h}ч ${r}м` : `${h}ч`) : `${r}м`;
};

// ── общие куски интерфейса ──

function Page({ children }: { children: ReactNode }) {
  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">{children}</div>
    </div>
  );
}

function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {right}
      </div>
      <div className="rounded-lg border border-border bg-card">{children}</div>
    </section>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="p-4 text-sm text-muted-foreground">{children}</p>;
}

function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warn" | "ok" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs",
        tone === "warn" && "border-destructive/40 text-destructive",
        tone === "ok" && "border-border text-foreground",
        tone === "muted" && "border-border text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function Ext({ href, children }: { href: string; children: ReactNode }) {
  const nav = useBbNavigate();

  return (
    <a
      href={href}
      className="text-foreground underline-offset-4 hover:underline"
      onClick={(e) => {
        if (nav.openUrl(href)) e.preventDefault();
      }}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  );
}

function Loading({ what }: { what: string }) {
  return <Muted>Загружаю {what}…</Muted>;
}

function ErrorBox({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap p-4 text-sm text-destructive">{text}</p>;
}

// ── подключение ──

function useAuth() {
  const q = useRpcQuery({ contract: rpcContract, method: "auth.status", input: null });

  useRealtime("ewk-hub-auth", () => void q.refetch());

  return q;
}

function ConnectCard() {
  const rpc = useRpc<typeof rpcContract>();
  const nav = useBbNavigate();
  const [busy, setBusy] = useState(false);

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-5">
      <h2 className="text-base font-semibold">Подключите EWK Hub</h2>
      <p className="text-sm text-muted-foreground">
        Вход через EWK ID, как в Claude и CLI. Права — ваши: плагин видит то же, что и вы, и ничего не меняет.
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

// ── список проектов ──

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
        (!s || p.name.toLowerCase().includes(s) || (p.client ?? "").toLowerCase().includes(s) || p.repos.some((r) => r.includes(s))),
    );
  }, [overview.data, q, onlyIssues]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 w-64" placeholder="Проект, клиент или репозиторий" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button size="sm" variant={all ? "secondary" : "outline"} onClick={() => setAll(!all)}>
          {all ? "Все проекты" : "Активные"}
        </Button>
        <Button size="sm" variant={onlyIssues ? "secondary" : "outline"} onClick={() => setOnlyIssues(!onlyIssues)}>
          С отклонениями
        </Button>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => nav.toPluginPanel(PANEL, { subPath: "doctor" })}>
          <Icon name="SecurityCheck" /> Doctor
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void overview.refetch()} disabled={overview.isFetching}>
          <Icon name="ArrowReloadHorizontal" />
        </Button>
      </div>

      <Section title={`Проекты${overview.data ? ` — ${rows.length}` : ""}`}>
        {overview.isLoading ? (
          <Loading what="проекты" />
        ) : overview.error ? (
          <ErrorBox text={overview.error.message} />
        ) : !rows.length ? (
          <Muted>Ничего не найдено.</Muted>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="px-3 py-2 font-medium">Проект</th>
                  <th className="px-3 py-2 font-medium">Клиент</th>
                  <th className="px-3 py-2 text-right font-medium">Открыто</th>
                  <th className="px-3 py-2 font-medium">Репозитории</th>
                  <th className="px-3 py-2 text-right font-medium">Отклонения</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr
                    key={p.id}
                    className="cursor-pointer border-b border-border last:border-0 hover:bg-state-hover"
                    onClick={() => nav.toPluginPanel(PANEL, { subPath: `projects/${p.id}` })}
                  >
                    <td className="px-3 py-2">
                      {p.name}
                      {p.inactive ? <span className="ml-2 text-xs text-muted-foreground">неактивен</span> : null}
                      {p.access === "no-ai" ? <span className="ml-2 text-xs text-muted-foreground">без AI</span> : null}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{p.client ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.openTasks}</td>
                    <td className="max-w-64 truncate px-3 py-2 text-muted-foreground">{p.repos.join(", ") || "—"}</td>
                    <td className="px-3 py-2 text-right">{p.issues ? <Badge tone="warn">{p.issues}</Badge> : <Badge>0</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {overview.data?.notes.length ? <p className="text-xs text-muted-foreground">{overview.data.notes.join(" ")}</p> : null}
    </>
  );
}

// ── страница проекта ──

/** Проект bb (папка репозитория), где запускать агента. Подсказываем по имени репозитория. */
function BbProjectPicker({ weeekId, projectName, repos }: { weeekId: number; projectName: string; repos: string[] }) {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const link = useRpcQuery({ contract: rpcContract, method: "links.get", input: { weeekProjectId: weeekId } });
  const [projects, setProjects] = useState<Array<{ id: string; name: string; paths: string[] }> | null>(null);

  useEffect(() => {
    sdk.projects.list().then(
      (list) =>
        setProjects(
          list.map((p) => ({
            id: p.id,
            name: p.name,
            paths: (p.sources ?? []).map((s: { path?: string }) => s.path ?? "").filter(Boolean),
          })),
        ),
      () => setProjects([]),
    );
  }, [sdk]);

  const guess = useMemo(() => {
    if (!projects) return null;
    const names = repos.map((r) => r.toLowerCase());
    const base = (path: string) => path.split(/[\\/]/).pop()!.toLowerCase();
    const byRepo = projects.find((p) => p.paths.some((path) => names.includes(base(path))));

    if (byRepo) return byRepo.id;
    // Репозитории ещё не связаны: папка, чьё имя начинается с первого латинского слова проекта (Ticketo → ticketo-backend).
    const word = /[a-z0-9]{3,}/.exec(projectName.toLowerCase())?.[0];
    const byName = word ? projects.filter((p) => p.paths.some((path) => base(path).split(/[-_.]/)[0] === word)) : [];

    return byName.length === 1 ? byName[0]!.id : null;
  }, [projects, repos, projectName]);

  const current = link.data?.bbProjectId ?? null;

  useEffect(() => {
    if (link.data && !current && guess) void rpc.call("links.set", { weeekProjectId: weeekId, bbProjectId: guess });
  }, [link.data, current, guess, rpc, weeekId]);

  return (
    <select
      className="h-8 rounded-md border border-input bg-transparent px-2 text-sm"
      value={current ?? ""}
      onChange={(e) => void rpc.call("links.set", { weeekProjectId: weeekId, bbProjectId: e.target.value || null })}
    >
      <option value="">Папка для агента: не выбрана</option>
      {(projects ?? []).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {p.paths[0] ? ` — ${p.paths[0]}` : ""}
        </option>
      ))}
    </select>
  );
}

function TaskActions({ weeekId, task }: { weeekId: number; task: Task }) {
  const rpc = useRpc<typeof rpcContract>();
  const nav = useBbNavigate();
  const link = useRpcQuery({ contract: rpcContract, method: "links.get", input: { weeekProjectId: weeekId } });
  const [busy, setBusy] = useState<ThreadKind | null>(null);

  const start = async (kind: ThreadKind) => {
    const bbProjectId = link.data?.bbProjectId;

    if (!bbProjectId) {
      toast.error("Выберите папку для агента вверху страницы.");

      return;
    }

    setBusy(kind);

    try {
      const { threadId } = await rpc.call("thread.start", { bbProjectId, kind, taskId: task.id, title: task.title });

      nav.toThread(threadId);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex justify-end gap-1">
      {(
        [
          ["estimate", "Оценить"],
          ["spec", "ТЗ"],
          ["take", "Взять"],
        ] as const
      ).map(([kind, label]) => (
        <Button key={kind} size="sm" variant="ghost" disabled={busy !== null} onClick={(e) => (e.stopPropagation(), void start(kind))}>
          {busy === kind ? "…" : label}
        </Button>
      ))}
    </div>
  );
}

function DoctorList({ data }: { data: DoctorData }) {
  const SERVICE = { weeek: "Weeek", wiki: "Wiki", github: "GitHub" } as const;

  if (!data.checks.length) return <Muted>Отклонений нет.{data.notes.length ? ` ${data.notes.join(" ")}` : ""}</Muted>;

  return (
    <div className="divide-y divide-border">
      {data.checks.map((c) => (
        <details key={`${c.service}:${c.code}`} className="px-3 py-2 text-sm">
          <summary className="cursor-pointer">
            <span className="text-muted-foreground">{SERVICE[c.service]} · </span>
            {c.title} <Badge tone="warn">{c.count}</Badge>
          </summary>
          <ul className="mt-2 space-y-1 pl-4 text-muted-foreground">
            {c.items.slice(0, 100).map((i, n) => (
              <li key={n}>
                {i.text}
                {i.fix ? <span className="ml-2 font-mono text-xs">{i.fix}</span> : null}
              </li>
            ))}
            {c.items.length > 100 ? <li>… ещё {c.items.length - 100}</li> : null}
          </ul>
        </details>
      ))}
      {data.notes.length ? <p className="px-3 py-2 text-xs text-muted-foreground">{data.notes.join(" ")}</p> : null}
    </div>
  );
}

function ProjectPage({ id }: { id: number }) {
  const card = useEwk<ProjectCard>(["project", String(id)]);
  const tasks = useEwk<Task[]>(["weeek", "tasks", String(id), "--limit", "200"]);
  const doctor = useEwk<DoctorData>(["doctor", String(id)]);
  const [q, setQ] = useState("");

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();

    return (tasks.data ?? []).filter((t) => !s || t.title.toLowerCase().includes(s) || String(t.id).includes(s));
  }, [tasks.data, q]);

  if (card.loading && !card.data) return <Loading what="проект" />;
  if (card.error) return <ErrorBox text={card.error} />;
  const p = card.data!;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">{p.name}</h1>
          <p className="text-sm text-muted-foreground">
            {p.client ?? "клиент не указан"} · <Ext href={p.url}>Weeek</Ext>
            {p.hubBlock.wiki ? (
              <>
                {" "}
                · <Ext href={p.hubBlock.wiki}>Wiki</Ext>
              </>
            ) : null}
            {Object.entries(p.hubBlock.links).map(([k, v]) =>
              /^https?:/.test(v) ? (
                <span key={k}>
                  {" "}
                  · <Ext href={v}>{k}</Ext>
                </span>
              ) : null,
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            Открыто {p.tasks?.open ?? 0}, закрыто {p.tasks?.done ?? 0}; затрачено {fmtMin(p.tasks?.logged)}.{" "}
            {p.worked90d.length ? `За 90 дней: ${p.worked90d.map((w) => `${w.person} ${fmtMin(w.minutes)}`).join(", ")}` : ""}
          </p>
        </div>
        <BbProjectPicker weeekId={id} projectName={p.name} repos={p.repos.map((r) => r.name)} />
      </div>

      <Section title={`Репозитории — ${p.repos.length}`}>
        {p.repos.length ? (
          <ul className="divide-y divide-border text-sm">
            {p.repos.map((r) => (
              <li key={r.name} className="flex items-center justify-between gap-2 px-3 py-2">
                <Ext href={r.url}>{r.name}</Ext>
                <span className="text-xs text-muted-foreground">
                  {r.archived ? "архив · " : ""}
                  {r.openPulls ? `PR ${r.openPulls} · ` : ""}
                  push {r.pushedAt ? new Date(r.pushedAt).toLocaleDateString("ru-RU") : "—"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Muted>Не связаны. Связь: project в .ewk.yml репозитория или строка «Репозитории:» в блоке EWK Hub проекта.</Muted>
        )}
      </Section>

      <Section
        title={`Открытые задачи${tasks.data ? ` — ${shown.length}` : ""}`}
        right={<Input className="h-7 w-48" placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />}
      >
        {tasks.loading && !tasks.data ? (
          <Loading what="задачи" />
        ) : tasks.error ? (
          <ErrorBox text={tasks.error} />
        ) : !shown.length ? (
          <Muted>Открытых задач нет.</Muted>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} className="border-b border-border last:border-0">
                    <td className="w-16 px-3 py-1.5 font-mono text-xs text-muted-foreground">
                      <Ext href={t.url}>#{t.id}</Ext>
                    </td>
                    <td className="px-3 py-1.5">{t.title}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-xs text-muted-foreground">{t.column ?? t.status}</td>
                    <td className="max-w-40 truncate px-3 py-1.5 text-xs text-muted-foreground">{t.assignees.join(", ") || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right text-xs tabular-nums text-muted-foreground">
                      {fmtMin(t.estimateMin)} / {fmtMin(t.loggedMin)}
                    </td>
                    <td className="px-1 py-1">
                      <TaskActions weeekId={id} task={t} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Doctor">
        {doctor.loading && !doctor.data ? (
          <Loading what="проверку" />
        ) : doctor.error ? (
          <ErrorBox text={doctor.error} />
        ) : (
          <DoctorList data={doctor.data!} />
        )}
      </Section>
    </>
  );
}

function DoctorPage() {
  const doctor = useEwk<DoctorData>(["doctor"]);

  return (
    <Section
      title={doctor.data ? `Doctor: ${doctor.data.scope}, активных проектов ${doctor.data.projects}` : "Doctor"}
      right={
        <Button size="sm" variant="ghost" onClick={doctor.reload} disabled={doctor.loading}>
          <Icon name="ArrowReloadHorizontal" />
        </Button>
      }
    >
      {doctor.loading && !doctor.data ? (
        <Loading what="проверку" />
      ) : doctor.error ? (
        <ErrorBox text={doctor.error} />
      ) : (
        <DoctorList data={doctor.data!} />
      )}
    </Section>
  );
}

function EwkPage({ subPath }: PluginNavPanelProps) {
  const [section, id] = subPath.split("/").map(decodeURIComponent);

  return (
    <Page>
      <Gate>
        {section === "projects" && id && /^\d+$/.test(id) ? (
          <ProjectPage id={Number(id)} />
        ) : section === "doctor" ? (
          <DoctorPage />
        ) : (
          <ProjectsList />
        )}
      </Gate>
    </Page>
  );
}

// ── главная bb: мои задачи ──

function MyTasks() {
  const auth = useAuth();
  const tasks = useEwk<Task[]>(auth.data?.connected ? ["my", "tasks"] : null);

  if (!auth.data?.connected) return null;
  if (tasks.loading && !tasks.data) return <Loading what="мои задачи" />;
  if (tasks.error) return <ErrorBox text={tasks.error} />;
  if (!tasks.data?.length) return <Muted>Открытых задач нет.</Muted>;

  return (
    <ul className="divide-y divide-border rounded-lg border border-border text-sm">
      {tasks.data.slice(0, 8).map((t) => (
        <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
          <span className="min-w-0 truncate">
            <Ext href={t.url}>#{t.id}</Ext> {t.title}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">{t.projectName ?? t.column ?? ""}</span>
        </li>
      ))}
    </ul>
  );
}

// ── настройки: подключение ──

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
  app.slots.homepageSection({ id: "ewk-my-tasks", title: "Мои задачи в Weeek", component: MyTasks });
  app.slots.settingsSection({ id: "ewk-hub-auth", title: "EWK Hub", description: "Вход через EWK ID", component: AuthSettings });
});
