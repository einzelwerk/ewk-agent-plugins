// Контракт RPC между страницей плагина (app.tsx) и его сервером (server.ts).
// Лежит отдельно: живым хукам useRpcQuery он нужен во время выполнения.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const runResult = z.object({
  stdout: z.string(),
  stderr: z.string(),
  exitCode: z.number(),
  data: z.unknown(),
});
export type RunResult = z.infer<typeof runResult>;

export const authStatus = z.object({
  hubUrl: z.string(),
  connected: z.boolean(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  error: z.string().nullable(),
});
export type AuthStatus = z.infer<typeof authStatus>;

export const projectRow = z.object({
  id: z.number(),
  name: z.string(),
  client: z.string().nullable(),
  openTasks: z.number(),
  inactive: z.boolean(),
  access: z.string(),
  repos: z.array(z.string()),
  issues: z.number(),
});
export type ProjectRow = z.infer<typeof projectRow>;

export const threadKind = z.enum(["estimate", "spec", "take", "custom"]);
export type ThreadKind = z.infer<typeof threadKind>;

export const rpcContract = defineRpcContract({
  "auth.status": { input: z.null(), output: authStatus, tags: () => ["auth"] },
  "auth.start": { input: z.null(), output: z.object({ url: z.string() }) },
  "auth.logout": { input: z.null(), output: z.object({ ok: z.boolean() }) },

  /** Любая команда ewk на чтение, например ["weeek", "task", "123", "--json"]. */
  "ewk.run": { input: z.object({ argv: z.array(z.string().max(2000)).max(50) }).strict(), output: runResult },

  /**
   * Запись по кнопке человека: только команды из списка (комментарий в Weeek, связь репозитория,
   * папка в wiki). Агентам этот метод недоступен — у них инструмент только на чтение.
   */
  "ewk.write": {
    input: z.object({ argv: z.array(z.string().max(10_000)).min(2).max(20) }).strict(),
    output: runResult,
  },

  /** Список проектов для главной страницы: проекты + репозитории + число отклонений doctor. */
  "projects.overview": {
    input: z.object({ all: z.boolean() }).strict(),
    output: z.object({ projects: z.array(projectRow), notes: z.array(z.string()) }),
    tags: () => ["projects"],
  },

  /** Связь проекта Weeek с проектом bb (папкой репозитория), чтобы запускать агента в нужном месте. */
  "links.get": {
    input: z.object({ weeekProjectId: z.number() }).strict(),
    output: z.object({ bbProjectId: z.string().nullable() }),
    tags: ({ weeekProjectId }) => [`link:${weeekProjectId}`],
  },
  "links.set": {
    input: z.object({ weeekProjectId: z.number(), bbProjectId: z.string().nullable() }).strict(),
    output: z.object({ ok: z.boolean() }),
  },

  /** Запустить тред агента по задаче Weeek в проекте bb. */
  "thread.start": {
    input: z
      .object({
        bbProjectId: z.string().min(1),
        kind: threadKind,
        taskId: z.number().int().positive().nullable(),
        title: z.string().max(500),
        /** Для kind = custom: готовое задание (например, исправление из doctor). */
        prompt: z.string().max(20_000).optional(),
      })
      .strict(),
    output: z.object({ threadId: z.string() }),
  },

  /** Задача Weeek, по которой запущен тред (если запущен из плагина). */
  "thread.task": {
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: z.object({ taskId: z.number().nullable(), kind: z.string().nullable() }),
  },
});
