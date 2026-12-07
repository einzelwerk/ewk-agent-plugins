# EWK Agent Plugins

Плагины Einzelwerk для AI-агентов: Claude (claude.ai, Desktop, Claude Code), ChatGPT и bb.

Главный плагин — **EWK**. С ним агент сохраняет документы по проектам (ТЗ, оценки, планы, отчёты, аналитику) в командную wiki [wiki.einzelwerk.cloud](https://wiki.einzelwerk.cloud), а не в Claude Artifacts, ChatGPT Canvas и подобные сервисы. Всё идёт через один коннектор — EWK Hub: через него агент работает с wiki, видит задачи Weeek и оценивает работу по истории похожих задач.

## Быстрый старт

Вход везде через **EWK ID**. Токены и ключи не нужны.

| Где работаете | Что сделать | Подробно |
|---|---|---|
| claude.ai, Claude Desktop | Customize → Plugins → Add marketplace → `einzelwerk/ewk-agent-plugins` → установить **EWK** → Connect | [docs/install-claude.md](docs/install-claude.md) |
| Claude Code | `claude plugin marketplace add einzelwerk/ewk-agent-plugins` и `claude plugin install ewk@einzelwerk`, затем `/mcp` → `plugin:ewk:hub` → войти | [docs/install-claude-code.md](docs/install-claude-code.md) |
| bb | `bb plugin install git:https://github.com/einzelwerk/ewk-agent-plugins.git@main --plugin ewk-hub`, затем раздел **EWK** → «Подключить» | [bb/ewk-hub/README.md](bb/ewk-hub/README.md) |
| ChatGPT (веб) | Добавить MCP-сервер `https://hub.einzelwerk.cloud/mcp` и загрузить [архив плагина](https://github.com/einzelwerk/ewk-agent-plugins/releases/download/chatgpt/ewk-chatgpt.zip) | [docs/install-chatgpt.md](docs/install-chatgpt.md) |

Проверка: попросите агента «Оформи ТЗ на …» и укажите проект. В ответе будет ссылка на документ в wiki. Что ещё умеет агент — в [docs/usage.md](docs/usage.md).

## Документация

- [Как пользоваться](docs/usage.md): примеры запросов и куда попадают документы.
- [Если что-то не работает](docs/troubleshooting.md).
- [Как это устроено](docs/how-it-works.md): вход, доступы, что видит агент.
- Правила для агента: [документы в wiki](plugins/ewk/skills/ewk-wiki/SKILL.md), [ТЗ](plugins/ewk/skills/ewk-spec/SKILL.md), [оценка](plugins/ewk/skills/ewk-estimate/SKILL.md), [отчёт](plugins/ewk/skills/ewk-report/SKILL.md), разработка: [фикс](plugins/ewk/skills/ewk-fix/SKILL.md), [фича](plugins/ewk/skills/ewk-feature/SKILL.md), [хотфикс](plugins/ewk/skills/ewk-hotfix/SKILL.md), [релиз](plugins/ewk/skills/ewk-release/SKILL.md).
- [Как менять плагин](CONTRIBUTING.md): для тех, кто правит скиллы.

## Состав репозитория

```
.claude-plugin/marketplace.json   маркетплейс einzelwerk для Claude
plugins/ewk/                 плагин EWK
  .claude-plugin/plugin.json      манифест
  .mcp.json                       подключение к EWK Hub (MCP)
  skills/ewk-*/SKILL.md           скиллы (копия — в bb/ewk-hub/skills):
                                  маршруты ewk-hotfix, ewk-fix, ewk-feature, ewk-release;
                                  шаги ewk-debug, ewk-pr, ewk-review, ewk-api-note, ewk-grill, ewk-plan, ewk-research;
                                  документы ewk-wiki, ewk-spec, ewk-estimate, ewk-report
  evals/                          тесты поведения агента
bb/ewk-hub/                       плагин для bb: проекты, задачи, doctor, запуск агента по задаче
.bb/plugins.json                  список плагинов для bb plugin install
chatgpt/plugin.json               манифест архива для ChatGPT
scripts/build-chatgpt.sh          сборка архива для ChatGPT
scripts/gen-eval-mocks.py         сборка заглушек Hub для тестов из scripts/eval-world/
docs/                             инструкции
```
