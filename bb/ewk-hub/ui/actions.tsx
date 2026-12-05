// Действия с задачей: таймер, списать время, переместить в колонку или закрыть, сменить доску.
// Всё пишется в Weeek кнопкой человека через Hub (weeek task move | board | done | reopen | log).
import { useEffect, useMemo, useState } from "react";
import { experimental_useRpcQuery as useRpcQuery, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { SearchField } from "./common";
import { errText, fmtMin, STATUS_DOT, todayIso, type Board } from "./data";

/** Запись в Weeek через Hub: ошибка — тост, успех — тост и колбэк. */
export function useWrite() {
  const rpc = useRpc<typeof rpcContract>();
  const [busy, setBusy] = useState(false);

  const write = async (argv: string[], ok?: string) => {
    setBusy(true);

    try {
      const r = await rpc.call("ewk.write", { argv });

      if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim());
      toast.success(ok ?? (r.stdout.trim() || "Готово"));

      return true;
    } catch (e) {
      toast.error(errText(e));

      return false;
    } finally {
      setBusy(false);
    }
  };

  return { write, busy };
}

// ── таймер ──

export function useTimer() {
  const q = useRpcQuery({ contract: rpcContract, method: "timer.get", input: null });

  useRealtime("ewk-hub-timer", () => void q.refetch());

  return q.data ?? null;
}

function useTick(on: boolean) {
  const [, set] = useState(0);

  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set((n) => n + 1), 1000);

    return () => clearInterval(t);
  }, [on]);
}

export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));

  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** Кнопка таймера в карточке: старт или стоп (после стопа — окно списания с натикавшим временем). */
export function TimerButton({ taskId, title, onStop }: { taskId: number; title: string; onStop: (minutes: number) => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const timer = useTimer();
  const mine = timer?.taskId === taskId;

  useTick(mine);

  if (mine) {
    return (
      <Button
        size="sm"
        variant="outline"
        className="border-sky-500/50 font-mono tabular-nums text-sky-600 dark:text-sky-400"
        onClick={async () => {
          const t = await rpc.call("timer.stop", null);

          if (t) onStop(Math.max(2, Math.round((Date.now() - t.startedAt) / 60_000)));
        }}
      >
        <Icon name="CircleX" /> {clock(Date.now() - timer.startedAt)} · Стоп
      </Button>
    );
  }

  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={timer ? `Идёт таймер по #${timer.taskId}` : "Запустить таймер"}
      onClick={() =>
        void rpc.call("timer.start", { taskId, title }).catch((e: unknown) => toast.error(errText(e)))
      }
    >
      <Icon name="Play" /> Старт
    </Button>
  );
}

/** Идущий таймер в шапке раздела: какая задача и сколько. */
export function TimerChip({ onOpen }: { onOpen: (id: number) => void }) {
  const timer = useTimer();

  useTick(Boolean(timer));

  if (!timer) return null;

  return (
    <button
      type="button"
      onClick={() => onOpen(timer.taskId)}
      className="inline-flex h-8 max-w-72 items-center gap-2 rounded-md border border-sky-500/50 px-2.5 text-sm text-sky-600 hover:bg-state-hover dark:text-sky-400"
      title={timer.title}
    >
      <span className="size-2 animate-pulse rounded-full bg-sky-500" />
      <span className="font-mono tabular-nums">{clock(Date.now() - timer.startedAt)}</span>
      <span className="truncate text-muted-foreground">#{timer.taskId}</span>
    </button>
  );
}

// ── списать время ──

export function LogDialog({
  taskId,
  open,
  minutes,
  onClose,
  onDone,
}: {
  taskId: number;
  open: boolean;
  minutes?: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { write, busy } = useWrite();
  const [value, setValue] = useState("");
  const [date, setDate] = useState(todayIso());
  const [overtime, setOvertime] = useState(false);

  useEffect(() => {
    if (open) {
      setValue(minutes ? fmtMin(minutes).replace(/\s/g, "") : "");
      setDate(todayIso());
      setOvertime(false);
    }
  }, [open, minutes]);

  const submit = async () => {
    const argv = ["weeek", "task", "log", String(taskId), value.trim().replace(/\s+/g, ""), "--date", date];

    if (overtime) argv.push("--overtime");
    if (await write(argv)) (onClose(), onDone());
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[min(26rem,94vw)]">
        <DialogTitle>Списать время</DialogTitle>
        <DialogDescription>
          {minutes ? `Таймер остановлен: ${fmtMin(minutes)}. ` : ""}Время запишется на вас в задачу #{taskId}.
        </DialogDescription>
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-sm font-medium">Сколько</span>
            <input
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && value.trim() && void submit()}
              placeholder="1ч30м, 90, 1:30"
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            <span className="flex flex-wrap gap-1 pt-1">
              {["15м", "30м", "1ч", "2ч", "4ч"].map((v) => (
                <button key={v} type="button" onClick={() => setValue(v)} className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-state-hover">
                  {v}
                </button>
              ))}
            </span>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium">Дата</span>
            <input
              type="date"
              value={date}
              max={todayIso()}
              onChange={(e) => setDate(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={overtime} onChange={(e) => setOvertime(e.target.checked)} className="size-4" />
            Сверхурочно
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Отмена
          </Button>
          <Button disabled={busy || !value.trim()} onClick={() => void submit()}>
            <Icon name="Check" /> {busy ? "Списываю…" : "Списать"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── переместить или закрыть ──

interface Choice {
  key: string;
  label: string;
  hint?: string;
  dot?: string;
  icon?: string;
  argv: string[];
  ok: string;
}

/**
 * Окно как палитра команд: «На проверке», «Готово — закрыть», остальные колонки доски, другие доски.
 * mode = close — сначала закрытие; move — сначала колонки.
 */
export function MoveDialog({
  task,
  boards,
  open,
  mode,
  onClose,
  onDone,
}: {
  task: { id: number; done: boolean; boardId: number | null; columnId: number | null };
  boards: Board[];
  open: boolean;
  mode: "close" | "move";
  onClose: () => void;
  onDone: () => void;
}) {
  const { write, busy } = useWrite();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const id = String(task.id);
  const board = boards.find((b) => b.id === task.boardId) ?? boards[0];

  const choices = useMemo<Choice[]>(() => {
    const out: Choice[] = [];
    const cols = board?.columns ?? [];
    const review = cols.find((c) => c.status === "на проверке");
    const done = cols.find((c) => c.status === "готово");

    if (task.done) {
      out.push({ key: "reopen", label: "Открыть снова", icon: "ArrowReloadHorizontal", argv: ["weeek", "task", "reopen", id], ok: "Задача снова открыта" });
    } else {
      if (review && review.id !== task.columnId) {
        out.push({
          key: "review",
          label: `На проверку — «${review.name}»`,
          hint: "задача остаётся открытой",
          dot: STATUS_DOT["на проверке"],
          argv: ["weeek", "task", "move", id, String(review.id)],
          ok: `Перенесено в «${review.name}»`,
        });
      }

      out.push({
        key: "done",
        label: done ? `Готово — закрыть и перенести в «${done.name}»` : "Готово — закрыть задачу",
        hint: "отметить выполненной",
        dot: STATUS_DOT["готово"],
        argv: done ? ["weeek", "task", "done", id, "--column", String(done.id)] : ["weeek", "task", "done", id],
        ok: "Задача закрыта",
      });

      if (done) {
        out.push({ key: "done-only", label: "Закрыть, колонку не менять", icon: "Check", argv: ["weeek", "task", "done", id], ok: "Задача закрыта" });
      }
    }

    for (const c of cols) {
      if (c.id === task.columnId) continue;
      out.push({
        key: `c${c.id}`,
        label: c.name,
        hint: board!.name,
        dot: STATUS_DOT[c.status] ?? STATUS_DOT["другое"],
        argv: ["weeek", "task", "move", id, String(c.id)],
        ok: `Перенесено в «${c.name}»`,
      });
    }

    for (const b of boards) {
      if (b.id === board?.id) continue;
      out.push({
        key: `b${b.id}`,
        label: `Доска «${b.name}»`,
        hint: "перенести на другую доску",
        icon: "GridView",
        argv: ["weeek", "task", "board", id, String(b.id)],
        ok: `Перенесено на доску «${b.name}»`,
      });
    }

    if (mode === "move") out.sort((a, b) => Number(b.key.startsWith("c")) - Number(a.key.startsWith("c")));

    return out;
  }, [board, boards, task, id, mode]);

  const s = q.trim().toLowerCase();
  const shown = choices.filter((c) => !s || `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(s));

  useEffect(() => setSel(0), [q, open]);

  const pick = async (c: Choice | undefined) => {
    if (!c || busy) return;
    if (await write(c.argv, c.ok)) (onClose(), setQ(""), onDone());
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && (onClose(), setQ(""))}>
      <DialogContent className="top-[15vh] w-[min(34rem,94vw)] max-w-none translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">{mode === "close" ? "Завершить задачу" : "Переместить задачу"}</DialogTitle>
        <DialogDescription className="sr-only">Колонка, закрытие или другая доска</DialogDescription>
        <div className="border-b border-border p-2 pr-10">
          <SearchField
            autoFocus
            value={q}
            onChange={setQ}
            placeholder={mode === "close" ? "Куда: на проверку, готово, другая колонка…" : "Колонка или доска…"}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), setSel((v) => Math.min(v + 1, shown.length - 1)));
              if (e.key === "ArrowUp") (e.preventDefault(), setSel((v) => Math.max(v - 1, 0)));
              if (e.key === "Enter") (e.preventDefault(), void pick(shown[sel]));
            }}
          />
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-1.5">
          {!board ? <p className="px-3 py-4 text-sm text-muted-foreground">Доски проекта ещё загружаются…</p> : null}
          {shown.map((c, i) => (
            <button
              key={c.key}
              type="button"
              disabled={busy}
              onMouseEnter={() => setSel(i)}
              onClick={() => void pick(c)}
              className={cn("flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left", i === sel && "bg-state-active")}
            >
              {c.dot ? <span className={cn("size-2.5 shrink-0 rounded-full", c.dot)} /> : <Icon name={c.icon ?? "ChevronRight"} className="size-4 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1 truncate text-sm">{c.label}</span>
              {c.hint ? <span className="shrink-0 text-xs text-muted-foreground">{c.hint}</span> : null}
            </button>
          ))}
        </div>
        <div className="flex gap-4 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
          <span>↑↓ выбрать</span>
          <span>Enter применить</span>
          <span>{busy ? "Сохраняю в Weeek…" : "Esc закрыть"}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
