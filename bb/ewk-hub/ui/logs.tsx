// Логи Coolify в окне: лог деплоя (по клику на деплой в Info) и логи контейнеров — приложение и его сервисы
// docker compose, отдельные базы, сервисы Coolify — в любом связанном окружении (стейдж, прод). Как в Coolify:
// у деплоя по умолчанию обычный лог, «Debug» добавляет команды и вывод сборки.
// Данные — «deployment logs» и «resource logs» из Hub: секреты уже замаскированы, в плагине ничего не хранится.
// Компоненты — из реестра bb (Dialog, ResourceToolbar, ToggleGroup, Select, ScrollArea, Skeleton).
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { DelayedLoading } from "@/components/ui/delayed-loading";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import {
  ResourceControlButton,
  ResourceToolbar,
} from "@/components/ui/resource/toolbar";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SIDEBAR_ROW_BASE_CLASS } from "@/components/ui/sidebar-row-classes";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useEwk } from "./data";
import { statusRu } from "./servers";

interface LogLine {
  at: string | null;
  level?: "error" | "warning" | null;
  text: string;
  debug?: boolean;
  command?: boolean;
  /** Без --full: повтор подряд столько раз и сколько символов обрезано. Окно просит --full — их нет. */
  count?: number;
  cut?: number;
}

interface DeployLog {
  deployment: { uuid: string; status: string; url: string | null };
  app: { uuid: string };
  running: boolean;
  /** Упавший деплой: причина. С --errors Hub отдаёт только её — в cause.lines, а lines пустые. */
  cause?: { visible: boolean; lines: string[]; step?: string | null; code?: number | null } | null;
  total: number;
  lines: LogLine[];
}

type Kind = "application" | "database" | "service";

/** Ресурс в окружении; status — ключ Hub: running, unhealthy, exited… */
interface Res {
  uuid: string;
  name: string;
  kind: Kind;
  detail: string | null;
  status: string;
  env?: "prod" | "stage";
}

/** Окружение по Hub: environment — production или stage, env — prod или stage. */
interface Env {
  project: string | null;
  environment: string | null;
  env?: "prod" | "stage";
  prod: boolean;
  current: boolean;
  resources: Res[];
}

/** Остановленный контейнер: stopped, без сервисов и окружений. */
interface ResourceLog {
  resource: Res & { project: string | null; environment: string | null };
  service?: string | null;
  services?: string[];
  environments?: Env[];
  stopped?: boolean;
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

const LINES = 500;

// Сегменты одной группы — вплотную, как переключатель, чтобы соседние группы не сливались.
const JOINED = "gap-0";
const SEGMENT =
  "-ml-px rounded-none first:ml-0 first:rounded-l-md last:rounded-r-md";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });

const envKey = (e: { project: string | null; environment: string | null }) =>
  `${e.project ?? ""} / ${e.environment ?? ""}`;

const envLabel = (e: Env, many: boolean) =>
  `${many ? `${e.project ?? "—"} · ` : ""}${e.env === "prod" || e.prod ? "прод" : (e.env ?? e.environment ?? "—")}`;

/** Перечитывать раз в ms; null — не перечитывать (пауза, деплой закончился). */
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

const byText = (lines: LogLine[], q: string) => {
  const s = q.trim().toLowerCase();

  return s ? lines.filter((l) => l.text.toLowerCase().includes(s)) : lines;
};

/** Лог: время, разделитель при смене дня, ошибки красным. Держится внизу, пока человек не отмотал выше. */
function LogView({
  lines,
  loading,
  error,
  empty,
  onFollow,
}: {
  lines: LogLine[];
  loading: boolean;
  error?: string;
  empty: string;
  onFollow?: (follow: boolean) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    const el = viewport.current;

    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  let lastDay = "";

  return (
    <ScrollArea
      className="h-[min(60vh,36rem)] min-w-0 rounded-md border border-border bg-background"
      viewportRef={viewport}
      viewportProps={{
        onScroll: (e) => {
          const el = e.currentTarget;
          const atBottom =
            el.scrollHeight - el.scrollTop - el.clientHeight < 40;

          if (atBottom !== follow.current) {
            follow.current = atBottom;
            onFollow?.(atBottom);
          }
        },
      }}
    >
      <div className="py-2 font-mono text-[11.5px] leading-[1.6] selection:bg-primary/20">
        {error ? (
          <p className="px-3 font-sans text-sm text-muted-foreground">
            {error}
          </p>
        ) : loading && !lines.length ? (
          <DelayedLoading>
            <div
              role="status"
              aria-label="Загружаю лог"
              className="space-y-2.5 px-3 py-2"
            >
              {[72, 48, 64, 56, 80, 40, 60].map((w, i) => (
                <Skeleton
                  key={i}
                  aria-hidden
                  className="h-3"
                  style={{ width: `${w}%` }}
                />
              ))}
            </div>
          </DelayedLoading>
        ) : lines.length ? (
          lines.map((l, i) => {
            const d = l.at ? day(l.at) : "";
            const sep = d && lastDay && d !== lastDay;

            if (d) lastDay = d;

            return (
              <div key={i}>
                {sep ? (
                  <div className="my-1.5 px-3 font-sans text-[11px] text-muted-foreground">
                    {d}
                  </div>
                ) : null}
                <div
                  className={cn(
                    "grid grid-cols-[4.5rem_1fr] gap-3 px-3",
                    l.level === "error" &&
                      "bg-destructive/[0.06] text-destructive",
                    l.level === "warning" &&
                      "text-amber-700 dark:text-amber-400",
                    l.debug && !l.level && "text-muted-foreground",
                    l.command && "mt-1.5 font-medium",
                  )}
                >
                  <span className="select-none tabular-nums text-muted-foreground/70">
                    {l.at ? time(l.at) : ""}
                  </span>
                  <span
                    className={cn(
                      "whitespace-pre-wrap break-all",
                      l.text === "…" && !l.at && "text-muted-foreground",
                    )}
                  >
                    {l.text}
                  </span>
                </div>
              </div>
            );
          })
        ) : (
          <p className="px-3 font-sans text-sm text-muted-foreground">
            {empty}
          </p>
        )}
      </div>
    </ScrollArea>
  );
}

function CopyLines({ lines }: { lines: LogLine[] }) {
  return (
    <ResourceControlButton
      label="Копировать видимые строки"
      icon="Copy"
      disabled={!lines.length}
      onClick={() =>
        void navigator.clipboard
          .writeText(
            lines
              .map((l) => `${l.at ? `${time(l.at)} ` : ""}${l.text}`)
              .join("\n"),
          )
          .then(
            () => toast.success(`Скопировано строк: ${lines.length}`),
            () => toast.error("Не удалось скопировать"),
          )
      }
    />
  );
}

function Segments<T extends string>({
  label,
  value,
  onChange,
  items,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  items: Array<[T, string]>;
}) {
  return (
    <ToggleGroup
      className={JOINED}
      type="single"
      size="sm"
      variant="outline"
      aria-label={label}
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
    >
      {items.map(([v, text]) => (
        <ToggleGroupItem
          key={v}
          value={v}
          className={cn(SEGMENT, "h-8 px-2.5 text-xs")}
        >
          {text}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function OpenCoolify({ url }: { url: string | null | undefined }) {
  const nav = useBbNavigate();

  if (!url) return null;

  return (
    <Button
      size="sm"
      variant="ghost"
      className="shrink-0 gap-1.5 text-muted-foreground"
      onClick={() =>
        void (nav.openUrl(url) || window.open(url, "_blank", "noopener"))
      }
    >
      <Icon name="ExternalLink" className="size-3.5" />
      Coolify
    </Button>
  );
}

function DeployBody({
  target,
  onApp,
}: {
  target: Extract<LogTarget, { kind: "deploy" }>;
  onApp: (uuid: string) => void;
}) {
  const [mode, setMode] = useState<"normal" | "debug">("normal");
  const [only, setOnly] = useState<"all" | "errors">("all");
  const [q, setQ] = useState("");

  const log = useEwk<DeployLog>([
    "deployment",
    "logs",
    target.uuid,
    "--limit",
    "2000",
    // Строки как есть: без свёртки повторов и обрезки длинных строк.
    "--full",
    ...(mode === "debug" ? ["--debug"] : []),
    ...(only === "errors" ? ["--errors"] : []),
  ]);

  usePoll(log.reload, log.data?.running ? 5_000 : null);
  const d = log.data;
  // «Ошибки» у упавшего деплоя — причина из Hub (cause.lines), а не все строки со словом error.
  const cause = only === "errors" && d?.cause ? d.cause : null;

  const lines = byText(
    cause && !d?.lines.length
      ? cause.lines.map((text): LogLine => ({ at: null, level: "error", text }))
      : (d?.lines ?? []),
    q,
  );

  const hiddenCause =
    d &&
    mode === "normal" &&
    only === "all" &&
    d.deployment.status === "failed" &&
    !d.lines.some((l) => l.level === "error");

  return (
    <>
      <header className="flex items-start gap-3 pr-8">
        <div className="min-w-0 flex-1 space-y-1">
          <DialogTitle className="truncate">
            Лог деплоя · {target.title}
          </DialogTitle>
          <DialogDescription className="truncate tabular-nums">
            {target.subtitle}
          </DialogDescription>
        </div>
        <OpenCoolify url={d?.deployment.url ?? target.url} />
      </header>
      <ResourceToolbar
        searchValue={q}
        onSearchChange={setQ}
        searchPlaceholder="Найти в логе"
        searchLabel="Поиск по логу"
        controls={
          <>
            <Segments
              label="Какой лог"
              value={mode}
              onChange={setMode}
              items={[
                ["normal", "Обычный"],
                ["debug", "Debug"],
              ]}
            />
            <Segments
              label="Строки"
              value={only}
              onChange={setOnly}
              items={[
                ["all", "Все"],
                ["errors", "Ошибки"],
              ]}
            />
          </>
        }
        action={
          <div className="flex items-center gap-1">
            {d ? (
              <ResourceControlButton
                label="Логи работающего приложения"
                text="Логи приложения"
                onClick={() => onApp(d.app.uuid)}
              />
            ) : null}
            <CopyLines lines={lines} />
          </div>
        }
      />
      <LogView
        lines={lines}
        loading={!d}
        error={log.error && !d ? log.error : undefined}
        empty={
          q
            ? "Ничего не нашлось."
            : cause
              ? `Причина в логе не видна${cause.step ? `: упал шаг ${cause.step}, код ${cause.code ?? "?"}` : ""}. Посмотрите Debug.`
              : only === "errors"
                ? "Ошибок нет."
                : "Лог пуст."
        }
      />
      <footer className="flex min-h-5 items-center gap-2 text-xs text-muted-foreground tabular-nums">
        {hiddenCause ? (
          <span>
            В обычном логе ошибки не видно —{" "}
            <button
              type="button"
              className="text-foreground underline underline-offset-2"
              onClick={() => setMode("debug")}
            >
              включите Debug
            </button>
          </span>
        ) : d ? (
          <span>
            {d.running ? "пишется, обновляется раз в 5 с · " : ""}
            {q || only === "errors"
              ? `${lines.length} из ${d.total} строк`
              : d.lines.length < d.total
                ? `последние ${d.lines.length} из ${d.total} строк`
                : `${d.total} строк`}
          </span>
        ) : null}
      </footer>
    </>
  );
}

/** В другом окружении — тот же по смыслу ресурс: то же имя, имя с той же основой, иначе первое приложение. */
function counterpart(from: Res | undefined, env: Env): Res | undefined {
  const same = env.resources.filter(
    (r) => r.kind === (from?.kind ?? "application"),
  );
  const base =
    from?.name
      .toLowerCase()
      .replace(/[-_.]?(stage|staging|dev|prod|production)$/, "") ?? "";

  return (
    same.find((r) => r.name === from?.name) ??
    same.find((r) => base && r.name.toLowerCase().startsWith(base)) ??
    env.resources.find((r) => r.kind === "application") ??
    env.resources[0]
  );
}

const GROUPS: Array<[Kind, string]> = [
  ["application", "Приложения"],
  ["database", "Базы"],
  ["service", "Сервисы"],
];

const dot = (s: string) =>
  /^running/.test(s) && !/unhealthy/.test(s)
    ? "bg-emerald-500"
    : /^(exited|stopped)/.test(s)
      ? "bg-muted-foreground/40"
      : "bg-amber-500";

const ROW = cn(
  SIDEBAR_ROW_BASE_CLASS,
  "h-7 min-w-0 px-2 text-left text-[13px] hover:bg-state-hover",
);

function ResourceList({
  env,
  pick,
  current,
  onPick,
}: {
  env: Env | undefined;
  pick: { uuid: string; service?: string };
  current: ResourceLog | null;
  onPick: (p: { uuid: string; service?: string }) => void;
}) {
  if (!env) {
    return (
      <DelayedLoading>
        <div
          role="status"
          aria-label="Загружаю ресурсы"
          className="space-y-3 px-2 py-2"
        >
          {[70, 55, 62].map((w, i) => (
            <Skeleton
              key={i}
              aria-hidden
              className="h-3"
              style={{ width: `${w}%` }}
            />
          ))}
        </div>
      </DelayedLoading>
    );
  }

  return (
    <ScrollArea className="h-[min(64vh,39rem)]">
      <nav aria-label="Ресурсы окружения" className="space-y-3 pr-2">
        {GROUPS.map(([kind, label]) => {
          const items = env.resources.filter((r) => r.kind === kind);

          if (!items.length) return null;

          return (
            <section key={kind} className="space-y-px">
              <h3 className="px-2 pb-1 text-xs text-muted-foreground">
                {label}
              </h3>
              {items.map((r) => {
                const on = r.uuid === pick.uuid;
                const services =
                  on && current?.resource.uuid === r.uuid
                    ? (current.services ?? [])
                    : [];
                const service = pick.service ?? current?.service ?? null;
                const selected = on && services.length < 2;

                return (
                  <div key={r.uuid}>
                    <button
                      type="button"
                      onClick={() => onPick({ uuid: r.uuid })}
                      title={statusRu(r.status)}
                      aria-current={selected ? "true" : undefined}
                      className={cn(
                        ROW,
                        selected && "bg-state-active font-medium",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          dot(r.status),
                        )}
                      />
                      <span className="truncate">{r.name}</span>
                    </button>
                    {services.length > 1 ? (
                      <div className="space-y-px py-px">
                        {services.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => onPick({ uuid: r.uuid, service: s })}
                            aria-current={service === s ? "true" : undefined}
                            className={cn(
                              ROW,
                              "pl-[1.375rem] text-muted-foreground",
                              service === s &&
                                "bg-state-active font-medium text-foreground",
                            )}
                          >
                            <span className="truncate">{s}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </section>
          );
        })}
      </nav>
    </ScrollArea>
  );
}

function EnvSwitch({
  envs,
  value,
  onChange,
}: {
  envs: Env[];
  value: string;
  onChange: (key: string) => void;
}) {
  const many = new Set(envs.map((e) => e.project)).size > 1;

  if (envs.length <= 3) {
    return (
      <ToggleGroup
        className={JOINED}
        type="single"
        size="sm"
        variant="outline"
        aria-label="Окружение"
        value={value}
        onValueChange={(v) => v && onChange(v)}
      >
        {envs.map((e) => (
          <ToggleGroupItem
            key={envKey(e)}
            value={envKey(e)}
            className={cn(SEGMENT, "h-7 gap-1.5 px-2.5 text-xs")}
          >
            {envLabel(e, many)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    );
  }

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label="Окружение"
        className="h-7 w-auto min-w-40 gap-2 text-xs"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {envs.map((e) => (
          <SelectItem key={envKey(e)} value={envKey(e)}>
            {envLabel(e, true)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ResourceBody({ start }: { start: string }) {
  const [pick, setPick] = useState<{ uuid: string; service?: string }>({
    uuid: start,
  });
  const [only, setOnly] = useState<"all" | "errors">("all");
  const [q, setQ] = useState("");
  const [paused, setPaused] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);
  // Окружения — из первого ответа: список слева не прыгает при переключении.
  const [envs, setEnvs] = useState<Env[] | null>(null);

  const log = useEwk<ResourceLog>([
    "resource",
    "logs",
    pick.uuid,
    "--limit",
    String(LINES),
    "--full",
    ...(pick.service ? ["--service", pick.service] : []),
    ...(only === "errors" ? ["--errors"] : []),
  ]);

  usePoll(log.reload, paused ? null : 10_000);
  const d = log.data;
  const current = d && d.resource.uuid === pick.uuid ? d : null;

  useEffect(() => {
    if (!d) return;
    setUpdated(new Date());
    // У остановленного контейнера Hub окружений не даёт — ждём ответ по работающему.
    setEnvs((x) => x ?? d.environments ?? null);
  }, [d]);

  const env = envs?.find((e) => e.resources.some((r) => r.uuid === pick.uuid));
  const lines = current ? byText(current.lines, q) : [];

  const switchEnv = (key: string) => {
    const to = envs?.find((e) => envKey(e) === key);
    const next =
      to &&
      counterpart(
        env?.resources.find((r) => r.uuid === pick.uuid),
        to,
      );

    if (next) setPick({ uuid: next.uuid });
  };

  return (
    <>
      <header className="flex items-center gap-3 pr-8">
        <DialogTitle className="shrink-0">Логи</DialogTitle>
        {envs && envs.length > 1 && env ? (
          <EnvSwitch envs={envs} value={envKey(env)} onChange={switchEnv} />
        ) : env ? (
          <span className="text-sm text-muted-foreground">
            {envLabel(env, true)}
          </span>
        ) : null}
        <DialogDescription className="sr-only">
          Логи контейнеров окружения Coolify
        </DialogDescription>
      </header>
      <div className="grid min-h-0 grid-cols-[12rem_1fr] gap-4">
        <ResourceList
          env={env}
          pick={pick}
          current={current}
          onPick={setPick}
        />
        <div className="flex min-w-0 flex-col gap-2">
          <ResourceToolbar
            searchValue={q}
            onSearchChange={setQ}
            searchPlaceholder="Найти в логе"
            searchLabel="Поиск по логу"
            controls={
              <Segments
                label="Строки"
                value={only}
                onChange={setOnly}
                items={[
                  ["all", "Все"],
                  ["errors", "Ошибки"],
                ]}
              />
            }
            action={
              <div className="flex items-center gap-1">
                <ResourceControlButton
                  label={
                    paused ? "Обновлять раз в 10 с" : "Остановить обновление"
                  }
                  text={paused ? "Обновлять" : "Пауза"}
                  active={paused}
                  onClick={() => setPaused((x) => !x)}
                />
                <CopyLines lines={lines} />
              </div>
            }
          />
          <LogView
            lines={lines}
            loading={!current}
            error={log.error && !current ? log.error : undefined}
            empty={
              q
                ? "Ничего не нашлось."
                : current?.stopped
                  ? "Контейнер остановлен."
                  : only === "errors"
                    ? "Ошибок нет."
                    : "Лог пуст: контейнер ничего не писал."
            }
            onFollow={(follow) => !follow && setPaused(true)}
          />
          <footer className="flex min-h-5 items-center gap-2 text-xs text-muted-foreground tabular-nums">
            {current ? (
              <span>
                {[
                  current.service ?? current.resource.name,
                  statusRu(current.resource.status),
                  q || only === "errors"
                    ? `${lines.length} из ${current.total} строк`
                    : `${current.total} строк`,
                  paused
                    ? "обновление на паузе"
                    : updated
                      ? `обновлено ${updated.toLocaleTimeString("ru-RU")}`
                      : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            ) : null}
          </footer>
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
  // Из лога деплоя можно перейти к логам приложения — в том же окне.
  const [over, setOver] = useState<LogTarget | null>(null);
  const shown = over ?? target;

  useEffect(() => setOver(null), [target]);

  return (
    <Dialog open={shown !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="flex max-h-[92vh] w-[min(72rem,96vw)] max-w-none flex-col gap-3"
        // Фокус — в поиск, а не на первую кнопку окна.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement | null)
            ?.querySelector<HTMLInputElement>("input")
            ?.focus();
        }}
      >
        {shown?.kind === "deploy" ? (
          <DeployBody
            key={shown.uuid}
            target={shown}
            onApp={(uuid) => setOver({ kind: "resource", uuid })}
          />
        ) : null}
        {shown?.kind === "resource" ? (
          <ResourceBody key={shown.uuid} start={shown.uuid} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
