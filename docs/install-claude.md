# Установка в claude.ai и Claude Desktop

Займёт около 3 минут. Плагин ставится в аккаунт Claude и работает в веб-версии, в приложении Claude Desktop и в Claude Code (если в нём вы вошли тем же аккаунтом).

## 1. Добавьте маркетплейс

1. Откройте [claude.ai/customize/plugins](https://claude.ai/customize/plugins) или в Claude Desktop: **Customize → Plugins**.
2. Нажмите **Add** → **Add marketplace**.
3. Вставьте `einzelwerk/ewk-agent-plugins` и подтвердите.

<!-- screenshot: images/claude-add-marketplace.png (меню Add с пунктом Add marketplace и заполненным полем) -->

## 2. Установите плагин

В списке плагинов маркетплейса `einzelwerk` найдите **EWK** и нажмите **Install**.

<!-- screenshot: images/claude-install-plugin.png (карточка EWK с кнопкой Install) -->

## 3. Подключите EWK Hub

1. Откройте страницу плагина **EWK**.
2. В разделе **Connectors** у `hub` нажмите **Connect**.
3. Войдите через **EWK ID** (если вы уже вошли, это одно нажатие) и разрешите доступ. При первом входе Hub один раз попросит доступ к wiki — разрешите.

<!-- screenshot: images/claude-connect.png (раздел Connectors на странице плагина) -->
<!-- screenshot: images/wiki-oauth-consent.png (экран «Разрешить доступ» в wiki) -->

## 4. Проверьте

Напишите в новом чате:

> Оформи план релиза для проекта Ticketo: сначала бэкенд, потом фронтенд, потом сканер.

Агент найдёт в коллекции «Проекты» папку `Ticketo` (или создаст её), положит туда документ «План: …» и пришлёт ссылку.

Если не получилось, смотрите [troubleshooting.md](troubleshooting.md).
