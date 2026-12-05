// Общие элементы страницы: секции, метрики, бейджи, ссылки, загрузка.
import type { ReactNode } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { initials, type Level } from "./data";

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

export const LEVEL: Record<Level, { label: string; className: string; icon: string }> = {
  error: { label: "Ошибка", className: "border-destructive/50 text-destructive", icon: "CircleX" },
  warning: { label: "Важно", className: "border-amber-500/50 text-amber-600 dark:text-amber-400", icon: "AlertTriangle" },
  info: { label: "Совет", className: "border-border text-muted-foreground", icon: "Info" },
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

/** Карточка метрики: подпись, крупное значение, пояснение. */
export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "warn" }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card p-3">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 truncate text-xl font-semibold tabular-nums", tone === "warn" && "text-destructive")}>
        {value}
      </div>
      {sub ? <div className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span
      title={name}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium text-foreground"
    >
      {initials(name) || "?"}
    </span>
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
