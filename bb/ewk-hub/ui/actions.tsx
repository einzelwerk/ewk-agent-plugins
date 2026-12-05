// Действия с задачей: таймер, списать время, переместить в колонку или закрыть, сменить доску.
// Всё пишется в Weeek кнопкой человека через Hub (weeek task move | board | done | reopen | log).
import { useEffect, useMemo, useState } from "react";
import { experimental_useRpcQuery as useRpcQuery, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { errText, fmtMin, STATUS_DOT, todayIso, type Board } from "./data";

/** Запись в Weeek через Hub: ошибка — тост, успех — тост и колбэк. */
export function useWrite() {
  const rpc = useRpc<typeof rpcContract>();
  const [busy, setBusy] = useState(false);

  /** undo — кнопка «Отменить» в тосте успеха. */
  const write = async (argv: string[], ok?: string, undo?: () => void) => {
    setBusy(true);

    try {
      const r = await rpc.call("ewk.write", { argv });

      if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim());
      toast.success(ok ?? (r.stdout.trim() || "Готово"), undo ? { action: { label: "Отменить", onClick: undo }, duration: 8000 } : undefined);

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
  const q = useRpcQuery({
    contract: rpcContract,
    method: "timer.get",
    input: null,
  });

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

/**
 * Время в шапке карточки: таймер и ручное списание одной группой.
 * «Стоп» не сбрасывает таймер — он идёт, пока время не списано (иначе «Отмена» теряла бы время).
 * У выполненной задачи таймера нет, только «Списать».
 */
export function TimerButton({
  taskId,
  title,
  done,
  weeek,
  onStop,
  onLog,
}: {
  taskId: number;
  title: string;
  done: boolean;
  /** Таймер, запущенный в самом Weeek (из карточки задачи). */
  weeek?: { person: string | null; startedAt: string } | null;
  onStop: (minutes: number) => void;
  onLog: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const timer = useTimer();
  const weeekStart = weeek?.startedAt ? Date.parse(weeek.startedAt) : NaN;
  const [starting, setStarting] = useState<number | null>(null);
  const mine = timer?.taskId === taskId || starting !== null;
  const startedAt = timer?.taskId === taskId ? timer.startedAt : starting;

  useTick(mine || !Number.isNaN(weeekStart));
  useEffect(() => {
    if (timer?.taskId === taskId) setStarting(null);
  }, [timer, taskId]);

  const log = (
    <Button size="sm" variant="outline" className={cn(!done && "-ml-px rounded-l-none")} onClick={onLog}>
      <Icon name="Clock" aria-hidden /> Списать
    </Button>
  );

  if (done) return log;

  // Таймер идёт в Weeek: остановить его отсюда нельзя (API Weeek запускает и останавливает таймер только
  // от владельца токена), поэтому показываем и не даём запустить второй — иначе время посчитается дважды.
  if (!mine && !Number.isNaN(weeekStart)) {
    return (
      <div className="inline-flex" role="group" aria-label="Время">
        <span
          className="inline-flex h-8 items-center gap-2 rounded-l-md border border-sky-500/50 px-3 font-mono text-xs tabular-nums text-sky-600 dark:text-sky-400"
          title="Таймер запущен в Weeek — остановите его там, время спишется в Weeek само"
        >
          <span className="size-2 rounded-full bg-sky-500 motion-safe:animate-pulse" aria-hidden />
          {clock(Date.now() - weeekStart)}
          <span className="font-sans">в Weeek{weeek?.person ? ` · ${weeek.person.split(" ")[0]}` : ""}</span>
        </span>
        {log}
      </div>
    );
  }

  const other = timer && timer.taskId !== taskId ? timer : null;

  return (
    <div className="inline-flex" role="group" aria-label="Время">
      {mine && startedAt ? (
        <Button
          size="sm"
          variant="outline"
          className="min-w-[8.5rem] rounded-r-none border-sky-500/50 font-mono tabular-nums text-sky-600 dark:text-sky-400"
          onClick={() => onStop(Math.max(2, Math.round((Date.now() - startedAt) / 60_000)))}
        >
          <span className="size-2 rounded-full bg-sky-500 motion-safe:animate-pulse" aria-hidden /> {clock(Date.now() - startedAt)} · Стоп
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="rounded-r-none"
          disabled={starting !== null}
          onClick={() => {
            if (other) {
              toast.error(`Уже идёт таймер по #${other.taskId} «${other.title}». Остановите его и спишите время.`);

              return;
            }
            setStarting(Date.now());
            void rpc.call("timer.start", { taskId, title }).catch((e: unknown) => {
              setStarting(null);
              toast.error(errText(e));
            });
          }}
        >
          <Icon name="Play" aria-hidden /> Старт
        </Button>
      )}
      {log}
    </div>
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

const QUICK = ["15м", "30м", "1ч", "2ч", "4ч"];
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function LogDialog({
  taskId,
  open,
  minutes,
  fromTimer,
  onClose,
  onDone,
}: {
  taskId: number;
  open: boolean;
  minutes?: number;
  /** Пришли из «Стоп»: после списания таймер сбрасывается, «Отмена» оставляет его идти. */
  fromTimer?: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { write, busy } = useWrite();
  const rpc = useRpc<typeof rpcContract>();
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
    if (busy) return;
    if (await write(argv)) {
      if (fromTimer) await rpc.call("timer.stop", null).catch(() => null);
      onClose();
      onDone();
    }
  };

  const today = new Date();
  const earliest = new Date(today.getTime() - 60 * 86_400_000);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[min(26rem,94vw)] gap-5">
        <div className="space-y-1">
          <DialogTitle>Списать время</DialogTitle>
          <DialogDescription>
            {minutes ? `Таймер остановлен на ${fmtMin(minutes)}. ` : ""}
            Запишется на вас в задачу #{taskId}.
          </DialogDescription>
        </div>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) void submit();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="ewk-log-value">Сколько</Label>
            <Input
              id="ewk-log-value"
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="1ч 30м, 90 или 1:30"
              autoComplete="off"
            />
            <ToggleGroup type="single" size="sm" value={value} onValueChange={(v) => v && setValue(v)} className="justify-start">
              {QUICK.map((v) => (
                <ToggleGroupItem key={v} value={v} className="h-7 px-2.5 text-xs tabular-nums">
                  {v}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="space-y-2">
            <Label>Когда</Label>
<div className="flex items-center gap-2">
              <ToggleGroup type="single" size="sm" value={date} onValueChange={(v) => v && setDate(v)} className="justify-start">
                {[0, 1, 2].map((n) => {
                  const d = isoOf(new Date(today.getTime() - n * 86_400_000));

                  return (
                    <ToggleGroupItem key={d} value={d} className="h-8 px-2.5 text-xs">
                      {["Сегодня", "Вчера", "Позавчера"][n]}
                    </ToggleGroupItem>
                  );
                })}
              </ToggleGroup>
              <Input
                type="date"
                aria-label="Другая дата"
                value={date}
                min={isoOf(earliest)}
                max={isoOf(today)}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className="h-8 flex-1"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ewk-log-overtime" checked={overtime} onCheckedChange={(v) => setOvertime(v === true)} />
            <Label htmlFor="ewk-log-overtime" className="font-normal">
              Сверхурочно
            </Label>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            {fromTimer ? (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-muted-foreground"
                onClick={() => void rpc.call("timer.stop", null).then(onClose)}
              >
                Сбросить таймер
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={onClose}>
              Отмена
            </Button>
            <Button type="submit" disabled={busy || !value.trim()}>
              {busy ? "Списываю…" : "Списать"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── переместить или закрыть ──

/** Что меняется в карточке сразу, до ответа Weeek. */
export interface MovePatch {
  done?: boolean;
  column?: string;
  columnId?: number;
  board?: string;
  boardId?: number;
}

interface Choice {
  key: string;
  group: "quick" | "column" | "board";
  label: string;
  dot?: string;
  icon?: string;
  argv: string[];
  patch: MovePatch;
  ok: string;
  /** Как вернуть: команды по порядку и что показать в карточке сразу. */
  undo: { argv: string[][]; patch: MovePatch };
}

/**
 * Палитра «куда»: «На проверку» и «Готово» сверху, ниже остальные колонки доски и другие доски.
 * Закрывается сразу; карточка меняется мгновенно (onApply), при ошибке — откат (onRevert) и тост.
 */
export function MoveDialog({
  task,
  boards,
  open,
  mode,
  onClose,
  onApply,
  onRevert,
}: {
  task: { id: number; done: boolean; boardId: number | null; columnId: number | null };
  boards: Board[];
  open: boolean;
  mode: "close" | "move";
  onClose: () => void;
  onApply: (patch: MovePatch) => void;
  onRevert: () => void;
}) {
  const { write } = useWrite();
  const id = String(task.id);
  const board = boards.find((b) => b.id === task.boardId) ?? boards[0];

  const choices = useMemo<Choice[]>(() => {
    const out: Choice[] = [];
    const cols = board?.columns ?? [];
    const review = cols.find((c) => c.status === "на проверке");
    const done = cols.find((c) => c.status === "готово");
    const here = cols.find((c) => c.id === task.columnId);
    const back = here ? ["weeek", "task", "move", id, String(here.id)] : null;
    const backPatch: MovePatch = here ? { column: here.name, columnId: here.id, board: board?.name, boardId: board?.id } : {};

    if (task.done) {
      out.push({
        key: "reopen",
        group: "quick",
        label: "Открыть снова",
        icon: "ArrowReloadHorizontal",
        argv: ["weeek", "task", "reopen", id],
        patch: { done: false },
        ok: "Задача снова открыта",
        undo: { argv: [["weeek", "task", "done", id]], patch: { done: true } },
      });
    } else {
      if (review && review.id !== task.columnId) {
        out.push({
          key: "review",
          group: "quick",
          label: "На проверку",
          dot: STATUS_DOT["на проверке"],
          argv: ["weeek", "task", "move", id, String(review.id)],
          patch: { column: review.name, columnId: review.id },
          ok: `Перенесено в «${review.name}»`,
          undo: { argv: back ? [back] : [], patch: backPatch },
        });
      }

      out.push({
        key: "done",
        group: "quick",
        label: "Готово",
        dot: STATUS_DOT["готово"],
        argv: done ? ["weeek", "task", "done", id, "--column", String(done.id)] : ["weeek", "task", "done", id],
        patch: done ? { done: true, column: done.name, columnId: done.id } : { done: true },
        ok: "Задача выполнена",
        undo: {
          argv: [["weeek", "task", "reopen", id], ...(done && back && done.id !== here?.id ? [back] : [])],
          patch: { done: false, ...backPatch },
        },
      });

      if (done && done.id !== task.columnId) {
        out.push({
          key: "done-here",
          group: "quick",
          label: "Выполнена, колонку не менять",
          icon: "Check",
          argv: ["weeek", "task", "done", id],
          patch: { done: true },
          ok: "Задача выполнена",
          undo: { argv: [["weeek", "task", "reopen", id]], patch: { done: false } },
        });
      }
    }

    for (const c of cols) {
      if (c.id === task.columnId || (!task.done && (c.id === review?.id || c.id === done?.id))) continue;
      out.push({
        key: `c${c.id}`,
        group: "column",
        label: c.name,
        dot: STATUS_DOT[c.status] ?? STATUS_DOT["другое"],
        argv: ["weeek", "task", "move", id, String(c.id)],
        patch: { column: c.name, columnId: c.id },
        ok: `Перенесено в «${c.name}»`,
        undo: { argv: back ? [back] : [], patch: backPatch },
      });
    }

    for (const b of boards) {
      if (b.id === board?.id) continue;
      out.push({
        key: `b${b.id}`,
        group: "board",
        label: b.name,
        icon: "GridView",
        argv: ["weeek", "task", "board", id, String(b.id)],
        patch: { board: b.name, boardId: b.id },
        ok: `Перенесено на доску «${b.name}»`,
        undo: { argv: back ? [back] : [], patch: backPatch },
      });
    }

    return out;
  }, [board, boards, task, id]);

  const pick = (c: Choice) => {
    onClose();
    onApply(c.patch);
    const undo = c.undo.argv.length
      ? async () => {
          onApply(c.undo.patch);
          for (const [i, argv] of c.undo.argv.entries()) {
            const last = i === c.undo.argv.length - 1;

            if (!(await write(argv, last ? "Отменено" : undefined))) return onRevert();
          }
        }
      : undefined;

    void write(c.argv, c.ok, undo).then((ok) => !ok && onRevert());
  };

  const groups = [
    { key: "quick", title: task.done ? "Задача выполнена" : "Завершить" },
    { key: "column", title: board ? `Колонка на доске ${board.name}` : "Колонка" },
    { key: "board", title: "Другая доска" },
  ];

  if (mode === "move") groups.push(groups.shift()!);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="top-[15vh] w-[min(30rem,94vw)] max-w-none translate-y-0 gap-0 overflow-hidden p-0 duration-0 data-[state=open]:animate-none">
        <DialogTitle className="sr-only">{mode === "close" ? "Завершить задачу" : "Перенести задачу"}</DialogTitle>
        <DialogDescription className="sr-only">Колонка, выполнение или другая доска</DialogDescription>
        <Command loop className="bg-transparent">
          <div className="pr-10">
            <CommandInput autoFocus placeholder={mode === "close" ? "Куда перенести…" : "Колонка или доска…"} />
          </div>
          <CommandList className="max-h-[55vh] p-1">
            <CommandEmpty>{board ? "Ничего не нашлось" : "Загружаю доски проекта…"}</CommandEmpty>
            {groups.map((g) => {
              const items = choices.filter((c) => c.group === g.key);

              return items.length ? (
                <CommandGroup key={g.key} heading={g.title}>
                  {items.map((c) => (
                    <CommandItem key={c.key} value={`${c.key} ${c.label}`} onSelect={() => pick(c)} className="gap-3 py-2">
                      {c.dot ? (
                        <span className={cn("size-2.5 shrink-0 rounded-full", c.dot)} aria-hidden />
                      ) : (
                        <Icon name={c.icon ?? "ChevronRight"} className="text-muted-foreground" aria-hidden />
                      )}
                      <span className="min-w-0 flex-1 truncate">{c.label}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null;
            })}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
