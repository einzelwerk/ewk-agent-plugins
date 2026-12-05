// Вкладка «Серверы»: серверы Coolify, недоступные сайты и события. Графиков нет — их API даст Coolify 4.8.
import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { ErrorBox, Ext, Loading, Muted, Pill, Section } from "./common";
import { fmtAgo, useEwk } from "./data";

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
  probes?: Array<{ ok: boolean; status: number | null; ms: number | null; error: string | null; at: string }>;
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
}

export interface CoolifyResource {
  uuid: string;
  kind: "application" | "database" | "service";
  name: string;
  project: string | null;
  environment: string | null;
  status: string;
  up: boolean;
  server: { uuid: string; name: string } | null;
  repo: string | null;
  branch: string | null;
  buildPack: string | null;
  domains: string[];
  detail: string | null;
  problems: string[];
  lastDeployment?: { status: string; createdAt: string; commit: string | null; message: string | null } | null;
}

interface HubEvent {
  id: number;
  at: string;
  level: "error" | "warning" | "ok";
  title: string;
  text: string | null;
}

const gb = (b: number | null) => (b ? `${Math.round(b / 1024 ** 3)} ГБ` : null);

const DOT = {
  bad: "bg-destructive",
  warn: "bg-amber-500",
  ok: "bg-emerald-500",
  off: "bg-muted-foreground/40",
} as const;

export function Dot({ tone, className }: { tone: keyof typeof DOT; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", DOT[tone], className)} />;
}

/** Статус ресурса Coolify: running:healthy → «работает». */
export function resourceTone(r: Pick<CoolifyResource, "up" | "status" | "problems">): keyof typeof DOT {
  if (r.problems.length) return "bad";
  if (/degraded|restarting/.test(r.status)) return "warn";

  return r.up ? "ok" : "off";
}

const STATUS_RU: Record<string, string> = {
  running: "работает",
  exited: "остановлено",
  degraded: "с ошибками",
  restarting: "перезапускается",
  starting: "запускается",
};

export const statusRu = (s: string) => {
  const [main, health] = s.split(":");

  return `${STATUS_RU[main!] ?? main}${health === "unhealthy" && main === "running" ? ", проверка не проходит" : ""}`;
};

function ServerRow({ s }: { s: Server }) {
  const [open, setOpen] = useState(false);
  const detail = useEwk<{ resources: CoolifyResource[] }>(open ? ["coolify", "server", s.uuid] : null);
  const bad = s.problems.length > 0;
  const facts = [s.ip, s.cpus ? `${s.cpus} CPU` : null, gb(s.memoryBytes), s.os].filter(Boolean).join(" · ");

  return (
    <div className={cn("border-b border-border last:border-b-0", bad && "bg-destructive/5")}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-state-hover"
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
          {s.ssh?.ok ? <div className="tabular-nums">SSH {s.ssh.ms} мс</div> : null}
        </div>
        <Icon name={open ? "ChevronDown" : "ChevronRight"} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      </button>
      {open ? (
        <div className="px-4 pb-3 pl-9">
          {detail.loading && !detail.data ? <Loading what="ресурсы" /> : null}
          {detail.error ? <ErrorBox text={detail.error} /> : null}
          {detail.data ? <ResourceList items={detail.data.resources} showServer={false} /> : null}
        </div>
      ) : null}
    </div>
  );
}

export function ResourceList({ items, showServer = true }: { items: CoolifyResource[]; showServer?: boolean }) {
  if (!items.length) return <Muted className="p-0 py-2">Ничего не развёрнуто.</Muted>;

  return (
    <div className="divide-y divide-border">
      {items.map((r) => (
        <div key={r.uuid} className="flex items-start gap-3 py-2">
          <Dot tone={resourceTone(r)} className="mt-1.5" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="font-medium">{r.name}</span>
              {r.environment ? <Pill>{r.environment}</Pill> : null}
              <span className="text-xs text-muted-foreground">{statusRu(r.status)}</span>
            </div>
            <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {r.project ? <span>{r.project}</span> : null}
              {r.kind === "database" ? <span>база {r.detail?.replace(/^standalone-/, "") ?? ""}</span> : null}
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
                <span className={cn(r.lastDeployment.status === "failed" && "text-destructive")}>
                  деплой {r.lastDeployment.status === "finished" ? "прошёл" : r.lastDeployment.status === "failed" ? "провалился" : r.lastDeployment.status}{" "}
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
      <Dot tone={t.ok === false ? "bad" : t.ok ? "ok" : "off"} className="mt-1.5" />
      <div className="min-w-0 flex-1">
        <div className="text-sm">{t.label}</div>
        <div className="text-xs text-muted-foreground">
          {t.ok === false ? `не отвечает ${t.since ? fmtAgo(t.since) : ""}${t.error ? ` · ${t.error}` : ""}` : t.ok ? `${t.status ?? "ок"} · ${t.ms} мс` : "ещё не проверялся"}
          {t.cdn ? ` · за ${t.cdn}` : ""}
          {local.length ? ` · у людей открывается ${localOk} из ${local.length}` : ""}
        </div>
      </div>
    </div>
  );
}

export function ServersPage() {
  const servers = useEwk<{ servers: Server[]; syncedAt: string | null }>(["coolify", "servers"]);
  const monitor = useEwk<{ targets: Target[] }>(["monitor", "--all"]);
  const events = useEwk<{ events: HubEvent[] }>(["events", "--limit", "15"]);

  if (servers.loading && !servers.data) return <Loading what="серверы" />;

  if (servers.error) {
    return /Нет прав/.test(servers.error) ? (
      <Muted className="rounded-lg border border-border">Серверы видны тем, у кого есть доступ к Coolify (право hub:coolify.read в EWK ID).</Muted>
    ) : (
      <ErrorBox text={servers.error} />
    );
  }

  const list = servers.data?.servers ?? [];
  const bad = list.filter((s) => s.problems.length);
  const targets = monitor.data?.targets ?? [];
  const core = targets.filter((t) => t.kind === "coolify" || t.kind === "coolify-api");
  const sitesDown = targets.filter((t) => t.kind === "http" && t.ok === false);
  const sites = targets.filter((t) => t.kind === "http");
  const certSoon = sites.filter((t) => t.certExpires && Date.parse(t.certExpires) - Date.now() < 14 * 86_400_000);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm">
          <span className="flex items-center gap-2">
            <Dot tone={bad.length ? "bad" : "ok"} />
            {bad.length ? `С проблемами ${bad.length} из ${list.length}` : `Все ${list.length} серверов в порядке`}
          </span>
          <span className="flex items-center gap-2">
            <Dot tone={sitesDown.length ? "bad" : "ok"} />
            {sitesDown.length ? `Не открываются ${sitesDown.length} из ${sites.length} сайтов` : `Сайты открываются (${sites.length})`}
          </span>
          {core.map((t) => (
            <span key={t.id} className="flex items-center gap-2">
              <Dot tone={t.ok === false ? "bad" : t.ok ? "ok" : "off"} /> {t.label}
            </span>
          ))}
          <span className="ml-auto text-xs text-muted-foreground">
            {servers.data?.syncedAt ? `Coolify обновлён ${fmtAgo(servers.data.syncedAt)}` : ""}
          </span>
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

        {certSoon.length ? (
          <Section title="Сертификаты истекают в ближайшие 14 дней">
            <div className="divide-y divide-border">
              {certSoon.map((t) => (
                <div key={t.id} className="flex justify-between px-4 py-2.5 text-sm">
                  <span>{t.label}</span>
                  <span className="text-muted-foreground">{t.certExpires?.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          </Section>
        ) : null}
      </div>

      <Section title="События">
        {events.data?.events.length ? (
          <div className="divide-y divide-border">
            {events.data.events.map((e) => (
              <div key={e.id} className="flex items-start gap-3 px-4 py-2.5">
                <Dot tone={e.level === "error" ? "bad" : e.level === "warning" ? "warn" : "ok"} className="mt-1.5" />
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
          <Muted>{events.loading ? "Загрузка…" : "Событий за 30 дней нет."}</Muted>
        )}
      </Section>
    </div>
  );
}
