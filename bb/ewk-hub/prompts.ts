// Тексты заданий агенту по задаче Weeek — общие для сервера и страницы плагина.
import type { ThreadKind } from "./contract";

/** Текст задания для агента по задаче Weeek. */
export function threadPrompt(kind: Exclude<ThreadKind, "custom">, taskId: number, title: string): string {
  const task = `задачу Weeek #${taskId}${title ? ` «${title}»` : ""}`;

  switch (kind) {
    case "estimate":
      return (
        `Оцени ${task}. Прочитай карточку с комментариями и файлами (ewk weeek task ${taskId} --comments), ` +
        `найди похожие задачи с фактическим временем (ewk weeek tasks similar … --with-fact) и посмотри код этого репозитория. ` +
        `Оценку сохрани в wiki по правилам скилла оценки и оставь в задаче комментарий со ссылкой.`
      );
    case "spec":
      return (
        `Оформи ТЗ по ${task.replace("задачу", "задаче")}. Прочитай карточку с комментариями и файлами ` +
        `(ewk weeek task ${taskId} --comments), посмотри код этого репозитория, сохрани ТЗ в wiki в папку проекта ` +
        `и оставь в задаче комментарий со ссылкой.`
      );
    case "take":
      return (
        `Возьми в работу ${task}. Прочитай карточку с комментариями и файлами (ewk weeek task ${taskId} --comments), ` +
        `разберись в коде и предложи план. Ветку назови по стандарту: тип/кратко-w-${taskId} от dev ` +
        `(feat, fix, refactor, perf, chore, docs, test). Коммиты: тип(область): что сделано (W-${taskId}).`
      );
  }
}
