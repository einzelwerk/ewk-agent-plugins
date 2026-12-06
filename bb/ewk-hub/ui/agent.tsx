// Запуск агента по задаче: встроенный композер bb (папка, модель, окружение — как в обычном треде)
// с готовым заданием и задачей в контексте. Если папки с кодом проекта нет — склонировать репозиторий.
import { useState } from "react";
import { experimental_NewThreadComposer as NewThreadComposer, useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { rpcContract, type ThreadKind } from "../contract";
import { threadPrompt } from "../prompts";
import { errText } from "./data";
import { useFolder } from "./folders";

export const AGENT_ACTIONS = [
  { kind: "take", label: "Взять в работу", icon: "Play", hint: "разберётся в задаче и коде, предложит план" },
  { kind: "estimate", label: "Оценить", icon: "Clock", hint: "оценка по похожим задачам и коду → wiki + комментарий" },
  { kind: "spec", label: "Написать ТЗ", icon: "FileText", hint: "ТЗ в wiki и ссылка в задаче" },
] as const;

export type Kind = (typeof AGENT_ACTIONS)[number]["kind"];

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
        Репозиторий не привязан — папку можно выбрать под полем ввода.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border px-3 py-2 text-sm">
      <Icon name="GitBranch" className="size-4 text-muted-foreground" />
      <span className="text-muted-foreground">Кода проекта нет на компьютере.</span>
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

/** Кнопка «Агент» в шапке: одно меню вместо трёх карточек. */
export function AgentMenu({ onPick }: { onPick: (kind: Kind) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline">
          <Icon name="Bot" /> Агент <Icon name="ChevronDown" className="!size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {AGENT_ACTIONS.map((a) => (
          <DropdownMenuItem key={a.kind} onSelect={() => onPick(a.kind)} className="gap-2.5">
            <Icon name={a.icon} className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            {a.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Короткий хеш текста — для ключа черновика. */
function hashText(s: string): string {
  let h = 0;

  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;

  return (h >>> 0).toString(36);
}

/** Композер bb с готовым заданием: папка, модель и окружение — как в обычном треде. */
export function AgentComposer({
  task,
  repos,
  kind,
  onClose,
}: {
  task: { id: number; title: string; projectId: number | null; projectName: string | null };
  repos: string[];
  kind: Kind;
  onClose: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const nav = useBbNavigate();
  const { folder, set } = useFolder(task.projectId, repos, task.projectName ?? "");
  const [cloned, setCloned] = useState<string | null>(null);
  const target = cloned ?? folder;
  const action = AGENT_ACTIONS.find((a) => a.kind === kind)!;
  const prompt = threadPrompt(kind, task.id, task.title);
  // Черновик bb перекрывает готовое задание. Ключ зависит от текста задания: новое задание — чистый композер;
  // «Сбросить» — новый ключ, задание заново.
  const [reset, setReset] = useState(0);
  const draftKey = `ewk-task-${task.id}-${kind}-${hashText(prompt)}${reset ? `-${reset}` : ""}`;

  return (
    <section className="space-y-2" aria-label={`Агент: ${action.label}`}>
      <div className="flex items-center gap-2 text-sm">
        <Icon name={action.icon} className="size-4 text-muted-foreground" />
        <span className="font-medium">{action.label}</span>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto h-7 px-2 text-muted-foreground"
          onClick={() => setReset(Date.now())}
          aria-label="Вернуть исходное задание"
        >
          <Icon name="ArrowReloadHorizontal" /> Сбросить
        </Button>
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onClose} aria-label="Скрыть">
          <Icon name="CircleX" />
        </Button>
      </div>
      {!target ? <CloneOffer repos={repos} weeekProjectId={task.projectId} onDone={setCloned} /> : null}
      <div className="rounded-lg border border-border bg-card">
        <NewThreadComposer
          key={`${draftKey}:${target ?? ""}`}
          layout="document"
          defaultProjectId={target ?? undefined}
          draftKey={draftKey}
          focusRequest={1}
          initialPrompt={[
            `${prompt}\n\n`,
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
    </section>
  );
}
