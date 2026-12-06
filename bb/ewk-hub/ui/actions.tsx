// Действия с задачей: таймер Weeek, списать и исправить время, переместить в колонку или закрыть, сменить доску.
// Всё пишется в Weeek кнопкой человека через Hub, его личным ключом Weeek (без ключа Hub не пишет).
import { useEffect, useMemo, useState } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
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
import { errText, fmtMin, STATUS_DOT, todayIso, useEwk, type Board, type TimeEntry } from "./data";

/** Открыть окно «Личный ключ Weeek» откуда угодно (оно одно, в корне раздела). */
export const KEY_EVENT = "ewk-hub:weeek-key";
export const askWeeekKey = () => window.dispatchEvent(new Event(KEY_EVENT));

/** Подключён ли личный ключ Weeek. Без него кнопки не пишут в Weeek. */
export function useWeeekKey() {
  const q = useEwk<{ weeekToken?: { connectedAt?: string | null } | null }>(["me", "show"]);
  const connected = q.data ? Boolean(q.data.weeekToken) : null;

  return { connected, at: q.data?.weeekToken?.connectedAt ?? null, reload: q.reload };
}

// Hub без личного ключа: «Нет личного ключа Weeek: …» и команда «ewk me weeek-token set» (NEED_TOKEN в Hub).
const NEED_KEY = /Нет личного ключа Weeek|ewk me weeek-token set/;

/**
 * Запись в Weeek через Hub. Успех — тост (с «Отменить», если есть undo) и onOk.
 * Нет ключа — тост «Подключить». Hub просит подтверждения (код 2 и в ответе «--confirm large», например 9 ч) —
 * тост с «Да, всё верно», повтор с --confirm large; onOk вызовется и после подтверждения.
 * stdin — ввод команды (личный ключ Weeek передаётся так, не аргументом).
 */
export function useWrite() {
  const rpc = useRpc<typeof rpcContract>();
  const [busy, setBusy] = useState(false);

  const write = async (
    argv: string[],
    ok?: string,
    undo?: () => void,
    onOk?: () => void,
    stdin?: string,
  ): Promise<boolean> => {
    setBusy(true);

    try {
      const r = await rpc.call("ewk.write", stdin === undefined ? { argv } : { argv, stdin });

      if (r.exitCode === 0) {
        toast.success(
          ok ?? (r.stdout.trim() || "Готово"),
          undo ? { action: { label: "Отменить", onClick: undo }, duration: 8000 } : undefined,
        );
        onOk?.();

        return true;
      }

      const msg = (r.stderr || r.stdout).trim();

      if (NEED_KEY.test(msg)) {
        toast.error("Изменения в Weeek идут от вашего имени — подключите личный ключ Weeek.", {
          action: { label: "Подключить", onClick: askWeeekKey },
          duration: 10000,
        });
      } else if (r.exitCode === 2 && /--confirm large/.test(msg)) {
        toast.warning(msg.split("\n")[0], {
          action: { label: "Да, всё верно", onClick: () => void write([...argv, "--confirm", "large"], ok, undo, onOk) },
          duration: 15000,
        });
      } else {
        toast.error(msg || "Ошибка");
      }

      return false;
    } catch (e) {
      toast.error(errText(e));

      return false;
    } finally {
      setBusy(false);
    }
  };

  return { write, busy };
}

/** Ввод личного ключа: в настройках и во всплывающем окне. */
export function WeeekKeyForm({ onDone }: { onDone?: () => void }) {
  const key = useWeeekKey();
  const { write, busy } = useWrite();
  const [value, setValue] = useState("");

  if (key.connected === null) return <p className="text-sm text-muted-foreground">Проверяю…</p>;

  if (key.connected) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span>
          <Icon name="Check" className="mr-1 inline text-green-600" aria-hidden />
          Личный ключ Weeek подключён{key.at ? ` ${new Date(key.at).toLocaleDateString("ru-RU")}` : ""}. Изменения в Weeek идут от вашего
          имени.
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void write(["me", "weeek-token", "clear"], "Ключ отключён", undefined, key.reload)}
        >
          Отключить
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) {
          void write(
            ["me", "weeek-token", "set"],
            "Ключ подключён",
            undefined,
            () => {
              setValue("");
              key.reload();
              onDone?.();
            },
            value.trim(),
          );
        }
      }}
    >
      <p className="text-sm text-muted-foreground">
        Таймер, списание времени, комментарии, перенос и закрытие задач идут в Weeek от вашего имени — для этого нужен ваш личный ключ:
        Weeek → Настройки → API → скопировать ключ. Hub проверит, что ключ ваш, и сохранит его зашифрованным.
      </p>
      <div className="flex gap-2">
        <Input
          type="password"
          aria-label="Личный ключ Weeek"
          placeholder="Вставьте ключ"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="flex-1 font-mono"
        />
        <Button type="submit" disabled={busy || !value.trim()}>
          {busy ? "Проверяю…" : "Подключить"}
        </Button>
      </div>
    </form>
  );
}

/** Окно «Личный ключ Weeek»: открывается askWeeekKey(). Ставится один раз в корне раздела. */
export function WeeekKeyDialog() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const on = () => setOpen(true);

    window.addEventListener(KEY_EVENT, on);

    return () => window.removeEventListener(KEY_EVENT, on);
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="w-[min(32rem,94vw)] gap-4">
        <DialogTitle>Личный ключ Weeek</DialogTitle>
        <DialogDescription className="sr-only">Подключение личного ключа Weeek</DialogDescription>
        <WeeekKeyForm onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

// ── таймер: настоящий таймер Weeek, вашим ключом ──

export function useTick(on: boolean) {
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

export type WeeekTimer = { person: string | null; startedAt: string; mine?: boolean } | null;

/**
 * Время в шапке карточки: таймер Weeek и ручное списание одной группой.
 * Таймер идёт в самом Weeek на вас — его видно и можно остановить и там; «Стоп» — Weeek сам спишет время.
 * У выполненной задачи таймера нет, только «Списать».
 */
export function TimerButton({
  taskId,
  done,
  timer,
  onTimer,
  onChanged,
  onLog,
}: {
  taskId: number;
  done: boolean;
  timer: WeeekTimer;
  /** Таймер поменялся: сразу показать (оптимистично) и перечитать карточку. */
  onTimer: (t: WeeekTimer) => void;
  /** Запись прошла: перечитать карточку (после «Стоп» появится списанное время). */
  onChanged?: () => void;
  onLog: () => void;
}) {
  const { write, busy } = useWrite();
  const mine = Boolean(timer?.mine);
  const start = timer?.startedAt ? Date.parse(timer.startedAt) : NaN;

  useTick(mine);

  const log = (
    <Button size="sm" variant="outline" className={cn(!done && "-ml-px rounded-l-none")} onClick={onLog}>
      <Icon name="Clock" aria-hidden /> Списать
    </Button>
  );

  if (done) return log;

  const toggle = () => {
    if (busy) return;

    const before = timer;

    if (mine) {
      onTimer(null);
      void write(["timer", "stop", "--task", String(taskId)], undefined, undefined, onChanged).then(
        (ok) => !ok && onTimer(before),
      );
    } else {
      onTimer({ person: null, startedAt: new Date().toISOString(), mine: true });
      void write(["timer", "start", "--task", String(taskId)], "Таймер Weeek запущен").then((ok) => !ok && onTimer(before));
    }
  };

  return (
    <div className="inline-flex" role="group" aria-label="Время">
      {mine && !Number.isNaN(start) ? (
        <Button
          size="sm"
          variant="outline"
          className="min-w-[8.5rem] rounded-r-none border-sky-500/50 font-mono tabular-nums text-sky-600 dark:text-sky-400"
          aria-label="Остановить таймер Weeek — время спишется само"
          onClick={toggle}
        >
          <span className="size-2 rounded-full bg-sky-500 motion-safe:animate-pulse" aria-hidden /> {clock(Date.now() - start)} · Стоп
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="rounded-r-none"
          aria-label={timer?.person ? `Запустить таймер Weeek (сейчас идёт у ${timer.person})` : "Запустить таймер Weeek"}
          onClick={toggle}
        >
          <Icon name="Play" aria-hidden /> Старт
        </Button>
      )}
      {log}
    </div>
  );
}

/** Мой идущий таймер Weeek в шапке раздела: какая задача и сколько. */
export function TimerChip({ onOpen }: { onOpen: (id: number) => void }) {
  const q = useEwk<{ items: Array<{ taskId: number; title: string; startedAt: string }> }>(["timer", "show"]);
  const { reload } = q;
  const timer = q.data?.items?.[0];

  useTick(Boolean(timer));
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && reload(), 60_000);

    return () => clearInterval(t);
  }, [reload]);

  if (!timer) return null;

  return (
    <button
      type="button"
      onClick={() => onOpen(timer.taskId)}
      className="inline-flex h-8 max-w-72 items-center gap-2 rounded-md border border-sky-500/50 px-2.5 text-sm text-sky-600 hover:bg-state-hover dark:text-sky-400"
      title={`Таймер Weeek: #${timer.taskId} ${timer.title}`}
    >
      <span className="size-2 rounded-full bg-sky-500 motion-safe:animate-pulse" aria-hidden />
      <span className="font-mono tabular-nums">{clock(Date.now() - Date.parse(timer.startedAt))}</span>
      <span className="truncate text-muted-foreground">#{timer.taskId}</span>
    </button>
  );
}

// ── списать время или исправить свою запись ──

const QUICK = ["15м", "30м", "1ч", "2ч", "4ч"];
const BACK_DAYS = 14;
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function LogDialog({
  taskId,
  open,
  entry,
  onClose,
  onDone,
}: {
  taskId: number;
  open: boolean;
  /** Своя запись — исправить её, а не добавить новую. */
  entry?: TimeEntry | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { write, busy } = useWrite();
  const [value, setValue] = useState("");
  const [date, setDate] = useState(todayIso());
  const [overtime, setOvertime] = useState(false);

  useEffect(() => {
    if (open) {
      setValue(entry ? fmtMin(entry.minutes).replace(/\s/g, "") : "");
      setDate(entry?.date ?? todayIso());
      setOvertime(entry?.overtime ?? false);
    }
  }, [open, entry]);

  const submit = () => {
    if (busy) return;

    const how = value.trim().replace(/\s+/g, "");
    const argv = entry?.id
      ? [
          "time",
          "update",
          entry.id,
          "--duration",
          how,
          "--date",
          date,
          ...(overtime !== entry.overtime ? [overtime ? "--overtime" : "--no-overtime"] : []),
        ]
      : ["time", "add", "--task", String(taskId), "--duration", how, "--date", date, ...(overtime ? ["--overtime"] : [])];

    void write(argv, entry ? "Запись исправлена" : undefined, undefined, () => {
      onClose();
      onDone();
    });
  };

  const today = new Date();
  const earliest = new Date(today.getTime() - BACK_DAYS * 86_400_000);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[min(26rem,94vw)] gap-5">
        <div className="space-y-1">
          <DialogTitle>{entry ? "Исправить запись" : "Списать время"}</DialogTitle>
          <DialogDescription>
            {entry
              ? `Было ${fmtMin(entry.minutes)} за ${new Date(entry.date).toLocaleDateString("ru-RU")}.`
              : `Запишется на вас в задачу #${taskId}. Можно за последние ${BACK_DAYS} дней.`}
          </DialogDescription>
        </div>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) submit();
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
            <Button type="button" variant="ghost" onClick={onClose}>
              Отмена
            </Button>
            <Button type="submit" disabled={busy || !value.trim()}>
              {busy ? "Сохраняю…" : entry ? "Сохранить" : "Списать"}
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
    const back = here ? ["task", "move", id, "--status", String(here.id)] : null;
    const backPatch: MovePatch = here ? { column: here.name, columnId: here.id, board: board?.name, boardId: board?.id } : {};

    if (task.done) {
      out.push({
        key: "reopen",
        group: "quick",
        label: "Открыть снова",
        icon: "ArrowReloadHorizontal",
        argv: ["task", "reopen", id],
        patch: { done: false },
        ok: "Задача снова открыта",
        undo: { argv: [["task", "done", id]], patch: { done: true } },
      });
    } else {
      if (review && review.id !== task.columnId) {
        out.push({
          key: "review",
          group: "quick",
          label: "На проверку",
          dot: STATUS_DOT["на проверке"],
          argv: ["task", "move", id, "--status", String(review.id)],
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
        argv: done ? ["task", "done", id, "--status", String(done.id)] : ["task", "done", id],
        patch: done ? { done: true, column: done.name, columnId: done.id } : { done: true },
        ok: "Задача выполнена",
        undo: {
          argv: [["task", "reopen", id], ...(done && back && done.id !== here?.id ? [back] : [])],
          patch: { done: false, ...backPatch },
        },
      });

      if (done && done.id !== task.columnId) {
        out.push({
          key: "done-here",
          group: "quick",
          label: "Выполнена, колонку не менять",
          icon: "Check",
          argv: ["task", "done", id],
          patch: { done: true },
          ok: "Задача выполнена",
          undo: { argv: [["task", "reopen", id]], patch: { done: false } },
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
        argv: ["task", "move", id, "--status", String(c.id)],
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
        argv: ["task", "move", id, "--board", String(b.id)],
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
