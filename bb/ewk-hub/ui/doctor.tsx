// Doctor: отклонения по уровням (ошибка, важно, совет) с пояснением и исправлением в один клик:
// автоматически (безопасная команда Hub), агентом (тред с готовым заданием) или вручную (текст + ссылка).
import { useEffect, useState } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { ErrorBox, LEVEL, LevelPill, Loading, Muted } from "./common";
import { errText, type DoctorCheck, type DoctorData, type DoctorItem, type FixAction, type Level } from "./data";
import { FolderSelect, folderForRepo, useBbProjects, useStartThread } from "./folders";

const SERVICE = { weeek: "Weeek", wiki: "Wiki", github: "GitHub" } as const;

const KIND_ICON: Record<FixAction["kind"], string> = {
  run: "Zap",
  agent: "Bot",
  manual: "Edit",
  details: "Eye",
};

function CopyBlock({ text }: { text: string }) {
  return (
    <div className="relative">
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 pr-20 font-mono text-xs">
        {text}
      </pre>
      <Button
        size="sm"
        variant="outline"
        className="absolute right-2 top-2"
        onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success("Скопировано"))}
      >
        <Icon name="Copy" /> Копировать
      </Button>
    </div>
  );
}

function FixBody({ action, item, onDone }: { action: FixAction; item: DoctorItem; onDone: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const nav = useBbNavigate();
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
      return (
        <div className="space-y-4">
          <DialogTitle>{action.title}</DialogTitle>
          <DialogDescription>Это нужно сделать вручную — Hub не может изменить это сам.</DialogDescription>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            {action.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          {action.text ? <CopyBlock text={action.text} /> : null}
          {action.url ? (
            <div className="flex justify-end">
              <Button onClick={() => (nav.openUrl(action.url!) ? undefined : window.open(action.url, "_blank", "noopener"))}>
                <Icon name="ExternalLink" /> {action.urlLabel ?? "Открыть"}
              </Button>
            </div>
          ) : null}
        </div>
      );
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

  return (
    <div className="rounded-lg border border-border bg-card">
      <button type="button" className="flex w-full items-start gap-3 p-3 text-left" onClick={() => setOpen(!open)}>
        <Icon name={open ? "ChevronDown" : "ChevronRight"} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{check.title}</span>
            <span className="text-xs text-muted-foreground">
              {SERVICE[check.service]} · {check.count}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{check.hint}</p>
        </div>
      </button>
      {open ? (
        <ul className="divide-y divide-border border-t border-border">
          {shown.map((i, n) => (
            <li key={n} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1">
                {i.projectId && onOpenProject && i.project && !i.text.includes(i.project) ? (
                  <button type="button" className="mr-1 text-muted-foreground hover:underline" onClick={() => onOpenProject(i.projectId!)}>
                    {i.project}:
                  </button>
                ) : null}
                {i.projectId && onOpenProject && i.project && i.text.includes(i.project) ? (
                  <button type="button" className="text-left hover:underline" onClick={() => onOpenProject(i.projectId!)}>
                    {i.text}
                  </button>
                ) : (
                  i.text
                )}
              </span>
              <span className="flex flex-wrap gap-1">
                {(i.actions ?? []).map((a, k) => (
                  <Button key={k} size="sm" variant={a.kind === "run" ? "secondary" : "ghost"} onClick={() => onFix(a, i)}>
                    <Icon name={KIND_ICON[a.kind]} /> {a.label}
                  </Button>
                ))}
              </span>
            </li>
          ))}
          {check.items.length > shown.length ? (
            <li className="px-3 py-2">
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

  const counts = (["error", "warning", "info"] as const).map((l) => ({
    level: l,
    n: data.checks.filter((c) => c.level === l).reduce((s, c) => s + c.count, 0),
  }));
  const checks = data.checks.filter((c) => level === "all" || c.level === level);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {counts.map(({ level: l, n }) => (
          <button
            key={l}
            type="button"
            onClick={() => setLevel(level === l ? "all" : l)}
            className={cn("rounded-md", level === l && "ring-1 ring-ring")}
            title={level === l ? "Показать все" : `Только «${LEVEL[l].label}»`}
          >
            <LevelPill level={l} count={n} />
          </button>
        ))}
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={reload} disabled={loading} aria-label="Обновить">
          <Icon name="ArrowReloadHorizontal" />
        </Button>
      </div>
      {!checks.length ? <Muted className="rounded-lg border border-border">Отклонений нет.</Muted> : null}
      {(["error", "warning", "info"] as const).map((l) => {
        const group = checks.filter((c) => c.level === l);

        if (!group.length) return null;

        return (
          <div key={l} className="space-y-2">
            {!compact ? <LevelPill level={l} /> : null}
            {group.map((c) => (
              <CheckBlock
                key={`${c.service}:${c.code}`}
                check={c}
                defaultOpen={l !== "info" || Boolean(compact)}
                onFix={(action, item) => setFix({ action, item })}
                onOpenProject={onOpenProject}
              />
            ))}
          </div>
        );
      })}
      {data.notes.length ? <p className="text-xs text-muted-foreground">{data.notes.join(" ")}</p> : null}
      <FixDialog fix={fix} onClose={() => setFix(null)} onDone={reload} />
    </div>
  );
}
