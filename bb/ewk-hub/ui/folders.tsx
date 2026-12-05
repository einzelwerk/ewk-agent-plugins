// Папка (проект bb), где запускать агента: сохранённая связь, иначе догадка по репозиториям и названию.
import { useEffect, useMemo, useState } from "react";
import { experimental_useRpcQuery as useRpcQuery, useBbNavigate, useRpc, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { rpcContract, type ThreadKind } from "../contract";
import { errText } from "./data";

export interface BbProject {
  id: string;
  name: string;
  paths: string[];
}

const base = (path: string) => path.split(/[\\/]/).pop()!.toLowerCase();

let cache: Promise<BbProject[]> | null = null;

export function useBbProjects(): BbProject[] | null {
  const sdk = useSdk();
  const [list, setList] = useState<BbProject[] | null>(null);

  useEffect(() => {
    cache ??= sdk.projects.list().then(
      (all) =>
        all.map((p) => ({
          id: p.id,
          name: p.name,
          paths: (p.sources ?? []).map((s: { path?: string }) => s.path ?? "").filter(Boolean),
        })),
      () => [],
    );
    void cache.then(setList);
  }, [sdk]);

  return list;
}

/** Проект bb для репозитория — по имени папки. */
export function folderForRepo(projects: BbProject[] | null, repo: string): string | null {
  return projects?.find((p) => p.paths.some((path) => base(path) === repo.toLowerCase()))?.id ?? null;
}

/** Догадка: папка одного из репозиториев проекта, иначе папка, начинающаяся с латинского слова названия. */
export function guessFolder(projects: BbProject[] | null, repos: string[], projectName: string): string | null {
  if (!projects) return null;

  for (const r of repos) {
    const hit = folderForRepo(projects, r);

    if (hit) return hit;
  }

  const word = /[a-z0-9]{3,}/.exec(projectName.toLowerCase())?.[0];
  const byName = word ? projects.filter((p) => p.paths.some((path) => base(path).split(/[-_.]/)[0] === word)) : [];

  return byName.length === 1 ? byName[0]!.id : null;
}

/** Сохранённая папка проекта Weeek с автоподстановкой догадки. */
export function useFolder(weeekProjectId: number | null, repos: string[], projectName: string) {
  const rpc = useRpc<typeof rpcContract>();
  const projects = useBbProjects();
  const link = useRpcQuery({
    contract: rpcContract,
    method: "links.get",
    input: { weeekProjectId: weeekProjectId ?? 0 },
    enabled: weeekProjectId != null,
  });
  const guess = useMemo(() => guessFolder(projects, repos, projectName), [projects, repos, projectName]);
  const saved = link.data?.bbProjectId ?? null;

  useEffect(() => {
    if (weeekProjectId != null && link.data && !saved && guess) {
      void rpc.call("links.set", { weeekProjectId, bbProjectId: guess });
    }
  }, [link.data, saved, guess, rpc, weeekProjectId]);

  const set = (bbProjectId: string | null) =>
    weeekProjectId != null ? rpc.call("links.set", { weeekProjectId, bbProjectId }) : Promise.resolve({ ok: true });

  return { projects, folder: saved ?? guess, set };
}

export function FolderSelect({
  projects,
  value,
  onChange,
  className,
}: {
  projects: BbProject[] | null;
  value: string | null;
  onChange: (id: string | null) => void;
  className?: string;
}) {
  return (
    <select
      className={cn("h-8 max-w-72 rounded-md border border-input bg-transparent px-2 text-sm", className)}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      title="Проект bb (папка репозитория), где запускать агента"
    >
      <option value="">Папка для агента…</option>
      {(projects ?? []).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

/** Запуск треда агента и переход в него. */
export function useStartThread() {
  const rpc = useRpc<typeof rpcContract>();
  const nav = useBbNavigate();
  const [busy, setBusy] = useState<string | null>(null);

  const start = async (
    key: string,
    args: { bbProjectId: string | null; kind: ThreadKind; taskId: number | null; title: string; prompt?: string },
  ) => {
    if (!args.bbProjectId) {
      toast.error("Выберите папку для агента.");

      return false;
    }

    setBusy(key);

    try {
      const { threadId } = await rpc.call("thread.start", { ...args, bbProjectId: args.bbProjectId });

      nav.toThread(threadId);

      return true;
    } catch (e) {
      toast.error(errText(e));

      return false;
    } finally {
      setBusy(null);
    }
  };

  return { start, busy };
}
