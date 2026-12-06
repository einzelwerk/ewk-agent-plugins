// Логи Coolify в окне: лог деплоя (по клику на деплой в Info) и лог работающего приложения.
// Как в Coolify: по умолчанию обычный лог — короткий, ошибка в нём видна; «Debug» добавляет команды и вывод сборки.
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

interface AppLog {
  app: { status: string };
  lines: LogLine[];
}

export interface LogApp {
  uuid: string;
  name: string;
  env: string | null;
}

export type LogTarget =
  | {
      kind: "deploy";
      uuid: string;
      title: string;
      subtitle: string;
      url: string | null;
    }
  | { kind: "app"; apps: LogApp[] };

const time = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "";

/** Перечитывать, пока окно открыто и лог ещё пишется. */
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

function Lines({
  lines,
  onlyErrors,
}: {
  lines: LogLine[];
  onlyErrors: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const shown = onlyErrors ? lines.filter((l) => l.level === "error") : lines;

  // Новые строки — к концу, если человек не отмотал выше.
  useLayoutEffect(() => {
    const el = box.current;

    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown.length, onlyErrors]);

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;

        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
      className="h-[min(60vh,36rem)] overflow-auto rounded-md border border-border bg-muted/30 py-2 font-mono text-[11.5px] leading-[1.55]"
    >
      {shown.length ? (
        shown.map((l, i) => (
          <div
            key={i}
            className={cn(
              "grid grid-cols-[4.75rem_1fr] gap-2 px-3",
              l.level === "error" && "bg-destructive/10 text-destructive",
              l.level === "warning" && "text-amber-700 dark:text-amber-400",
              l.debug && !l.level && "text-muted-foreground",
              l.command && "mt-1.5 font-semibold",
            )}
          >
            <span className="select-none tabular-nums text-muted-foreground/70">
              {time(l.at)}
            </span>
            <span className="whitespace-pre-wrap break-all">{l.text}</span>
          </div>
        ))
      ) : (
        <p className="px-3 text-muted-foreground">
          {onlyErrors ? "Ошибок не видно." : "Лог пуст."}
        </p>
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

function DeployBody({
  target,
}: {
  target: Extract<LogTarget, { kind: "deploy" }>;
}) {
  const [debug, setDebug] = useState(false);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const nav = useBbNavigate();
  const q = useEwk<DeployLog>([
    "coolify",
    "deploy-log",
    target.uuid,
    "--lines",
    "2000",
    ...(debug ? ["--debug"] : []),
  ]);

  usePoll(q.reload, q.data?.running ? 5_000 : null);
  const errors = q.data?.lines.filter((l) => l.level === "error").length ?? 0;
  const url = q.data?.deployment.url ?? target.url;

  return (
    <>
      <div className="flex items-start justify-between gap-4 pr-8">
        <div className="min-w-0 space-y-1">
          <DialogTitle className="truncate">
            Лог деплоя · {target.title}
          </DialogTitle>
          <DialogDescription className="tabular-nums">
            {target.subtitle}
            {q.data?.running ? " · пишется" : ""}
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
        <Toggle on={onlyErrors} onClick={() => setOnlyErrors((x) => !x)}>
          Только ошибки{errors ? ` · ${errors}` : ""}
        </Toggle>
        <Toggle on={debug} onClick={() => setDebug((x) => !x)}>
          Debug
        </Toggle>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {q.loading && !q.data
            ? "загружаю…"
            : q.data && q.data.total > q.data.lines.length
              ? `последние ${q.data.lines.length} из ${q.data.total}`
              : ""}
        </span>
      </div>
      {q.error && !q.data ? (
        <Failure error={q.error} />
      ) : (
        <Lines lines={q.data?.lines ?? []} onlyErrors={onlyErrors} />
      )}
      {q.data && !debug && q.data.deployment.status === "failed" && !errors ? (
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

function AppBody({ apps }: { apps: LogApp[] }) {
  const [uuid, setUuid] = useState(apps[0]!.uuid);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const app = apps.find((a) => a.uuid === uuid) ?? apps[0]!;
  const q = useEwk<AppLog>(["coolify", "logs", app.uuid, "--lines", "500"]);

  usePoll(q.reload, 10_000);
  const errors = q.data?.lines.filter((l) => l.level === "error").length ?? 0;

  return (
    <>
      <div className="space-y-1 pr-8">
        <DialogTitle className="truncate">
          Лог приложения · {app.name}
        </DialogTitle>
        <DialogDescription>
          {[
            app.env,
            q.data?.app.status,
            "последние 500 строк, обновляется раз в 10 с",
          ]
            .filter(Boolean)
            .join(" · ")}
        </DialogDescription>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Toggle on={onlyErrors} onClick={() => setOnlyErrors((x) => !x)}>
          Только ошибки{errors ? ` · ${errors}` : ""}
        </Toggle>
        {apps.length > 1 ? <span className="mx-1 h-4 w-px bg-border" /> : null}
        {apps.length > 1
          ? apps.map((a) => (
              <Toggle
                key={a.uuid}
                on={a.uuid === app.uuid}
                onClick={() => setUuid(a.uuid)}
              >
                {a.env ?? a.name}
              </Toggle>
            ))
          : null}
      </div>
      {q.error && !q.data ? (
        <Failure error={q.error} />
      ) : (
        <Lines lines={q.data?.lines ?? []} onlyErrors={onlyErrors} />
      )}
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
      <DialogContent className="flex max-h-[92vh] w-[min(64rem,95vw)] max-w-none flex-col gap-3">
        {target?.kind === "deploy" ? (
          <DeployBody key={target.uuid} target={target} />
        ) : null}
        {target?.kind === "app" ? <AppBody apps={target.apps} /> : null}
      </DialogContent>
    </Dialog>
  );
}
