// Doctor: отклонения по уровням (ошибка, важно, совет) с пояснением и исправлением в один клик:
// автоматически (безопасная команда Hub), агентом (тред с готовым заданием) или вручную (текст + ссылка).
import { useEffect, useState } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { ErrorBox, LEVEL, Loading, Muted } from "./common";
import { errText, type DoctorCheck, type DoctorData, type DoctorItem, type FixAction, type Level } from "./data";
import { FolderSelect, folderForRepo, useBbProjects, useStartThread } from "./folders";

const SERVICE = { weeek: "Weeek", wiki: "Wiki", github: "GitHub", coolify: "Coolify" } as const;

const KIND_ICON: Record<FixAction["kind"], string> = {
  run: "Zap",
  agent: "Bot",
  manual: "Edit",
  details: "Eye",
};

function CopyBlock({ text, label = "Текст" }: { text: string; label?: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-1.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success("Скопировано"))}
        >
          <Icon name="Copy" /> Копировать
        </Button>
      </div>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs">{text}</pre>
    </div>
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3 text-sm">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">{i + 1}</span>
          <span className="pt-px">{s}</span>
        </li>
      ))}
    </ol>
  );
}

function ManualFix({ action }: { action: Extract<FixAction, { kind: "manual" }> }) {
  const nav = useBbNavigate();
  const [value, setValue] = useState(action.input?.value ?? "");
  const text = action.input ? action.input.template.replaceAll("{value}", value.trim() || "…") : action.text;
  const open = () => action.url && (nav.openUrl(action.url) ? undefined : window.open(action.url, "_blank", "noopener"));

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <DialogTitle>{action.title}</DialogTitle>
        <DialogDescription>Это делается вручную — пара шагов.</DialogDescription>
      </div>
      <Steps steps={action.steps} />
      {action.input ? (
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">{action.input.label}</span>
          <input
            list="ewk-fix-options"
            value={value}
            autoFocus
            onChange={(e) => setValue(e.target.value)}
            placeholder={action.input.placeholder}
            className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <datalist id="ewk-fix-options">
            {action.input.options.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
          <span className="block text-xs text-muted-foreground">
            Начните вводить — подскажем из {action.input.options.length} известных.
          </span>
        </label>
      ) : null}
      {text ? <CopyBlock text={text} label={action.input ? "Готовый текст" : "Текст"} /> : null}
      {action.url ? (
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          {text ? (
            <Button
              variant="outline"
              disabled={Boolean(action.input && !value.trim())}
              onClick={() =>
                void navigator.clipboard.writeText(text).then(() => {
                  toast.success("Скопировано — вставьте в Weeek");
                  open();
                })
              }
            >
              <Icon name="Copy" /> Скопировать и открыть
            </Button>
          ) : null}
          <Button onClick={open}>
            <Icon name="ExternalLink" /> {action.urlLabel ?? "Открыть"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function FixBody({ action, item, onDone }: { action: FixAction; item: DoctorItem; onDone: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const projects = useBbProjects();
  const { start, busy } = useStartThread();
  const [running, setRunning] = useState(false);
  const [prompt, setPrompt] = useState(action.kind === "agent" ? action.prompt : "");
  const [folder, setFolder] = useState<string | null>(null);
  const [output, setOutput] = useState<string | null>(null);

  // Папка для агента: репозиторий отклонения, иначе сохранённая папка проекта.
  useEffect(() => {
    if (action.kind !== "agent" || folder || !projects) return;
    const byRepo = action.repo ? folderForRepo(projects, action.repo) : null;

    if (byRepo) setFolder(byRepo);
    else if (item.projectId) {
      void rpc.call("links.get", { weeekProjectId: item.projectId }).then((r) => r.bbProjectId && setFolder(r.bbProjectId));
    }
  }, [action, folder, projects, item.projectId, rpc]);

  useEffect(() => {
    if (action.kind !== "details") return;
    rpc.call("ewk.run", { argv: action.argv }).then(
      (r) => setOutput((r.stdout || r.stderr).trim()),
      (e: unknown) => setOutput(errText(e)),
    );
  }, [action, rpc]);

  switch (action.kind) {
    case "run":
      return (
        <div className="space-y-4">
          <DialogTitle>{action.label}</DialogTitle>
          <DialogDescription>{action.confirm}</DialogDescription>
          <p className="font-mono text-xs text-muted-foreground">ewk {action.argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}</p>
          <div className="flex justify-end">
            <Button
              disabled={running}
              onClick={async () => {
                setRunning(true);

                try {
                  const r = await rpc.call("ewk.write", { argv: action.argv });

                  if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim());
                  toast.success(r.stdout.trim() || "Готово");
                  onDone();
                } catch (e) {
                  toast.error(errText(e));
                } finally {
                  setRunning(false);
                }
              }}
            >
              <Icon name="Check" /> {running ? "Выполняю…" : "Выполнить"}
            </Button>
          </div>
        </div>
      );
    case "agent":
      return (
        <div className="space-y-4">
          <DialogTitle>{action.label}</DialogTitle>
          <DialogDescription>
            Агент получит задание ниже и запустится в выбранной папке. Задание можно поправить. Перед изменениями в
            репозитории он покажет план, как обычно.
          </DialogDescription>
          <textarea
            aria-label="Задание агенту"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={8}
            className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <FolderSelect projects={projects} value={folder} onChange={setFolder} />
            <Button
              disabled={busy !== null || !prompt.trim()}
              onClick={async () => {
                const ok = await start("fix", {
                  bbProjectId: folder,
                  kind: "custom",
                  taskId: null,
                  title: `Исправить: ${item.repo ?? item.project ?? action.label}`,
                  prompt,
                });

                if (ok) onDone();
              }}
            >
              <Icon name="Play" /> {busy ? "Запускаю…" : "Запустить агента"}
            </Button>
          </div>
        </div>
      );
    case "manual":
      return <ManualFix action={action} />;
    case "details":
      return (
        <div className="space-y-4">
          <DialogTitle>{action.label}</DialogTitle>
          <DialogDescription className="font-mono text-xs">ewk {action.argv.join(" ")}</DialogDescription>
          {output === null ? <Loading what="подробности" /> : <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap text-xs">{output}</pre>}
        </div>
      );
  }
}

export function FixDialog({
  fix,
  onClose,
  onDone,
}: {
  fix: { action: FixAction; item: DoctorItem } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Dialog open={fix !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[min(44rem,95vw)] max-w-none overflow-y-auto">
        {fix ? (
          <FixBody
            action={fix.action}
            item={fix.item}
            onDone={() => {
              onClose();
              onDone();
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CheckBlock({
  check,
  onFix,
  defaultOpen,
  onOpenProject,
}: {
  check: DoctorCheck;
  onFix: (action: FixAction, item: DoctorItem) => void;
  defaultOpen: boolean;
  onOpenProject?: (id: number) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [all, setAll] = useState(false);
  const shown = all ? check.items : check.items.slice(0, 20);
  const lv = LEVEL[check.level];

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-3 text-left hover:bg-state-hover"
        onClick={() => setOpen(!open)}
      >
        <Icon name={lv.icon} className={cn("size-4 shrink-0", lv.iconClass)} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium">{check.title}</span>
            <span className="text-xs text-muted-foreground">
              {SERVICE[check.service]} · {check.count}
            </span>
          </div>
        </div>
        <Icon name={open ? "ChevronDown" : "ChevronRight"} className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open ? <p className="border-t border-border px-3 py-2 pl-10 text-xs text-muted-foreground">{check.hint}</p> : null}
      {open ? (
        <ul className="divide-y divide-border border-t border-border">
          {shown.map((i, n) => {
            const label = i.projectId && onOpenProject && i.project && !i.text.includes(i.project) ? `${i.project}: ${i.text}` : i.text;

            return (
              <li key={n} className="group flex min-h-10 items-center gap-3 px-3 py-1.5 pl-10 text-sm hover:bg-state-hover">
                {i.projectId && onOpenProject ? (
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left hover:underline"
                    title="Открыть проект"
                    onClick={() => onOpenProject(i.projectId!)}
                  >
                    {label}
                  </button>
                ) : (
                  <span className="min-w-0 flex-1 truncate" title={label}>
                    {label}
                  </span>
                )}
                <span className="flex shrink-0 flex-wrap justify-end gap-1 md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                  {(i.actions ?? []).map((a, k) => (
                    <Button key={k} size="sm" variant={k === 0 ? "outline" : "ghost"} onClick={() => onFix(a, i)}>
                      <Icon name={KIND_ICON[a.kind]} /> {a.label}
                    </Button>
                  ))}
                </span>
              </li>
            );
          })}
          {check.items.length > shown.length ? (
            <li className="px-3 py-2 pl-10">
              <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
                Показать ещё {check.items.length - shown.length}
              </Button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

/** Список проверок с фильтром по уровню. */
export function DoctorList({
  data,
  loading,
  error,
  reload,
  onOpenProject,
  compact,
}: {
  data?: DoctorData;
  loading: boolean;
  error?: string;
  reload: () => void;
  onOpenProject?: (id: number) => void;
  compact?: boolean;
}) {
  const [level, setLevel] = useState<Level | "all">("all");
  const [fix, setFix] = useState<{ action: FixAction; item: DoctorItem } | null>(null);

  if (loading && !data) return <Loading what="проверку" />;
  if (error) return <ErrorBox text={error} />;
  if (!data) return null;

  const count = (l: Level) => data.checks.filter((c) => c.level === l).reduce((s, c) => s + c.count, 0);
  const checks = data.checks.filter((c) => level === "all" || c.level === level);
  const filters: Array<{ id: Level | "all"; label: string; n: number; icon?: string; iconClass?: string }> = [
    { id: "all", label: "Все", n: data.checks.reduce((s, c) => s + c.count, 0) },
    ...(["error", "warning", "info"] as const).map((l) => ({
      id: l,
      label: LEVEL[l].plural,
      n: count(l),
      icon: LEVEL[l].icon,
      iconClass: LEVEL[l].iconClass,
    })),
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          size="sm"
          value={level}
          onValueChange={(v) => v && setLevel(v as typeof level)}
          aria-label="Важность"
          className="rounded-lg border border-border p-0.5"
        >
          {filters.map((f) => (
            <ToggleGroupItem key={f.id} value={f.id} className="h-7 gap-1.5 px-2.5 text-[13px]">
              {f.icon ? <Icon name={f.icon} className={cn("size-3.5", f.iconClass)} aria-hidden /> : null}
              {f.label}
              <span className="text-xs tabular-nums text-muted-foreground">{f.n}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={reload} disabled={loading} aria-label="Обновить">
          <Icon name="ArrowReloadHorizontal" />
        </Button>
      </div>
      {!checks.length ? <Muted className="rounded-lg border border-border">Отклонений нет.</Muted> : null}
      {checks.map((c) => (
        <CheckBlock
          key={`${c.service}:${c.code}`}
          check={c}
          defaultOpen={Boolean(compact) || (c.level !== "info" && checks.length <= 6)}
          onFix={(action, item) => setFix({ action, item })}
          onOpenProject={onOpenProject}
        />
      ))}
      {data.notes.length ? <p className="text-xs text-muted-foreground">{data.notes.join(" ")}</p> : null}
      <FixDialog fix={fix} onClose={() => setFix(null)} onDone={reload} />
    </div>
  );
}
