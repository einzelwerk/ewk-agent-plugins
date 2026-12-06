// Снимает tools/list с MCP-сервера EWK Hub без запуска сервера и без базы — для plugins/ewk/evals/mocks/hub/_tools.json.
// Нужен исходный код Hub с установленными зависимостями. Запуск из папки Hub:
//   cd <ewk-hub> && npx tsx <этот репозиторий>/scripts/gen-hub-tools.mts > <этот репозиторий>/plugins/ewk/evals/mocks/hub/_tools.json
// Права человека — PERMS (по умолчанию hub:read,hub:github.read: без Coolify, как в мире evals).
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const hub = process.cwd();
const from = (p: string) => import(pathToFileURL(join(hub, p)).href);

const { Client } = await from("node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js");
const { InMemoryTransport } = await from("node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js");
const { buildRegistry } = await from("src/commands/index.ts");
const { buildMcpServer } = await from("src/mcp/server.ts");

const person = {
  id: "p1",
  sub: "s1",
  email: "dev@example.com",
  name: "Dev",
  role: "backend_developer",
  services: [],
  permissions: (process.env.PERMS ?? "hub:read,hub:github.read").split(","),
  weeekUserId: "u1",
};

const server = buildMcpServer(buildRegistry(), { person, via: "mcp", deps: {} });
const [a, b] = InMemoryTransport.createLinkedPair();

await server.connect(a);
const client = new Client({ name: "gen-hub-tools", version: "0" });

await client.connect(b);
process.stdout.write(JSON.stringify({ tools: (await client.listTools()).tools }, null, 1) + "\n");
process.exit(0);
