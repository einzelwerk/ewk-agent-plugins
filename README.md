# EWK Agent Plugins

Плагины Einzelwerk для AI-агентов: Claude (claude.ai, Desktop, Claude Code) и ChatGPT.

## ewk-wiki

Агент пишет документацию по проектам в командную wiki [wiki.einzelwerk.cloud](https://wiki.einzelwerk.cloud) (Outline), а не в Claude Artifacts, ChatGPT Canvas и подобные сервисы.

Что внутри:
- подключение к MCP-серверу wiki `https://wiki.einzelwerk.cloud/mcp`. Каждый входит своим аккаунтом через EWK ID, токены не нужны;
- скилл [`project-docs`](plugins/ewk-wiki/skills/project-docs/SKILL.md): что писать в wiki, куда и как.

Документы попадают в личный раздел пользователя, в папку текущего проекта.

## Установка

### Claude: claude.ai и Claude Desktop

1. Customize → Plugins → Add → **Add marketplace** → `einzelwerk/ewk-agent-plugins`.
2. Установите плагин **EWK Wiki**.
3. На странице плагина в разделе Connectors нажмите **Connect** и войдите через EWK ID.

Плагины, установленные в аккаунте claude.ai, автоматически появляются и в Claude Code, если вход в Claude Code выполнен тем же аккаунтом.

### Claude Code

Если плагин не приехал из аккаунта claude.ai:

```bash
claude plugin marketplace add einzelwerk/ewk-agent-plugins
claude plugin install ewk-wiki@einzelwerk
```

Затем в сессии выполните `/mcp` → `wiki` → авторизуйтесь через EWK ID.

### ChatGPT (веб)

1. Plugins → Добавить → **Добавить пользовательский сервер MCP**: название `EWK Wiki`, адрес `https://wiki.einzelwerk.cloud/mcp`, авторизация OAuth → вход через EWK ID.
2. Plugins → Добавить → **Загрузить архив плагина** → [ewk-wiki-chatgpt.zip](https://github.com/einzelwerk/ewk-agent-plugins/releases/download/chatgpt/ewk-wiki-chatgpt.zip). Это скиллы, тот же текст, что и для Claude.

MCP-сервер в архив не входит: в ChatGPT плагин со встроенным MCP помечается «Desktop only» и не работает в вебе.

## Разработка

- Скиллы лежат в `plugins/ewk-wiki/skills/<имя>/SKILL.md`. Для Claude и ChatGPT это один и тот же текст.
- Проверка: `claude plugin validate .` и `claude plugin validate plugins/ewk-wiki`.
- Архив для ChatGPT собирается GitHub Action при изменении скиллов и выкладывается в релиз [`chatgpt`](https://github.com/einzelwerk/ewk-agent-plugins/releases/tag/chatgpt). Локальная сборка: `scripts/build-chatgpt.sh`.
- Изменения вносятся через pull request с review. Скиллы — это инструкции для агентов всех сотрудников.
- Не кладите в репозиторий внутренние детали: имена клиентов, адреса внутренних сервисов, данные людей. Репозиторий публичный. Такие вещи живут в wiki.
