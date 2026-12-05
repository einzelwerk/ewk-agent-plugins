# Установка в Claude Code

## Если плагин уже стоит в claude.ai

Плагины из аккаунта claude.ai сами появляются в Claude Code, если вы вошли в Claude Code тем же аккаунтом (`/login`; нужна версия 2.1.273 или новее). Проверьте командой `/plugin`: в списке должен быть **ewk-wiki**. Если он есть, переходите к шагу 2.

## 1. Установите плагин

```bash
claude plugin marketplace add einzelwerk/ewk-agent-plugins
claude plugin install ewk-wiki@einzelwerk
```

## 2. Войдите в wiki

В сессии Claude Code:

1. Выполните `/mcp`.
2. Выберите сервер `wiki` (может отображаться как `plugin:ewk-wiki:wiki`) → **Authenticate**.
3. В браузере войдите через **EWK ID** и разрешите доступ.

Так же войдите в `ewk-hub` (`plugin:ewk-wiki:ewk-hub`) — это доступ к задачам Weeek через EWK Hub. Он не обязателен.

<!-- screenshot: images/claude-code-mcp.png (список /mcp с сервером wiki) -->

## 3. Укажите папку проекта (необязательно)

Агент сам находит папку проекта по имени репозитория. Чтобы он не гадал, добавьте в `CLAUDE.md` (или `AGENTS.md`) репозитория строку:

```
Папка в wiki: Пряник / Мерчендайзинг
```

Формат: `Клиент / Проект`. Если у клиента один проект, достаточно `Клиент`, например `Папка в wiki: Ticketo`.

## Обновления

Плагин обновляется вместе с маркетплейсом. Обновить вручную: `claude plugin marketplace update einzelwerk`.
