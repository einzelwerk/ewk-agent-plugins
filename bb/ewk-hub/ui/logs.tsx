// Логи Coolify в окне: лог деплоя (по клику на деплой в Info) и логи контейнеров окружения — приложение и его
// сервисы docker compose, отдельные базы, сервисы Coolify. Слева — ресурсы того же проекта и окружения («Рядом»
// в Hub), справа — лог. Как в Coolify: у деплоя по умолчанию обычный лог, «Debug» добавляет команды и вывод сборки.
// Данные — «coolify deploy-log» и «coolify logs» из Hub: секреты уже замаскированы, в плагине ничего не хранится.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { useEwk } from "./data";

interface LogLine {
  at: string | null;
  level: "error" | "warning" | null;
  text: string;
  debug?: boolean;
  command?: boolean;
}

interface DeployLog {
  deployment: { uuid: string; status: string; url: string | null };
  running: boolean;
  total: number;
  lines: LogLine[];
}

type Kind = "application" | "database" | "service";

interface Near {
  uuid: string;
  name: string;
  kind: Kind;
  detail: string | null;
  status: string;
}

interface ResourceLog {
  resource: Near & { project: string | null; environment: string | null };
  service: string | null;
  services: string[];
  neighbors: Near[];
  total: number;
  lines: LogLine[];
}

export type LogTarget =
  | {
      kind: "deploy";
      uuid: string;
      title: string;
      subtitle: string;
      url: string | null;
    }
  | { kind: "resource"; uuid: string };

const time = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "";

/** Перечитывать, пока окно открыто (и, для деплоя, пока лог пишется). */
function usePoll(reload: () => void, ms: number | null) {
  useEffect(() => {
    if (!ms) return;
    const every = setInterval(
      () => document.visibilityState === "visible" && reload(),
      ms,
    );

    return () => clearInterval(every);
  }, [reload, ms]);
}

function Lines({ lines, empty }: { lines: LogLine[]; empty: string }) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // Новые строки — к концу, если человек не отмотал выше.
  useLayoutEffect(() => {
    const el = box.current;

    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;

        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
      className="h-[min(60vh,36rem)] min-w-0 overflow-auto rounded-md border border-border bg-muted/30 py-2 font-mono text-[11.5px] leading-[1.55]"
    >
      {lines.length ? (
        lines.map((l, i) => (
          <div
            key={i}
            className={cn(
              "grid grid-cols-[4.75rem_1fr] gap-2 px-3",
              l.level === "error" && "bg-destructive/10 text-destructive",
              l.level === "warning" && "text-amber-700 dark:text-amber-400",
              l.debug && !l.level && "text-muted-foreground",
              l.command && "mt-1.5 font-semibold",
              l.text === "…" && !l.at && "text-muted-foreground/60",
            )}
          >
            <span className="select-none tabular-nums text-muted-foreground/70">
              {time(l.at)}
            </span>
            <span className="whitespace-pre-wrap break-all">{l.text}</span>
          </div>
        ))
      ) : (
        <p className="px-3 text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}

function Toggle({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      size="sm"
      variant={on ? "secondary" : "ghost"}
      aria-pressed={on}
      onClick={onClick}
      className="h-7 px-2 text-xs"
    >
      {children}
    </Button>
  );
}

function Failure({ error }: { error: string }) {
  return (
    <div className="flex h-40 items-center justify-center rounded-md border border-dashed border-border px-6 text-center text-sm text-muted-foreground">
      {error}
    </div>
  );
}

/** Поиск по уже загруженным строкам. */
function Search({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="relative ml-auto flex items-center">
      <Icon
        name="Search"
        className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground"
      />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Найти в логе"
        className="h-7 w-48 rounded-md border border-input bg-transparent pl-7 pr-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
    </label>
  );
}

const byText = (lines: LogLine[], q: string) =>
  q.trim()
    ? lines.filter((l) => l.text.toLowerCase().includes(q.trim().toLowerCase()))
    : lines;

function DeployBody({
  target,
}: {
  target: Extract<LogTarget, { kind: "deploy" }>;
}) {
  const [debug, setDebug] = useState(false);
  const [errors, setErrors] = useState(false);
  const [q, setQ] = useState("");
  const nav = useBbNavigate();

  const log = useEwk<DeployLog>([
    "coolify",
    "deploy-log",
    target.uuid,
    "--lines",
    "2000",
    ...(debug ? ["--debug"] : []),
    ...(errors ? ["--errors"] : []),
  ]);

  usePoll(log.reload, log.data?.running ? 5_000 : null);
  const url = log.data?.deployment.url ?? target.url;
  const lines = byText(log.data?.lines ?? [], q);

  return (
    <>
      <div className="flex items-start justify-between gap-4 pr-8">
        <div className="min-w-0 space-y-1">
          <DialogTitle className="truncate">
            Лог деплоя · {target.title}
          </DialogTitle>
          <DialogDescription className="tabular-nums">
            {target.subtitle}
            {log.data?.running ? " · пишется" : ""}
          </DialogDescription>
        </div>
        {url ? (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 shrink-0 px-2 text-xs"
            onClick={() =>
              void (nav.openUrl(url) || window.open(url, "_blank", "noopener"))
            }
          >
            <Icon name="ExternalLink" className="size-3.5" />
            Coolify
          </Button>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <Toggle on={errors} onClick={() => setErrors((x) => !x)}>
          Только ошибки
        </Toggle>
        <Toggle on={debug} onClick={() => setDebug((x) => !x)}>
          Debug
        </Toggle>
        <Search value={q} onChange={setQ} />
      </div>
      {log.error && !log.data ? (
        <Failure error={log.error} />
      ) : (
        <Lines
          lines={lines}
          empty={
            log.loading && !log.data
              ? "Загружаю…"
              : errors || q
                ? "Ничего не подошло."
                : "Лог пуст."
          }
        />
      )}
      {log.data &&
      !debug &&
      log.data.deployment.status === "failed" &&
      !log.data.lines.some((l) => l.level === "error") ? (
        <p className="text-xs text-muted-foreground">
          В обычном логе ошибки не видно —{" "}
          <button
            type="button"
            className="underline underline-offset-2 hover:text-foreground"
            onClick={() => setDebug(true)}
          >
            включите Debug
          </button>
          .
        </p>
      ) : null}
    </>
  );
}

const GROUPS: Array<{ kind: Kind; label: string }> = [
  { kind: "application", label: "Приложения" },
  { kind: "database", label: "Базы" },
  { kind: "service", label: "Сервисы" },
];

const detailRu = (n: Near) =>
  n.kind === "database"
    ? (n.detail?.replace(/^standalone-/, "") ?? "база")
    : n.detail;

const statusDot = (s: string) =>
  /^running/.test(s) && !/unhealthy/.test(s)
    ? "bg-emerald-500"
    : /^(exited|stopped)/.test(s)
      ? "bg-muted-foreground/40"
      : "bg-amber-500";

function ResourceBody({ start }: { start: string }) {
  const [pick, setPick] = useState<{ uuid: string; service?: string }>({
    uuid: start,
  });
  const [errors, setErrors] = useState(false);
  const [q, setQ] = useState("");
  // Окружение берём из первого ответа: список слева не прыгает при переключении.
  const [env, setEnv] = useState<{ list: Near[]; title: string } | null>(null);

  const log = useEwk<ResourceLog>([
    "coolify",
    "logs",
    pick.uuid,
    "--lines",
    "500",
    ...(pick.service ? ["--service", pick.service] : []),
    ...(errors ? ["--errors"] : []),
  ]);

  usePoll(log.reload, 10_000);
  const d = log.data;

  useEffect(() => {
    if (!d || env) return;
    const { resource: r } = d;

    setEnv({
      list: [r, ...d.neighbors],
      title: [r.project, r.environment].filter(Boolean).join(" · "),
    });
  }, [d, env]);

  const list = env?.list ?? [];
  const lines = byText(d?.lines ?? [], q);
  const current = d && d.resource.uuid === pick.uuid ? d : null;

  return (
    <>
      <div className="space-y-1 pr-8">
        <DialogTitle className="truncate">
          Логи{env?.title ? ` · ${env.title}` : ""}
        </DialogTitle>
        <DialogDescription>
          {current
            ? [
                current.resource.name,
                current.service,
                current.resource.status,
                "последние 500 строк, обновляется раз в 10 с",
              ]
                .filter(Boolean)
                .join(" · ")
            : "Загружаю…"}
        </DialogDescription>
      </div>
      <div className="grid min-h-0 grid-cols-[13rem_1fr] gap-3">
        <nav className="max-h-[min(64vh,39rem)] space-y-3 overflow-auto pr-1 text-sm">
          {GROUPS.map((g) => {
            const items = list.filter((n) => n.kind === g.kind);

            if (!items.length) return null;

            return (
              <div key={g.kind} className="space-y-0.5">
                <div className="px-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {g.label}
                </div>
                {items.map((n) => {
                  const on = n.uuid === pick.uuid;
                  const services = on && current ? current.services : [];

                  return (
                    <div key={n.uuid}>
                      <button
                        type="button"
                        onClick={() => setPick({ uuid: n.uuid })}
                        title={n.status}
                        className={cn(
                          "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-state-hover",
                          on && !pick.service && "bg-state-active font-medium",
                        )}
                      >
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            statusDot(n.status),
                          )}
                        />
                        <span className="truncate">{n.name}</span>
                        {detailRu(n) ? (
                          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                            {detailRu(n)}
                          </span>
                        ) : null}
                      </button>
                      {services.length > 1 ? (
                        <div className="ml-3.5 border-l border-border pl-1.5">
                          {services.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() =>
                                setPick({ uuid: n.uuid, service: s })
                              }
                              className={cn(
                                "block w-full truncate rounded-md px-2 py-0.5 text-left text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground",
                                (pick.service ?? current?.service) === s &&
                                  "bg-state-active font-medium text-foreground",
                              )}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-1">
            <Toggle on={errors} onClick={() => setErrors((x) => !x)}>
              Только ошибки
            </Toggle>
            <Search value={q} onChange={setQ} />
          </div>
          {log.error && !d ? (
            <Failure error={log.error} />
          ) : (
            <Lines
              lines={current ? lines : []}
              empty={
                !current
                  ? "Загружаю…"
                  : errors || q
                    ? "Ничего не подошло."
                    : "Лог пуст: контейнер не запущен или ничего не писал."
              }
            />
          )}
        </div>
      </div>
    </>
  );
}

export function LogDialog({
  target,
  onClose,
}: {
  target: LogTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[min(72rem,96vw)] max-w-none flex-col gap-3">
        {target?.kind === "deploy" ? (
          <DeployBody key={target.uuid} target={target} />
        ) : null}
        {target?.kind === "resource" ? (
          <ResourceBody key={target.uuid} start={target.uuid} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
