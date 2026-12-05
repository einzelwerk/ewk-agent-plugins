// Запуск агента по задаче: встроенный композер bb (папка, модель, окружение — как в обычном треде)
// с готовым заданием и задачей в контексте. Если папки с кодом проекта нет — склонировать репозиторий.
import { useState } from "react";
import { experimental_NewThreadComposer as NewThreadComposer, useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { rpcContract, type ThreadKind } from "../contract";
import { threadPrompt } from "../prompts";
import { errText } from "./data";
import { useFolder } from "./folders";

export const AGENT_ACTIONS = [
  { kind: "take", label: "Взять в работу", icon: "Play", hint: "разберётся в задаче и коде, предложит план" },
  { kind: "estimate", label: "Оценить", icon: "Clock", hint: "оценка по похожим задачам и коду → wiki + комментарий" },
  { kind: "spec", label: "Написать ТЗ", icon: "FileText", hint: "ТЗ в wiki и ссылка в задаче" },
] as const;

type Kind = (typeof AGENT_ACTIONS)[number]["kind"];

/** Клонировать репозиторий проекта в папку и сделать её проектом bb. */
function CloneOffer({
  repos,
  weeekProjectId,
  onDone,
}: {
  repos: string[];
  weeekProjectId: number | null;
  onDone: (bbProjectId: string) => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [busy, setBusy] = useState<string | null>(null);

  if (!repos.length) {
    return (
      <p className="text-xs text-muted-foreground">
        У проекта нет связанного репозитория — выберите папку в строке под полем ввода или работайте без проекта.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border px-3 py-2 text-sm">
      <Icon name="GitBranch" className="size-4 text-muted-foreground" />
      <span className="text-muted-foreground">Папки с кодом проекта ещё нет.</span>
      {repos.slice(0, 3).map((r) => (
        <Button
          key={r}
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={async () => {
            setBusy(r);

            try {
              const res = await rpc.call("folders.clone", { repo: r, weeekProjectId });

              toast.success(res.cloned ? `Склонировано в ${res.path}` : `Папка ${res.path} добавлена в bb`);
              onDone(res.bbProjectId);
            } catch (e) {
              toast.error(errText(e));
            } finally {
              setBusy(null);
            }
          }}
        >
          <Icon name={busy === r ? "Clock" : "FolderPlus"} /> {busy === r ? "Клонирую…" : `Склонировать ${r}`}
        </Button>
      ))}
    </div>
  );
}

export function AgentLauncher({
  task,
  repos,
}: {
  task: { id: number; title: string; projectId: number | null; projectName: string | null };
  repos: string[];
}) {
  const rpc = useRpc<typeof rpcContract>();
  const nav = useBbNavigate();
  const { folder, set } = useFolder(task.projectId, repos, task.projectName ?? "");
  const [kind, setKind] = useState<Kind | null>(null);
  const [cloned, setCloned] = useState<string | null>(null);
  const target = cloned ?? folder;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {AGENT_ACTIONS.map((a) => (
          <button
            key={a.kind}
            type="button"
            onClick={() => setKind(kind === a.kind ? null : a.kind)}
            className={cn(
              "group flex min-w-44 flex-1 items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors",
              kind === a.kind ? "border-ring bg-state-active" : "border-border hover:bg-state-hover",
            )}
          >
            <Icon name={a.icon} className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{a.label}</span>
              <span className="block text-xs text-muted-foreground">{a.hint}</span>
            </span>
          </button>
        ))}
      </div>

      {kind ? (
        <div className="space-y-2">
          {!target ? (
            <CloneOffer
              repos={repos}
              weeekProjectId={task.projectId}
              onDone={(id) => {
                setCloned(id);
              }}
            />
          ) : null}
          <div className="rounded-lg border border-border bg-card">
            <NewThreadComposer
              key={`${kind}:${target ?? ""}`}
              layout="document"
              defaultProjectId={target ?? undefined}
              draftKey={`ewk-task-${task.id}-${kind}`}
              focusRequest={1}
              initialPrompt={[
                `${threadPrompt(kind, task.id, task.title)}\n\n`,
                { provider: "weeek", id: String(task.id), label: `#${task.id} ${task.title}`.slice(0, 80) },
                " ",
              ]}
              onSubmit={async (request) => {
                const { threadId } = await rpc.call("thread.spawn", {
                  request: request as unknown as Record<string, unknown>,
                  kind: kind as ThreadKind,
                  taskId: task.id,
                  title: task.title,
                });

                if (task.projectId && request.projectId && request.projectId !== folder) void set(request.projectId);
                nav.toThread(threadId);
              }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Задание можно поправить. Папка, модель и окружение — в строке под полем; задача #{task.id} уйдёт агенту
            карточкой с комментариями.
          </p>
        </div>
      ) : null}
    </div>
  );
}
