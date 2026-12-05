# Установка в claude.ai и Claude Desktop

Займёт около 3 минут. Плагин ставится в аккаунт Claude и работает в веб-версии, в приложении Claude Desktop и в Claude Code (если в нём вы вошли тем же аккаунтом).

## 1. Добавьте маркетплейс

1. Откройте [claude.ai/customize/plugins](https://claude.ai/customize/plugins) или в Claude Desktop: **Customize → Plugins**.
2. Нажмите **Add** → **Add marketplace**.
3. Вставьте `einzelwerk/ewk-agent-plugins` и подтвердите.

<!-- screenshot: images/claude-add-marketplace.png (меню Add с пунктом Add marketplace и заполненным полем) -->

## 2. Установите плагин

В списке плагинов маркетплейса `einzelwerk` найдите **EWK Wiki** и нажмите **Install**.

<!-- screenshot: images/claude-install-plugin.png (карточка EWK Wiki с кнопкой Install) -->

## 3. Подключите wiki

1. Откройте страницу плагина **EWK Wiki**.
2. В разделе **Connectors** у `wiki` нажмите **Connect**.
3. Откроется вход в wiki. Нажмите вход через **EWK ID** (если вы уже вошли в EWK ID, это одно нажатие) и разрешите доступ.

<!-- screenshot: images/claude-connect.png (раздел Connectors на странице плагина) -->
<!-- screenshot: images/wiki-oauth-consent.png (экран «Разрешить доступ» в wiki) -->

## 4. Проверьте

Напишите в новом чате:

> Оформи план релиза для проекта Ticketo: сначала бэкенд, потом фронтенд, потом сканер.

Агент найдёт в коллекции «Проекты» папку `Ticketo` (или создаст её), положит туда документ «План: …» и пришлёт ссылку.

В разделе Connectors плагина есть и `ewk-hub` — подключение к Weeek через EWK Hub. Подключите его так же (Connect → EWK ID), чтобы агент видел задачи и делал оценки по истории.

Если не получилось, смотрите [troubleshooting.md](troubleshooting.md).
