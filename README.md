# EWK Agent Plugins

Плагины Einzelwerk для AI-агентов: Claude (claude.ai, Desktop, Claude Code) и ChatGPT.

Сейчас здесь один плагин, **EWK Wiki**. С ним агент сохраняет документы по проектам (ТЗ, оценки, планы, отчёты, аналитику) в командную wiki [wiki.einzelwerk.cloud](https://wiki.einzelwerk.cloud), а не в Claude Artifacts, ChatGPT Canvas и подобные сервисы. Через EWK Hub агент видит задачи Weeek и оценивает работу по истории похожих задач.

## Быстрый старт

Вход везде через **EWK ID**. Токены и ключи не нужны.

| Где работаете | Что сделать | Подробно |
|---|---|---|
| claude.ai, Claude Desktop | Customize → Plugins → Add marketplace → `einzelwerk/ewk-agent-plugins` → установить **EWK Wiki** → Connect | [docs/install-claude.md](docs/install-claude.md) |
| Claude Code | `claude plugin marketplace add einzelwerk/ewk-agent-plugins` и `claude plugin install ewk-wiki@einzelwerk`, затем `/mcp` → `wiki` → войти | [docs/install-claude-code.md](docs/install-claude-code.md) |
| ChatGPT (веб) | Добавить MCP-сервер `https://wiki.einzelwerk.cloud/mcp` и загрузить [архив плагина](https://github.com/einzelwerk/ewk-agent-plugins/releases/download/chatgpt/ewk-wiki-chatgpt.zip) | [docs/install-chatgpt.md](docs/install-chatgpt.md) |

Проверка: попросите агента «Оформи ТЗ на …» и укажите проект. В ответе будет ссылка на документ в wiki. Что ещё умеет агент — в [docs/usage.md](docs/usage.md).

## Документация

- [Как пользоваться](docs/usage.md): примеры запросов и куда попадают документы.
- [Если что-то не работает](docs/troubleshooting.md).
- [Как это устроено](docs/how-it-works.md): вход, доступы, что видит агент.
- Правила для агента: [документы в wiki](plugins/ewk-wiki/skills/project-docs/SKILL.md), [ТЗ](plugins/ewk-wiki/skills/writing-spec/SKILL.md), [оценка](plugins/ewk-wiki/skills/estimating/SKILL.md), [отчёт за период](plugins/ewk-wiki/skills/monthly-report/SKILL.md).
- [Как менять плагин](CONTRIBUTING.md): для тех, кто правит скиллы.

## Состав репозитория

```
.claude-plugin/marketplace.json   маркетплейс einzelwerk для Claude
plugins/ewk-wiki/                 плагин EWK Wiki
  .claude-plugin/plugin.json      манифест
  .mcp.json                       подключение к wiki и EWK Hub (MCP)
  skills/project-docs/SKILL.md    куда и как сохранять документы
  skills/writing-spec/SKILL.md    как писать ТЗ
  skills/estimating/SKILL.md      оценка в часах по похожим задачам
  skills/monthly-report/SKILL.md  отчёт за период по коммитам и PR
  evals/                          тесты поведения агента
chatgpt/plugin.json               манифест архива для ChatGPT
scripts/build-chatgpt.sh          сборка архива для ChatGPT
docs/                             инструкции
```
