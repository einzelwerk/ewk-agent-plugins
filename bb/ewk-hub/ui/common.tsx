// Общие элементы страницы: секции, метрики, бейджи, ссылки, загрузка.
import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Markdown, useBbNavigate } from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { initials, usePeople, type Level } from "./data";

export function Section({
  title,
  right,
  children,
  bare,
}: {
  title: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  bare?: boolean;
}) {
  return (
    <section className="space-y-2">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {right}
      </div>
      {bare ? children : <div className="rounded-lg border border-border bg-card">{children}</div>}
    </section>
  );
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("p-4 text-sm text-muted-foreground", className)}>{children}</p>;
}

export function Loading({ what }: { what: string }) {
  return <Muted>Загружаю {what}…</Muted>;
}

export function ErrorBox({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap p-4 text-sm text-destructive">{text}</p>;
}

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

export const LEVEL: Record<Level, { label: string; plural: string; className: string; icon: string; iconClass: string }> = {
  error: { label: "Ошибка", plural: "Ошибки", className: "border-destructive/50 text-destructive", icon: "CircleX", iconClass: "text-destructive" },
  warning: {
    label: "Важно",
    plural: "Важно",
    className: "border-amber-500/50 text-amber-600 dark:text-amber-400",
    icon: "AlertTriangle",
    iconClass: "text-amber-500",
  },
  info: { label: "Совет", plural: "Советы", className: "border-border text-muted-foreground", icon: "Info", iconClass: "text-muted-foreground" },
};

export function LevelPill({ level, count }: { level: Level; count?: number }) {
  const l = LEVEL[level];

  return (
    <Pill className={l.className}>
      <Icon name={l.icon} className="size-3" />
      {l.label}
      {count !== undefined ? ` · ${count}` : ""}
    </Pill>
  );
}

/** Внешняя ссылка: bb откроет её в браузере. */
export function Ext({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const nav = useBbNavigate();

  return (
    <a
      href={href}
      className={cn("text-foreground underline-offset-4 hover:underline", className)}
      onClick={(e) => {
        e.stopPropagation();
        if (nav.openUrl(href)) e.preventDefault();
      }}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  );
}

const SIZE = { xs: "size-5 text-[9px]", sm: "size-6 text-[10px]", md: "size-8 text-xs" } as const;

/** Аватар человека: фото из Weeek, иначе инициалы. */
export function Avatar({ name, size = "sm", className }: { name: string; size?: keyof typeof SIZE; className?: string }) {
  const people = usePeople();
  const url = people?.find((p) => p.name === name)?.avatar;
  const [broken, setBroken] = useState(false);

  return url && !broken ? (
    <img
      src={url}
      alt={name}
      title={name}
      onError={() => setBroken(true)}
      className={cn("shrink-0 rounded-full object-cover ring-2 ring-background", SIZE[size], className)}
    />
  ) : (
    <span
      title={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-muted font-medium text-foreground ring-2 ring-background",
        SIZE[size],
        className,
      )}
    >
      {initials(name) || "?"}
    </span>
  );
}

/** Человек: аватар + имя. */
export function PersonChip({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 align-middle", className)}>
      <Avatar name={name} size="xs" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Строка свойства в боковой панели: подпись слева, значение справа. */
export function Prop({ label, icon, children }: { label: string; icon?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] items-start gap-2 py-1.5 text-sm">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        {icon ? <Icon name={icon} className="size-3.5" /> : null}
        {label}
      </span>
      <span className="min-w-0 text-foreground">{children}</span>
    </div>
  );
}

/** Поле поиска: иконка, подсказка, крестик очистки. */
export function SearchField({
  value,
  onChange,
  placeholder,
  className,
  autoFocus,
  onKeyDown,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className={cn("relative", className)}>
      <Icon name="Search" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="h-8 w-full rounded-md border border-input bg-transparent pl-8 pr-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
      />
      {value ? (
        <button
          type="button"
          aria-label="Очистить"
          onClick={() => onChange("")}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          <Icon name="CircleX" className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

const URL_RE = /(https?:\/\/[^\s)]+)/g;
const MD_RE = /(^|\n)\s*([-*+] |\d+\. |#{1,6} |> |```)|\[[^\]]+\]\(|\*\*|`/;

/**
 * Текст из Weeek: упоминания людей — чипами с аватаром, ссылки — ссылками.
 * Абзацы с разметкой Markdown рендерит bb (как сообщения чата).
 */
export function RichText({ text }: { text: string }) {
  const people = usePeople();
  const names = useMemo(
    () => (people ?? []).map((p) => p.name).filter((n) => n.length >= 5).sort((a, b) => b.length - a.length),
    [people],
  );
  const nameRe = useMemo(
    () => (names.length ? new RegExp(`@?(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g") : null),
    [names],
  );

  const inline = (para: string) => {
    const out: ReactNode[] = [];
    let k = 0;

    for (const chunk of para.split(URL_RE)) {
      if (URL_RE.test(chunk)) {
        URL_RE.lastIndex = 0;
        out.push(
          <Ext key={k++} href={chunk} className="break-all underline">
            {chunk.replace(/^https?:\/\//, "").slice(0, 60)}
          </Ext>,
        );
        continue;
      }

      if (!nameRe) {
        out.push(chunk);
        continue;
      }

      let last = 0;

      for (const m of chunk.matchAll(nameRe)) {
        if (m.index! > last) out.push(chunk.slice(last, m.index));
        out.push(
          <span key={k++} className="mx-0.5 inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pl-0.5 pr-2 align-middle text-xs font-medium">
            <Avatar name={m[1]!} size="xs" className="ring-0" />
            {m[1]}
          </span>,
        );
        last = m.index! + m[0].length;
      }

      out.push(chunk.slice(last));
    }

    return out;
  };

  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {text.split(/\n{2,}/).map((para, i) =>
        MD_RE.test(para) ? (
          <Markdown key={i} content={para} />
        ) : (
          <p key={i} className="whitespace-pre-wrap break-words">
            {inline(para)}
          </p>
        ),
      )}
    </div>
  );
}

/** Вкладки-переключатель. */
export function Tabs<T extends string>({
  value,
  items,
  onChange,
}: {
  value: T;
  items: Array<{ id: T; label: ReactNode }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          onClick={() => onChange(i.id)}
          className={cn(
            "rounded-md px-3 py-1 text-sm transition-colors",
            value === i.id ? "bg-state-active text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}
