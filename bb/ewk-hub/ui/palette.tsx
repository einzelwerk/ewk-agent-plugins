// Поиск по всему EWK (Ctrl+K): задачи, проекты, репозитории, документы wiki — в одном окне.
// Стрелки — выбор, Enter — открыть, «#123» — сразу задача.
import { useEffect, useMemo, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { SearchField } from "./common";
import { PANEL, STATUS_DOT, statusOf, useEwk, type SearchData, type WikiHit } from "./data";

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
  const [sel, setSel] = useState(0);
  const query = useDebounced(q.trim(), 250);
  const res = useEwk<SearchData>(open && query.length >= 2 ? ["search", query, "--limit", "8"] : null);
  const wiki = useEwk<WikiHit[]>(open && query.length >= 3 && !/^#?\d+$/.test(query) ? ["wiki", "search", query] : null);

  const close = () => {
    onClose();
    setQ("");
    setSel(0);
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
        sub: t.projectName ?? "без проекта",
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

    for (const w of (wiki.data ?? []).slice(0, 6)) {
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

  useEffect(() => setSel(0), [hits.length]);

  const loading = (res.loading || wiki.loading) && query.length >= 2;
  let lastGroup = "";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="top-[12vh] w-[min(42rem,94vw)] max-w-none translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Поиск</DialogTitle>
        <DialogDescription className="sr-only">Задачи, проекты, репозитории и документы wiki</DialogDescription>
        <div className="border-b border-border p-2 pr-10">
          <SearchField
            autoFocus
            value={q}
            onChange={setQ}
            placeholder="Задача, #номер, проект, репозиторий или документ"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(s + 1, hits.length - 1)));
              if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)));
              if (e.key === "Enter") (e.preventDefault(), hits[sel]?.run());
            }}
          />
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-1.5">
          {q.trim().length < 2 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              Ищет по названиям и описаниям задач, проектам, клиентам, репозиториям и wiki.
            </p>
          ) : !hits.length ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">{loading ? "Ищу…" : "Ничего не найдено."}</p>
          ) : (
            hits.map((h, i) => {
              const header = h.group !== lastGroup ? h.group : null;

              lastGroup = h.group;

              return (
                <div key={h.key}>
                  {header ? <div className="px-2.5 pb-1 pt-2 text-xs font-medium text-muted-foreground">{header}</div> : null}
                  <button
                    type="button"
                    onMouseEnter={() => setSel(i)}
                    onClick={h.run}
                    className={cn("flex w-full items-center gap-3 rounded-md px-2.5 py-1.5 text-left", i === sel && "bg-state-active")}
                  >
                    {h.dot ? (
                      <span className={cn("size-2 shrink-0 rounded-full", h.dot)} />
                    ) : (
                      <Icon name={h.icon} className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm">{h.title}</span>
                    {h.sub ? <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{h.sub}</span> : null}
                  </button>
                </div>
              );
            })
          )}
          {loading && hits.length ? <p className="px-2.5 py-1 text-xs text-muted-foreground">Ищу ещё…</p> : null}
        </div>
        <div className="flex gap-4 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
          <span>↑↓ выбрать</span>
          <span>Enter открыть</span>
          <span>Esc закрыть</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
