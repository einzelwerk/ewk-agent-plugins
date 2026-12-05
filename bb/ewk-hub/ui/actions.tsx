// Действия с задачей: таймер, списать время, переместить в колонку или закрыть, сменить доску.
// Всё пишется в Weeek кнопкой человека через Hub (weeek task move | board | done | reopen | log).
import { useEffect, useMemo, useState } from "react";
import { experimental_useRpcQuery as useRpcQuery, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ru } from "react-day-picker/locale";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { rpcContract } from "../contract";
import { errText, fmtDate, fmtMin, fmtRel, STATUS_DOT, todayIso, type Board } from "./data";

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

/** Время в шапке карточки: таймер (старт/стоп) и ручное списание — одной группой. */
export function TimerButton({
  taskId,
  title,
  onStop,
  onLog,
}: {
  taskId: number;
  title: string;
  onStop: (minutes: number) => void;
  onLog: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const timer = useTimer();
  const mine = timer?.taskId === taskId;

  useTick(mine);

  return (
    <div className="inline-flex" role="group" aria-label="Время">
      {mine ? (
        <Button
          size="sm"
          variant="outline"
          className="rounded-r-none border-sky-500/50 font-mono tabular-nums text-sky-600 dark:text-sky-400"
          onClick={async () => {
            const t = await rpc.call("timer.stop", null);

            if (t) onStop(Math.max(2, Math.round((Date.now() - t.startedAt) / 60_000)));
          }}
        >
          <span className="size-2 animate-pulse rounded-full bg-sky-500" /> {clock(Date.now() - timer.startedAt)} · Стоп
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="rounded-r-none"
          aria-label={timer ? `Сейчас идёт таймер по #${timer.taskId}` : "Запустить таймер"}
          onClick={() => void rpc.call("timer.start", { taskId, title }).catch((e: unknown) => toast.error(errText(e)))}
        >
          <Icon name="Play" /> Старт
        </Button>
      )}
      <Button size="sm" variant="outline" className="-ml-px rounded-l-none" onClick={onLog}>
        <Icon name="Clock" /> Списать
      </Button>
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
  const [calendar, setCalendar] = useState(false);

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
            <Label>Дата</Label>
            <Popover open={calendar} onOpenChange={setCalendar}>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" className="w-full justify-start font-normal">
                  <Icon name="Clock" className="text-muted-foreground" />
                  {fmtDate(date)}
                  <span className="text-muted-foreground">· {fmtRel(date)}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  locale={ru}
                  weekStartsOn={1}
                  selected={new Date(`${date}T00:00:00`)}
                  onSelect={(d) => d && (setDate(isoOf(d)), setCalendar(false))}
                  disabled={{ before: earliest, after: today }}
                />
              </PopoverContent>
            </Popover>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ewk-log-overtime" checked={overtime} onCheckedChange={(v) => setOvertime(v === true)} />
            <Label htmlFor="ewk-log-overtime" className="font-normal">
              Сверхурочно
            </Label>
          </div>
          <div className="flex justify-end gap-2 pt-1">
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
  task: {
    id: number;
    done: boolean;
    boardId: number | null;
    columnId: number | null;
  };
  boards: Board[];
  open: boolean;
  mode: "close" | "move";
  onClose: () => void;
  onDone: () => void;
}) {
  const { write, busy } = useWrite();
  const id = String(task.id);
  const board = boards.find((b) => b.id === task.boardId) ?? boards[0];

  const choices = useMemo<Choice[]>(() => {
    const out: Choice[] = [];
    const cols = board?.columns ?? [];
    const review = cols.find((c) => c.status === "на проверке");
    const done = cols.find((c) => c.status === "готово");

    if (task.done) {
      out.push({
        key: "reopen",
        label: "Открыть снова",
        icon: "ArrowReloadHorizontal",
        argv: ["weeek", "task", "reopen", id],
        ok: "Задача снова открыта",
      });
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
        out.push({
          key: "done-only",
          label: "Закрыть, колонку не менять",
          icon: "Check",
          argv: ["weeek", "task", "done", id],
          ok: "Задача закрыта",
        });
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

    return out;
  }, [board, boards, task, id, mode]);

  const pick = async (c: Choice) => {
    if (busy) return;
    if (await write(c.argv, c.ok)) (onClose(), onDone());
  };

  const groups = [
    {
      title: task.done ? "Задача закрыта" : "Завершить",
      items: choices.filter((c) => !/^[cb]\d/.test(c.key)),
    },
    {
      title: board ? `Колонки · ${board.name}` : "Колонки",
      items: choices.filter((c) => c.key.startsWith("c")),
    },
    {
      title: "Другая доска",
      items: choices.filter((c) => c.key.startsWith("b")),
    },
  ];

  if (mode === "move") groups.push(groups.shift()!);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="top-[15vh] w-[min(34rem,94vw)] max-w-none translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">{mode === "close" ? "Завершить задачу" : "Переместить задачу"}</DialogTitle>
        <DialogDescription className="sr-only">Колонка, закрытие или другая доска</DialogDescription>
        <Command loop className="bg-transparent">
          <div className="pr-10">
            <CommandInput autoFocus placeholder={mode === "close" ? "На проверку, готово, другая колонка…" : "Колонка или доска…"} />
          </div>
          <CommandList className="max-h-[55vh] p-1">
            <CommandEmpty>{board ? "Ничего не нашлось." : "Загружаю доски проекта…"}</CommandEmpty>
            {groups.map((g) =>
              g.items.length ? (
                <CommandGroup key={g.title} heading={g.title}>
                  {g.items.map((c) => (
                    <CommandItem
                      key={c.key}
                      value={`${c.label} ${c.hint ?? ""}`}
                      disabled={busy}
                      onSelect={() => void pick(c)}
                      className="gap-3 py-2"
                    >
                      {c.dot ? (
                        <span className={cn("size-2.5 shrink-0 rounded-full", c.dot)} />
                      ) : (
                        <Icon name={c.icon ?? "ChevronRight"} className="text-muted-foreground" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{c.label}</span>
                      {c.hint ? <span className="shrink-0 text-xs text-muted-foreground">{c.hint}</span> : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null,
            )}
          </CommandList>
          <div className="flex gap-4 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span>↑↓ выбрать</span>
            <span>Enter применить</span>
            <span>{busy ? "Сохраняю в Weeek…" : "Esc закрыть"}</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
