// Тексты заданий агенту по задаче Weeek — общие для сервера и страницы плагина.
import type { ThreadKind } from "./contract";

/** Текст задания для агента по задаче Weeek. */
export function threadPrompt(kind: Exclude<ThreadKind, "custom">, taskId: number, title: string): string {
  const task = `задачу Weeek #${taskId}${title ? ` «${title}»` : ""}`;

  // Коротко и по-человечески: текст видят в композере. Карточка задачи уходит агенту отдельно (упоминание #id),
  // а как читать Weeek, искать похожие и писать в wiki — агент знает из инструкций EWK Hub и скиллов.
  switch (kind) {
    case "estimate":
      return `Оцени ${task} по скиллу ewk-estimate. Оценку сохрани в wiki, ссылку оставь комментарием в задаче.`;
    case "spec":
      return `Напиши ТЗ по ${task.replace("задачу", "задаче")} по скиллу ewk-spec. ТЗ сохрани в wiki в папку проекта, ссылку оставь комментарием в задаче.`;
    case "take":
      return (
        `Возьми в работу ${task}: баг — по скиллу ewk-fix, новая функция или доработка — по ewk-feature. ` +
        `Дальше — до «На проверке». В main вливаю только я.`
      );
  }
}
