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

  /** Любая команда ewk на чтение, например ["task", "show", "123", "--json"]. */
  "ewk.run": { input: z.object({ argv: z.array(z.string().max(2000)).max(50) }).strict(), output: runResult },

  /**
   * Запись по кнопке человека: только команды из списка (комментарий в Weeek, связь репозитория,
   * папка в wiki). Агентам этот метод недоступен — у них инструмент только на чтение.
   */
  "ewk.write": {
    // stdin — ввод команды: ключ Weeek для ["me", "weeek-token", "set"] (в argv секреты не кладём).
    input: z
      .object({ argv: z.array(z.string().max(10_000)).min(2).max(20), stdin: z.string().max(20_000).optional() })
      .strict(),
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

  /**
   * Запустить тред из встроенного композера bb (выбор папки, модели, окружения — там же).
   * request — NewThreadRequest как есть; плагин добавляет название и метку задачи.
   */
  "thread.spawn": {
    input: z
      .object({
        request: z.record(z.string(), z.unknown()),
        kind: threadKind,
        taskId: z.number().int().positive().nullable(),
        title: z.string().max(500),
      })
      .strict(),
    output: z.object({ threadId: z.string() }),
  },

  /** Куда клонировать репозитории и какие репозитории уже есть локально. */
  "folders.info": {
    input: z.null(),
    output: z.object({ base: z.string() }),
  },

  /**
   * Склонировать репозиторий einzelwerk/<repo> в <base>/<repo> и добавить его проектом bb.
   * Ничего не перезаписывает: если папка уже есть и это тот же репозиторий — просто добавляет проект.
   */
  "folders.clone": {
    input: z
      .object({
        repo: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
        weeekProjectId: z.number().int().positive().nullable(),
      })
      .strict(),
    output: z.object({ bbProjectId: z.string(), path: z.string(), cloned: z.boolean() }),
  },

  /** Задача Weeek треда: запущен из плагина, привязан сам (ревьюер под исполнителем, W-id) или вручную. */
  "thread.task": {
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: z.object({ taskId: z.number().nullable(), kind: z.string().nullable() }),
    tags: () => ["thread-tasks"],
  },

  /** Задачи сразу многих тредов (канбан, окно задачи, строки списка тредов): { threadId: taskId }. */
  "thread.tasks": {
    input: z.object({ threadIds: z.array(z.string().min(1)).max(1000) }).strict(),
    output: z.object({ links: z.record(z.string(), z.number()) }),
    tags: () => ["thread-tasks"],
  },

  /** Привязать тред к задаче или отвязать (taskId = null): пишется только в метаданные треда в bb. */
  "thread.link": {
    input: z.object({ threadId: z.string().min(1), taskId: z.number().int().positive().nullable() }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
});
