// Клиент EWK Hub для сервера плагина: вход через EWK ID (OAuth 2.1 + PKCE, как у CLI `ewk`)
// и выполнение команд `ewk` через REST Hub. Токены лежат в папке плагина (0600) и никуда не уходят.
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunResult } from "./contract";

interface Credentials {
  url: string;
  clientId: string;
  redirectUri: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

interface Pending {
  state: string;
  verifier: string;
  clientId: string;
  redirectUri: string;
  url: string;
  until: number;
}

interface AsMetadata {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint: string;
  revocation_endpoint?: string;
}

export class HubError extends Error {}

/** Предел ответа Hub на один вызов. */
const TIMEOUT_MS = 120_000;
/** Вызов с --wait: Hub ждёт деплой до 4 минут (WAIT.maxMs в Hub), CLI ждёт ответа 300 с. */
const WAIT_TIMEOUT_MS = 300_000;

/** Инструменты агента по данным Hub. */
export interface AgentTools {
  /** ewk_read, ewk_write, ewk_file → описание. */
  descriptions: Record<string, string>;
  /** Команды только для чтения: «task show», «resource logs»… */
  reads: string[];
}

/** Кто вызывает: человек (кнопки страницы, CLI bb) или агент bb (инструменты, контекст упоминаний, слежка за деплоем). */
export type Caller = "user" | "agent";

export class Hub {
  private pending: Pending | null = null;

  constructor(
    private readonly dir: string,
    private readonly hubUrl: () => Promise<string>,
  ) {}

  private get file() {
    return join(this.dir, "credentials.json");
  }

  private load(): Credentials | null {
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as Credentials;
    } catch {
      return null;
    }
  }

  private save(c: Credentials | null) {
    if (!c) {
      rmSync(this.file, { force: true });

      return;
    }

    writeFileSync(this.file, JSON.stringify(c), { mode: 0o600 });
    chmodSync(this.file, 0o600);
  }

  private async meta(url: string): Promise<AsMetadata> {
    const res = await fetch(new URL("/.well-known/oauth-authorization-server", url), {
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) throw new HubError(`Hub недоступен: ${res.status}`);

    return (await res.json()) as AsMetadata;
  }

  /** Начать вход: вернуть адрес, который человек откроет в браузере. */
  async start(redirectUri: string): Promise<string> {
    const url = await this.hubUrl();
    const meta = await this.meta(url);
    const old = this.load();

    // Клиент OAuth регистрируем один раз на адрес возврата.
    let clientId = old && old.url === url && old.redirectUri === redirectUri ? old.clientId : null;

    if (!clientId) {
      const reg = await fetch(meta.registration_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "EWK Hub для bb",
          redirect_uris: [redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        }),
        signal: AbortSignal.timeout(15_000),
      });

      if (!reg.ok) throw new HubError(`Hub не зарегистрировал клиента: ${reg.status}`);
      clientId = ((await reg.json()) as { client_id: string }).client_id;
    }

    const verifier = randomBytes(32).toString("base64url");
    const state = randomBytes(16).toString("base64url");

    this.pending = { state, verifier, clientId, redirectUri, url, until: Date.now() + 10 * 60_000 };

    const auth = new URL(meta.authorization_endpoint);

    auth.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      state,
      scope: "hub",
      resource: new URL("/mcp", url).toString(),
    }).toString();

    return auth.toString();
  }

  /** Ответ браузера: проверить state и обменять код на токены. */
  async finish(code: string | undefined, state: string | undefined): Promise<void> {
    const p = this.pending;

    if (!p || !state || state !== p.state || Date.now() > p.until) {
      throw new HubError("Вход устарел или начат не здесь. Нажмите «Подключить» ещё раз.");
    }

    if (!code) throw new HubError("Hub не прислал код входа.");
    this.pending = null;

    const meta = await this.meta(p.url);
    const res = await fetch(meta.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: p.redirectUri,
        client_id: p.clientId,
        code_verifier: p.verifier,
        resource: new URL("/mcp", p.url).toString(),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) throw new HubError(`Hub не выдал токен: ${res.status}`);
    const t = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };

    this.save({
      url: p.url,
      clientId: p.clientId,
      redirectUri: p.redirectUri,
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: Date.now() + t.expires_in * 1000,
    });
  }

  private async fresh(): Promise<Credentials> {
    const c = this.load();

    if (!c) throw new HubError("Не подключено к EWK Hub. Откройте страницу EWK в bb и нажмите «Подключить».");
    if (c.url !== (await this.hubUrl())) throw new HubError("Адрес Hub в настройках изменился — подключитесь заново.");
    if (c.expiresAt - Date.now() > 60_000) return c;

    const meta = await this.meta(c.url);
    const res = await fetch(meta.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: c.refreshToken,
        client_id: c.clientId,
        resource: new URL("/mcp", c.url).toString(),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      // Доступ отозван (например, человека отключили в EWK ID) — забываем токены.
      if (res.status === 400 || res.status === 401) this.save(null);
      throw new HubError("Вход в EWK Hub истёк — подключитесь заново.");
    }

    const t = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
    const next = {
      ...c,
      accessToken: t.access_token,
      refreshToken: t.refresh_token ?? c.refreshToken,
      expiresAt: Date.now() + t.expires_in * 1000,
    };

    this.save(next);

    return next;
  }

  connected(): boolean {
    return this.load() !== null;
  }

  async logout(): Promise<void> {
    const c = this.load();

    this.save(null);
    if (!c) return;

    try {
      const meta = await this.meta(c.url);

      if (meta.revocation_endpoint) {
        await fetch(meta.revocation_endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: c.refreshToken, client_id: c.clientId }),
          signal: AbortSignal.timeout(10_000),
        });
      }
    } catch {
      /* токены уже удалены локально */
    }
  }

  /** Заголовки вызова Hub. Агент bb — X-Ewk-Agent: bb (Hub применит правила агента, как в MCP); человек — без него. */
  private headers(c: Credentials, caller: Caller, write: boolean): Record<string, string> {
    return {
      Authorization: `Bearer ${c.accessToken}`,
      "Content-Type": "application/json",
      "X-Ewk-Access": write ? "write" : "read",
      ...(caller === "agent" ? { "X-Ewk-Agent": "bb" } : {}),
    };
  }

  private async post<T>(
    path: string,
    body: unknown,
    caller: Caller,
    write: boolean,
    signal: AbortSignal | undefined,
    timeoutMs: number,
  ): Promise<T> {
    const c = await this.fresh();
    // Свой предел есть всегда: сигнал инструмента bb отменяет вызов, но сам по себе не истекает.
    const limit = AbortSignal.timeout(timeoutMs);
    const res = await fetch(new URL(path, c.url), {
      method: "POST",
      headers: this.headers(c, caller, write),
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    }).catch((e: unknown) => {
      if (limit.aborted) throw new HubError(`Hub не ответил за ${Math.round(timeoutMs / 1000)} с.`);
      throw e;
    });

    if (res.status === 401) {
      this.save(null);
      throw new HubError("Вход в EWK Hub истёк — подключитесь заново.");
    }

    if (!res.ok) {
      const err = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;

      throw new HubError(`Hub ответил ${res.status}${err ? `: ${err}` : ""}`);
    }

    return (await res.json()) as T;
  }

  /**
   * Выполнить команду ewk (POST /api/run). По умолчанию без записи (X-Ewk-Access: read). write: кнопки человека
   * (список WRITE_COMMANDS) или инструмент агента ewk_write — X-Ewk-Access: write; агенту (X-Ewk-Agent: bb) Hub
   * пишет по правилам MCP: лимиты, пометка агента, «только человек» и --confirm prod / not-mine запрещены.
   * stdin — ввод команды, например ключ для `me weeek-token set`. С --wait (`task review`, `resource deploy`) Hub
   * ждёт деплой до 4 минут внутри вызова — ждём ответа, как CLI, до 5 минут.
   */
  async run(argv: string[], caller: Caller, signal?: AbortSignal, write = false, stdin?: string): Promise<RunResult> {
    const out = await this.post<{ stdout?: string; stderr?: string; exitCode?: number; data?: unknown }>(
      "/api/run",
      stdin === undefined ? { argv } : { argv, stdin },
      caller,
      write,
      signal,
      argv.includes("--wait") ? WAIT_TIMEOUT_MS : TIMEOUT_MS,
    );

    return { stdout: out.stdout ?? "", stderr: out.stderr ?? "", exitCode: out.exitCode ?? 1, data: out.data ?? null };
  }

  /** bash-скрипт в песочнице чтения Hub (POST /api/read) — то же, что ewk_read в MCP: ewk, jq, grep; без записи. */
  async read(script: string, signal?: AbortSignal): Promise<RunResult> {
    const out = await this.post<{ stdout?: string; stderr?: string; exitCode?: number }>(
      "/api/read",
      { script },
      "agent",
      false,
      signal,
      TIMEOUT_MS,
    );

    return { stdout: out.stdout ?? "", stderr: out.stderr ?? "", exitCode: out.exitCode ?? 1, data: null };
  }

  /**
   * Инструменты агента из Hub (GET /api/commands): описания ewk_read, ewk_write, ewk_file — те же тексты, что в MCP,
   * и команды только для чтения (их ewk_write не выполняет, как в MCP).
   */
  async agentTools(): Promise<AgentTools> {
    const c = await this.fresh();
    const res = await fetch(new URL("/api/commands", c.url), {
      headers: { Authorization: `Bearer ${c.accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) throw new HubError(`Hub ответил ${res.status}`);

    const body = (await res.json()) as {
      commands?: Array<{ name: string; access?: string }>;
      tools?: Record<string, { description?: string }>;
    };

    return {
      descriptions: Object.fromEntries(
        Object.entries(body.tools ?? {}).flatMap(([k, v]) => (v.description ? [[k, v.description]] : [])),
      ),
      reads: (body.commands ?? []).filter((x) => x.access === "read").map((x) => x.name),
    };
  }

  /** --json команды: данные или понятная ошибка. */
  async json<T>(argv: string[], caller: Caller = "user"): Promise<T> {
    const r = await this.run([...argv, "--json"], caller);

    if (r.exitCode !== 0) throw new HubError((r.stderr || r.stdout).trim() || `ewk ${argv.join(" ")}: ошибка`);

    return r.data as T;
  }
}

/**
 * Строка одной команды → argv, как splitCommandLine в Hub (src/core/command.ts), которым MCP ewk_write разбирает
 * команду: пробелы и переводы строк делят слова, '…' — как есть, "…" — с экранированием \" \\ \$ \`, \ вне кавычек
 * экранирует следующий знак. Подстановок нет. | ; & < > и ` вне кавычек — ошибка: здесь одна команда.
 */
export function splitCommandLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let word = false;
  let i = 0;

  const unclosed = (q: string) =>
    new HubError(`Не закрыта кавычка ${q}.\n  ewk comment create --task 9540 --text ${q}Готово${q}`);

  while (i < line.length) {
    const ch = line[i]!;

    if (/\s/.test(ch)) {
      if (word) out.push(cur);
      cur = "";
      word = false;
      i++;
      continue;
    }

    word = true;

    if (ch === "'") {
      const end = line.indexOf("'", i + 1);

      if (end < 0) throw unclosed("'");
      cur += line.slice(i + 1, end);
      i = end + 1;
      continue;
    }

    if (ch === '"') {
      for (i++; ; i++) {
        if (i >= line.length) throw unclosed('"');
        const c = line[i]!;

        if (c === '"') break;

        if (c === "\\" && i + 1 < line.length && '"\\$`\n'.includes(line[i + 1]!)) {
          if (line[i + 1] !== "\n") cur += line[i + 1];
          i++;
          continue;
        }

        cur += c;
      }

      i++;
      continue;
    }

    if (ch === "\\") {
      if (i + 1 < line.length && line[i + 1] !== "\n") cur += line[i + 1];
      i += 2;
      continue;
    }

    if ("|;&<>`".includes(ch)) {
      throw new HubError(
        `Знак ${ch} вне кавычек: здесь одна команда без конвейеров и перенаправлений.\n  ewk comment create --task 9540 --text 'Текст со знаком ${ch} в кавычках'`,
      );
    }

    cur += ch;
    i++;
  }

  if (word) out.push(cur);
  if (out[0] === "ewk") out.shift();

  return out;
}
