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

/** Кто вызывает: человек со страницы плагина или агент. Агенту — правила MCP и только чтение. */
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

  /**
   * Выполнить команду ewk. По умолчанию без записи (X-Ewk-Access: read). write: кнопки человека (список
   * WRITE_COMMANDS) или инструмент агента ewk_write (список AGENT_WRITE) — X-Ewk-Access: write; агенту Hub пишет
   * по правилам MCP (X-Ewk-Client: agent): лимиты, пометка агента, «только человек» запрещено.
   * stdin — ввод команды, например ключ для `me weeek-token set`.
   */
  async run(argv: string[], caller: Caller, signal?: AbortSignal, write = false, stdin?: string): Promise<RunResult> {
    const c = await this.fresh();
    const res = await fetch(new URL("/api/run", c.url), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${c.accessToken}`,
        "Content-Type": "application/json",
        "X-Ewk-Client": caller === "agent" ? "agent" : "bb",
        "X-Ewk-Access": write ? "write" : "read",
      },
      body: JSON.stringify(stdin === undefined ? { argv } : { argv, stdin }),
      signal: signal ?? AbortSignal.timeout(60_000),
    });

    if (res.status === 401) {
      this.save(null);
      throw new HubError("Вход в EWK Hub истёк — подключитесь заново.");
    }

    if (!res.ok) throw new HubError(`Hub ответил ${res.status}`);
    const out = (await res.json()) as { stdout?: string; stderr?: string; exitCode?: number; data?: unknown };

    return { stdout: out.stdout ?? "", stderr: out.stderr ?? "", exitCode: out.exitCode ?? 1, data: out.data ?? null };
  }

  /** --json команды: данные или понятная ошибка. */
  async json<T>(argv: string[], caller: Caller = "user"): Promise<T> {
    const r = await this.run([...argv, "--json"], caller);

    if (r.exitCode !== 0) throw new HubError((r.stderr || r.stdout).trim() || `ewk ${argv.join(" ")}: ошибка`);

    return r.data as T;
  }
}

/** Разбор строки команды для агента: кавычки, без подстановок shell. */
export function splitArgs(line: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;

  for (let m = re.exec(line); m; m = re.exec(line)) {
    out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : (m[2] ?? m[3]!));
  }

  if (out[0] === "ewk") out.shift();

  return out;
}
