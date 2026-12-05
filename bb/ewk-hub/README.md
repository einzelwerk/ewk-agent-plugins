# EWK Hub для bb

Плагин [bb](https://github.com/get-bb/bb): проекты Einzelwerk из EWK Hub прямо в bb.

- Страница **EWK** в боковой панели: проекты (открытые задачи, репозитории, число отклонений), страница проекта
  (задачи Weeek, репозитории, doctor) и кнопки **Оценить / ТЗ / Взять** — запускают тред агента по задаче
  в выбранной папке проекта bb.
- Страница **Doctor**: что не так в Weeek, wiki и GitHub по всем проектам.
- На главной bb — «Мои задачи в Weeek».
- Агентам bb — инструмент `ewk_hub` (команды `ewk`, только чтение) и скилл `ewk-hub`.
- В терминале — `bb ewk-hub status | login | logout | run -- <команда>`.

Плагин только читает: команды идут в Hub с пометкой «без записи». Вход — через EWK ID (OAuth), права ваши.
Токены лежат в папке плагина (0600) и никуда, кроме Hub, не уходят.

## Установка

```
bb plugin install git:https://github.com/einzelwerk/ewk-agent-plugins.git@main --plugin ewk-hub
```

Потом откройте **EWK** в боковой панели и нажмите «Подключить».

## Разработка

```
cd bb/ewk-hub
npm install
npx tsc --noEmit
bb plugin build .
bb plugin install . --yes   # или bb plugin reload ewk-hub
```

`dist/` коммитим: установка из git не собирает плагин. Перед коммитом — `bb plugin build .`.

Файлы: `server.ts` — сервер плагина (RPC, вход, инструмент агента, CLI), `hub.ts` — клиент Hub (OAuth + `/api/run`),
`contract.ts` — RPC-контракт, `app.tsx` — интерфейс, `components/ui` — компоненты bb (shadcn).
Справочник API: `node_modules/@get-bb/plugin-sdk/bundled-types/`.
