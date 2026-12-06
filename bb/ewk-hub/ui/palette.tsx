// Поиск по всему EWK (Ctrl+K): задачи, проекты, репозитории, документы wiki — в одном окне.
// Стрелки — выбор, Enter — открыть, «#123» — сразу задача.
import { useEffect, useMemo, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { itemsOf, normSearch, PANEL, STATUS_DOT, STATUS_TITLE, statusOf, useEwk, type SearchData, type WikiHit } from "./data";

interface Hit {
  key: string;
  group: string;
  icon: string;
  title: string;
  sub?: string;
  dot?: string;
  run: () => void;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);

  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);

    return () => clearTimeout(t);
  }, [value, ms]);

  return v;
}

export function SearchPalette({
  open,
  onClose,
  onOpenTask,
}: {
  open: boolean;
  onClose: () => void;
  onOpenTask: (id: number) => void;
}) {
  const nav = useBbNavigate();
  const [q, setQ] = useState("");
  const query = useDebounced(q.trim(), 250);
  const res = useEwk<SearchData>(open && query.length >= 2 ? ["search", query, "--limit", "8"] : null, normSearch);
  const wiki = useEwk<WikiHit[]>(
    open && query.length >= 3 && !/^#?\d+$/.test(query) ? ["doc", "search", query, "--limit", "6"] : null,
    itemsOf((h) => h as WikiHit),
  );

  const close = () => {
    onClose();
    setQ("");
  };

  const hits = useMemo<Hit[]>(() => {
    const out: Hit[] = [];
    const id = /^#?(\d+)$/.exec(q.trim())?.[1];

    if (id) {
      out.push({
        key: `go:${id}`,
        group: "Перейти",
        icon: "ListTodo",
        title: `Открыть задачу #${id}`,
        run: () => (close(), onOpenTask(Number(id))),
      });
    }

    for (const t of res.data?.tasks ?? []) {
      if (String(t.id) === id) continue;
      out.push({
        key: `t:${t.id}`,
        group: "Задачи",
        icon: "ListTodo",
        title: `#${t.id} ${t.title}`,
        sub: `${t.done ? "выполнена" : (t.column ?? STATUS_TITLE[statusOf(t.column, false)] ?? "").toLowerCase()} · ${t.projectName ?? "без проекта"}`,
        dot: STATUS_DOT[t.done ? "готово" : t.status] ?? STATUS_DOT[statusOf(t.column, t.done)],
        run: () => (close(), onOpenTask(t.id)),
      });
    }

    for (const p of res.data?.projects ?? []) {
      out.push({
        key: `p:${p.id}`,
        group: "Проекты",
        icon: "GridView",
        title: p.name,
        sub: [p.client, p.inactive ? "неактивен" : null].filter(Boolean).join(" · "),
        run: () => (close(), nav.toPluginPanel(PANEL, { subPath: `projects/${p.id}` })),
      });
    }

    for (const r of res.data?.repos ?? []) {
      out.push({
        key: `r:${r.name}`,
        group: "Репозитории",
        icon: "Github",
        title: r.name,
        sub: r.archived ? "архив" : r.projectIds.length ? "открыть проект" : "не связан с проектом",
        run: () => {
          close();
          if (r.projectIds[0]) nav.toPluginPanel(PANEL, { subPath: `projects/${r.projectIds[0]}` });
          else if (!nav.openUrl(r.url)) window.open(r.url, "_blank", "noopener");
        },
      });
    }

    for (const w of wiki.data ?? []) {
      out.push({
        key: `w:${w.url}`,
        group: "Wiki",
        icon: "FileText",
        title: w.title,
        sub: w.context?.replace(/\s+/g, " ").slice(0, 90),
        run: () => (close(), nav.openUrl(w.url) || window.open(w.url, "_blank", "noopener")),
      });
    }

    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res.data, wiki.data, q]);

  const loading = (res.loading || wiki.loading) && query.length >= 2;
  const groups = [...new Set(hits.map((h) => h.group))];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="top-[12vh] w-[min(42rem,94vw)] max-w-none translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Поиск</DialogTitle>
        <DialogDescription className="sr-only">Задачи, проекты, репозитории и документы wiki</DialogDescription>
        <Command shouldFilter={false} loop className="bg-transparent">
          <div className="pr-10">
            <CommandInput autoFocus value={q} onValueChange={setQ} placeholder="Задача, #номер, проект, репозиторий или документ" />
          </div>
          <CommandList className="max-h-[60vh] p-1">
            {q.trim().length < 2 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                Ищет по задачам, проектам, клиентам, репозиториям и wiki.
              </p>
            ) : (
              <CommandEmpty>{loading ? "Ищу…" : "Ничего не найдено."}</CommandEmpty>
            )}
            {groups.map((g) => (
              <CommandGroup key={g} heading={g}>
                {hits
                  .filter((h) => h.group === g)
                  .map((h) => (
                    <CommandItem key={h.key} value={h.key} onSelect={h.run} className="gap-3">
                      {h.dot ? (
                        <span className={cn("size-2 shrink-0 rounded-full", h.dot)} />
                      ) : (
                        <Icon name={h.icon} className="text-muted-foreground" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{h.title}</span>
                      {h.sub ? <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{h.sub}</span> : null}
                    </CommandItem>
                  ))}
              </CommandGroup>
            ))}
            {loading && hits.length ? <p className="px-2.5 py-1 text-xs text-muted-foreground">Ищу ещё…</p> : null}
          </CommandList>
          <div className="flex gap-4 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span>↑↓ выбрать</span>
            <span>Enter открыть</span>
            <span>Esc закрыть</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
