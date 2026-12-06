// Вкладка «Серверы»: серверы Coolify, недоступные сайты и события. Графиков нет — их API даст Coolify 4.8.
import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { ErrorBox, Ext, Loading, Muted, Pill, Section } from "./common";
import { useWrite } from "./actions";
import { fmtAgo, useEwk } from "./data";
import { LogDialog } from "./logs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface Target {
  id: string;
  kind: "coolify" | "coolify-api" | "http" | "tcp";
  label: string;
  ok: boolean | null;
  since: string | null;
  status: number | null;
  ms: number | null;
  error: string | null;
  cdn: string | null;
  certExpires: string | null;
  checkedAt: string | null;
  probes?: Array<{
    ok: boolean;
    status: number | null;
    ms: number | null;
    error: string | null;
    at: string;
  }>;
}

interface Server {
  uuid: string;
  team: string;
  name: string;
  description: string | null;
  ip: string | null;
  reachable: boolean;
  buildServer: boolean;
  metricsEnabled: boolean;
  sentinelAt: string | null;
  diskHigh: boolean;
  cpus: number | null;
  memoryBytes: number | null;
  os: string | null;
  resources: number;
  running: number;
  ssh: Target | null;
  problems: string[];
  hidden?: HiddenInfo | null;
}

/** Почему скрыт: строка server list / resource list с --hidden. */
interface HiddenInfo {
  reason: string | null;
  by: string;
  at: string;
}

export interface CoolifyResource {
  uuid: string;
  kind: "application" | "database" | "service";
  name: string;
  project: string | null;
  /** Подпись окружения в Coolify (ей верить нельзя: новое окружение по умолчанию production). */
  environment: string | null;
  /** Окружение по Hub: сервер, подпись, имя, паспорт, ветка (ewk help env). */
  env?: "prod" | "stage" | null;
  /** Ключ Hub: running, unhealthy, exited, restarting, degraded… */
  status: string;
  up: boolean;
  server: { uuid: string; name: string } | null;
  repo: string | null;
  branch: string | null;
  buildPack: string | null;
  domains: string[];
  detail: string | null;
  problems: string[];
  lastDeployment?: {
    status: string;
    createdAt: string;
    commit: string | null;
    message: string | null;
  } | null;
  hidden?: HiddenInfo | null;
}

interface HubEvent {
  id: number;
  at: string;
  level: "error" | "warning" | "info";
  title: string;
  text: string | null;
}

interface Hidden {
  ref: string;
  kind: "server" | "resource";
  name: string;
  reason: string | null;
  at: string;
}

/** «3 мин назад» — точнее, чем общий fmtAgo с днями. */
const minsAgo = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);

  return m < 1
    ? "только что"
    : m < 60
      ? `${m} мин назад`
      : `${Math.round(m / 60)} ч назад`;
};

function Stat({
  tone,
  label,
  value,
  sub,
}: {
  tone: keyof typeof DOT;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card px-4 py-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Dot tone={tone} /> {label}
        {sub ? <span className="ml-auto truncate">{sub}</span> : null}
      </div>
      <div
        className={cn(
          "mt-1 truncate text-sm font-medium",
          tone === "bad" && "text-destructive",
        )}
      >
        {value}
      </div>
    </div>
  );
}

/**
 * Глазик: скрыть сервер или приложение для всей команды сразу, без подтверждения —
 * в тосте «Отменить». Вернуть — в списке «Скрытые».
 */
export function HideEye({
  kind,
  refName,
  name,
  className,
}: {
  kind: Hidden["kind"];
  refName: string;
  name: string;
  className?: string;
}) {
  const { write, busy } = useWrite();

  return (
    <button
      type="button"
      disabled={busy}
      title={`Скрыть ${name} для всех: не будет в списках, проверок и уведомлений`}
      aria-label={`Скрыть ${name}`}
      onClick={(e) => {
        e.stopPropagation();
        void write(
          [kind, "hide", refName],
          `Скрыто: ${name}`,
          () => void write([kind, "unhide", refName], `Снова видно: ${name}`),
        );
      }}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-60 transition hover:bg-state-hover hover:text-foreground hover:opacity-100 focus-visible:opacity-100",
        className,
      )}
    >
      <Icon name="EyeOff" className="size-4" />
    </button>
  );
}

function HiddenList({ items }: { items: Hidden[] }) {
  const { write, busy } = useWrite();
  const [open, setOpen] = useState(false);

  return (
    <section className="space-y-2">
      <button
        type="button"
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon
          name={open ? "ChevronDown" : "ChevronRight"}
          className="size-3.5"
        />{" "}
        Скрытые: {items.length}
      </button>
      {open ? (
        <div className="divide-y divide-border rounded-lg border border-border bg-card">
          {items.map((h) => (
            <div
              key={h.ref}
              className="flex items-center gap-3 px-4 py-2.5 text-sm"
            >
              <Dot tone="off" />
              <div className="min-w-0 flex-1">
                <div className="truncate">{h.name}</div>
                {h.reason ? (
                  <div className="truncate text-xs text-muted-foreground">
                    {h.reason}
                  </div>
                ) : null}
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void write(
                    [h.kind, "unhide", h.ref],
                    `Снова видно: ${h.name}`,
                  )
                }
              >
                <Icon name="Eye" /> Показать
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** Уведомления о деплоях: логин GitHub (свои коммиты) и подписки. */
function DeploysCard() {
  const subs = useEwk<{ items: Array<{ ref: string; name: string }> }>([
    "subscription",
    "list",
    "--limit",
    "all",
  ]);
  const me = useEwk<{ githubLogin?: string | null }>(["me", "show"]);
  const { write, busy } = useWrite();
  const [login, setLogin] = useState("");

  if (!subs.data || !me.data) return null;

  const githubLogin = me.data.githubLogin ?? null;
  const follows = subs.data.items ?? [];

  return (
    <Section title="Мои деплои">
      <div className="space-y-2 px-4 py-3 text-sm">
        {githubLogin ? (
          <div className="text-muted-foreground">
            Уведомления об успешных деплоях ваших коммитов (GitHub{" "}
            <span className="text-foreground">{githubLogin}</span>).
            Провалы видят все.
          </div>
        ) : (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (login.trim())
                void write(
                  ["me", "github", "set", "--login", login.trim()],
                  "Логин GitHub сохранён",
                );
            }}
          >
            <div className="text-muted-foreground">
              Укажите логин GitHub — Hub сообщит, когда ваш коммит выкатится.
            </div>
            <div className="flex gap-2">
              <Input
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="логин GitHub"
                className="h-8 min-w-0 flex-1"
              />
              <Button size="sm" type="submit" disabled={busy || !login.trim()}>
                Сохранить
              </Button>
            </div>
          </form>
        )}
        {follows.length ? (
          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">
              Подписки — деплои вручную, через API и чужие коммиты:
            </div>
            {follows.map((f) => (
              <div key={f.ref} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  disabled={busy}
                  onClick={() =>
                    void write(["subscription", "remove", f.ref], "Отписано")
                  }
                >
                  отписаться
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-muted-foreground">
            Подписаться на деплои проекта — кнопка на вкладке Coolify в проекте.
          </div>
        )}
      </div>
    </Section>
  );
}

const gb = (b: number | null) => (b ? `${Math.round(b / 1024 ** 3)} ГБ` : null);

const DOT = {
  bad: "bg-destructive",
  warn: "bg-amber-500",
  ok: "bg-emerald-500",
  off: "bg-muted-foreground/40",
} as const;

export function Dot({
  tone,
  className,
}: {
  tone: keyof typeof DOT;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        DOT[tone],
        className,
      )}
    />
  );
}

/** Тон точки ресурса Coolify по ключу статуса Hub. */
export function resourceTone(
  r: Pick<CoolifyResource, "up" | "status" | "problems">,
): keyof typeof DOT {
  if (r.problems.length) return "bad";
  if (/unhealthy|degraded|restarting/.test(r.status)) return "warn";

  return r.up ? "ok" : "off";
}

/** Ключи статусов Hub (running, exited, unhealthy… и статусы деплоя) — как в тексте ewk. */
const STATUS_RU: Record<string, string> = {
  running: "работает",
  exited: "остановлен",
  stopped: "остановлен",
  restarting: "перезапускается",
  starting: "запускается",
  unhealthy: "нездоров",
  degraded: "нездоров",
  queued: "в очереди",
  in_progress: "идёт",
  finished: "успешно",
  failed: "упал",
  cancelled: "отменён",
};

/** Статус ресурса или деплоя по-русски. Сырой статус Coolify («running:unhealthy») — тоже. */
export const statusRu = (s: string) => {
  const [main = "", health] = s.toLowerCase().split(":");
  const key = main.startsWith("cancel") ? "cancelled" : main === "running" && health === "unhealthy" ? "unhealthy" : main;

  return STATUS_RU[key] ?? key;
};

/** Окружение ресурса: по Hub (prod, stage), иначе подпись Coolify. */
const envPill = (r: Pick<CoolifyResource, "env" | "environment">) =>
  r.env === "prod" ? "прод" : r.env === "stage" ? "stage" : r.environment;

function ServerRow({ s }: { s: Server }) {
  const [open, setOpen] = useState(false);
  const detail = useEwk<{ resources: CoolifyResource[] }>(
    open ? ["server", "show", s.uuid] : null,
  );
  const bad = s.problems.length > 0;
  const facts = [s.ip, s.cpus ? `${s.cpus} CPU` : null, gb(s.memoryBytes), s.os]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      className={cn(
        "border-b border-border last:border-b-0",
        bad && "bg-destructive/5",
      )}
    >
      <div className="flex items-start transition-colors hover:bg-state-hover">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-left"
          aria-expanded={open}
        >
          <Dot tone={bad ? "bad" : "ok"} className="mt-1.5" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{s.name}</span>
              <Pill>{s.team}</Pill>
              {s.buildServer ? <Pill>сборка</Pill> : null}
            </div>
            <div className="text-xs text-muted-foreground">{facts || "—"}</div>
            {s.problems.map((p) => (
              <div key={p} className="text-xs text-destructive">
                {p}
              </div>
            ))}
          </div>
          <div className="shrink-0 text-right text-xs text-muted-foreground">
            <div className="tabular-nums">
              работает {s.running} из {s.resources}
            </div>
            {s.ssh?.ok ? (
              <div className="tabular-nums">SSH {s.ssh.ms} мс</div>
            ) : null}
          </div>
          <Icon
            name={open ? "ChevronDown" : "ChevronRight"}
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          />
        </button>
        <HideEye
          kind="server"
          refName={s.uuid}
          name={s.name}
          className="mx-2 mt-2"
        />
      </div>
      {open ? (
        <div className="px-4 pb-3 pl-9">
          {detail.loading && !detail.data ? <Loading what="ресурсы" /> : null}
          {detail.error ? <ErrorBox text={detail.error} /> : null}
          {detail.data ? (
            <ResourceList items={detail.data.resources} showServer={false} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ResourceList({
  items,
  showServer = true,
}: {
  items: CoolifyResource[];
  showServer?: boolean;
}) {
  const [log, setLog] = useState<string | null>(null);

  if (!items.length)
    return <Muted className="p-0 py-2">Ничего не развёрнуто.</Muted>;

  return (
    <div className="divide-y divide-border">
      <LogDialog
        target={log ? { kind: "resource", uuid: log } : null}
        onClose={() => setLog(null)}
      />
      {items.map((r) => (
        <div key={r.uuid} className="group flex items-start gap-3 py-2">
          <Dot tone={resourceTone(r)} className="mt-1.5" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="font-medium">{r.name}</span>
              {envPill(r) ? <Pill>{envPill(r)}</Pill> : null}
              <span className="text-xs text-muted-foreground">
                {statusRu(r.status)}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {r.project ? <span>{r.project}</span> : null}
              {r.kind === "database" ? (
                <span>база {r.detail?.replace(/^standalone-/, "") ?? ""}</span>
              ) : null}
              {r.branch ? (
                <span className="inline-flex items-center gap-1">
                  <Icon name="GitBranch" className="size-3" /> {r.branch}
                </span>
              ) : null}
              {showServer && r.server ? <span>{r.server.name}</span> : null}
              {r.domains.slice(0, 2).map((d) => (
                <Ext key={d} href={d} className="text-muted-foreground">
                  {d.replace(/^https?:\/\//, "").replace(/:\d+$/, "")}
                </Ext>
              ))}
              {r.lastDeployment ? (
                <span
                  className={cn(
                    r.lastDeployment.status === "failed" && "text-destructive",
                  )}
                >
                  деплой{" "}
                  {r.lastDeployment.status === "finished"
                    ? "прошёл"
                    : r.lastDeployment.status === "failed"
                      ? "провалился"
                      : statusRu(r.lastDeployment.status)}{" "}
                  {fmtAgo(r.lastDeployment.createdAt)}
                </span>
              ) : null}
            </div>
            {r.problems.map((p) => (
              <div key={p} className="text-xs text-destructive">
                {p}
              </div>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setLog(r.uuid)}
            className="h-7 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
          >
            <Icon name="FileText" className="size-3.5" />
            Логи
          </Button>
          <HideEye
            kind="resource"
            refName={r.uuid}
            name={r.name}
            className="opacity-0 group-hover:opacity-60"
          />
        </div>
      ))}
    </div>
  );
}

function TargetLine({ t }: { t: Target }) {
  const local = t.probes ?? [];
  const localOk = local.filter((p) => p.ok).length;

  return (
    <div className="flex items-start gap-3 px-4 py-2.5">
      <Dot
        tone={t.ok === false ? "bad" : t.ok ? "ok" : "off"}
        className="mt-1.5"
      />
      <div className="min-w-0 flex-1">
        <div className="text-sm">{t.label}</div>
        <div className="text-xs text-muted-foreground">
          {t.ok === false
            ? `не отвечает ${t.since ? fmtAgo(t.since) : ""}${t.error ? ` · ${t.error}` : ""}`
            : t.ok
              ? `${t.status ?? "ок"} · ${t.ms} мс`
              : "ещё не проверялся"}
          {t.cdn ? ` · за ${t.cdn}` : ""}
          {local.length
            ? ` · у людей открывается ${localOk} из ${local.length}`
            : ""}
        </div>
      </div>
    </div>
  );
}

export function ServersPage() {
  const servers = useEwk<{
    items: Server[];
    syncedAt?: string | null;
  }>(["server", "list", "--hidden", "--limit", "all"]);
  // Скрытые приложения — для списка «Скрытые»; скрытые вместе с сервером возвращаются с ним.
  const hiddenRes = useEwk<{ items: CoolifyResource[] }>([
    "resource",
    "list",
    "--hidden",
    "--limit",
    "all",
  ]);
  const monitor = useEwk<{ targets: Target[] }>(["monitor", "status"]);
  const events = useEwk<{ items: HubEvent[] }>([
    "monitor",
    "events",
    "--limit",
    "15",
  ]);

  if (servers.loading && !servers.data) return <Loading what="серверы" />;

  if (servers.error) {
    return /Нет прав/.test(servers.error) ? (
      <Muted className="rounded-lg border border-border">
        Серверы видны тем, у кого есть доступ к Coolify (право hub:coolify.read
        в EWK ID).
      </Muted>
    ) : (
      <ErrorBox text={servers.error} />
    );
  }

  const all = servers.data?.items ?? [];
  const list = all.filter((s) => !s.hidden);
  const bad = list.filter((s) => s.problems.length);
  const targets = monitor.data?.targets ?? [];
  const core = targets.filter(
    (t) => t.kind === "coolify" || t.kind === "coolify-api",
  );
  const sitesDown = targets.filter((t) => t.kind === "http" && t.ok === false);
  const sites = targets.filter((t) => t.kind === "http");
  const coreDown = core.filter((t) => t.ok === false);
  const hiddenServers = new Set(
    all.filter((s) => s.hidden).map((s) => s.uuid),
  );
  const hidden: Hidden[] = [
    ...all.flatMap((s) =>
      s.hidden
        ? [
            {
              ref: s.uuid,
              kind: "server" as const,
              name: s.name,
              reason: s.hidden.reason ?? null,
              at: s.hidden.at,
            },
          ]
        : [],
    ),
    ...(hiddenRes.data?.items ?? []).flatMap((r) =>
      r.hidden && !(r.server && hiddenServers.has(r.server.uuid))
        ? [
            {
              ref: r.uuid,
              kind: "resource" as const,
              name: `${r.name}${envPill(r) ? ` (${envPill(r)})` : ""}`,
              reason: r.hidden.reason ?? null,
              at: r.hidden.at,
            },
          ]
        : [],
    ),
  ];
  const certSoon = sites.filter(
    (t) =>
      t.certExpires && Date.parse(t.certExpires) - Date.now() < 14 * 86_400_000,
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-5">
        <div className="grid gap-2 sm:grid-cols-3">
          <Stat
            tone={bad.length ? "bad" : "ok"}
            label="Серверы"
            value={
              bad.length
                ? `${bad.length} из ${list.length} с проблемами`
                : `все ${list.length} в порядке`
            }
          />
          <Stat
            tone={sitesDown.length ? "bad" : "ok"}
            label="Прод-сайты"
            value={
              sitesDown.length
                ? `${sitesDown.length} из ${sites.length} не открываются`
                : `все ${sites.length} открываются`
            }
          />
          <Stat
            tone={coreDown.length ? "bad" : core.length ? "ok" : "off"}
            label="Coolify"
            value={
              coreDown.length
                ? `не отвечает: ${coreDown.map((t) => t.label.replace(/^Coolify API \((.+)\)$/, "API $1")).join(", ")}`
                : "работает, API отвечает"
            }
            sub={
              servers.data?.syncedAt
                ? `данные ${minsAgo(servers.data.syncedAt)}`
                : undefined
            }
          />
        </div>

        {sitesDown.length ? (
          <Section title="Сайты не открываются">
            <div className="divide-y divide-border">
              {sitesDown.map((t) => (
                <TargetLine key={t.id} t={t} />
              ))}
            </div>
          </Section>
        ) : null}

        <Section title="Серверы">
          {list.length ? (
            list.map((s) => <ServerRow key={s.uuid} s={s} />)
          ) : (
            <Muted>Серверов нет.</Muted>
          )}
        </Section>

        {hidden.length ? <HiddenList items={hidden} /> : null}

        {certSoon.length ? (
          <Section title="Сертификаты истекают в ближайшие 14 дней">
            <div className="divide-y divide-border">
              {certSoon.map((t) => (
                <div
                  key={t.id}
                  className="flex justify-between px-4 py-2.5 text-sm"
                >
                  <span>{t.label}</span>
                  <span className="text-muted-foreground">
                    {t.certExpires?.slice(0, 10)}
                  </span>
                </div>
              ))}
            </div>
          </Section>
        ) : null}
      </div>

      <div className="space-y-5">
        <DeploysCard />
        <Section title="События">
          {events.data?.items?.length ? (
            <div className="divide-y divide-border">
              {events.data.items.map((e) => (
                <div key={e.id} className="flex items-start gap-3 px-4 py-2.5">
                  <Dot
                    tone={
                      e.level === "error"
                        ? "bad"
                        : e.level === "warning"
                          ? "warn"
                          : "ok"
                    }
                    className="mt-1.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm">{e.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtAgo(e.at)}
                      {e.text ? ` · ${e.text}` : ""}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Muted>
              {events.loading ? "Загрузка…" : "Событий за 30 дней нет."}
            </Muted>
          )}
        </Section>
      </div>
    </div>
  );
}

/** Подписка на успешные деплои проекта (провалы и так видят все). */
export function FollowProject({ projectId }: { projectId: number }) {
  const q = useEwk<{ items: Array<{ ref: string }> }>([
    "subscription",
    "list",
    "--limit",
    "all",
  ]);
  const { write, busy } = useWrite();
  const ref = `project:${projectId}`;
  const on = Boolean(q.data?.items?.some((f) => f.ref === ref));

  if (!q.data) return null;

  return (
    <Button
      size="sm"
      variant={on ? "ghost" : "outline"}
      disabled={busy}
      onClick={() =>
        void write(
          ["subscription", on ? "remove" : "add", on ? ref : String(projectId)],
          on ? "Отписано от деплоев проекта" : "Подписка на деплои проекта",
        )
      }
    >
      <Icon name={on ? "Check" : "BellDot"} />{" "}
      {on ? "Слежу за деплоями" : "Следить за деплоями"}
    </Button>
  );
}
