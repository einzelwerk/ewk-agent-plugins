// Запасной путь уведомлений: если плагин bb push-notifications выключен или не доставил —
// сервер плагина присылает событие сюда, и открытые окна bb показывают тост.
import { useRealtime } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";

const CHANNEL = "ewk-hub-events";
const SHOWN = "ewk-hub-last-toast";

export function EventToasts() {
  useRealtime(CHANNEL, (payload: unknown) => {
    const n = payload as { level?: "error" | "warning" | "ok"; title?: string; body?: string };

    if (!n?.title) return;

    // Несколько окон — один тост: кто первый записал отметку, тот и показывает.
    const key = `${n.title}|${n.body ?? ""}`;

    try {
      const prev = JSON.parse(localStorage.getItem(SHOWN) ?? "null") as { key: string; at: number } | null;

      if (prev && prev.key === key && Date.now() - prev.at < 30_000) return;
      localStorage.setItem(SHOWN, JSON.stringify({ key, at: Date.now() }));
    } catch {
      /* без localStorage — покажем в каждом окне */
    }

    const show = n.level === "error" ? toast.error : n.level === "warning" ? toast.warning : toast.success;

    show(n.title, { description: n.body || undefined, duration: n.level === "ok" ? 6000 : 15000 });
  });

  return null;
}
