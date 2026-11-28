---
name: science-writer-app
description: Работа с приложением «Научный текст — рабочее место» в папке Д1 (React + Vite + TypeScript + Dexie/IndexedDB, деплой на GitHub Pages). Использовать при любых задачах по этому приложению: добавление вкладок и экранов, работа с локальной базой Dexie, импорт DOCX/TXT, версии текстов, источники, цитаты, проверки логики, рефакторинг общих модулей, сборка и публикация сайта vlad19527352.github.io/D1, диагностика 404 на Pages.
---

# Приложение «Научный текст»

Одностраничное приложение для сборки научного текста по одной теме: разделы и их версии,
литература, цитаты, сквозной контроль логики, панель ассистента. Данные — только в браузере
(IndexedDB), бэкенда нет.

## Раскладка репозитория

```
Д1/                        корень git-репозитория (remote: vlad19527352/D1)
├── app/                   Vite-проект приложения
│   ├── src/
│   │   ├── App.tsx        каркас: сайдбар, шапка, вкладки, панель ассистента
│   │   ├── db/            types, db (схема Dexie), seed, factories, ops, queries
│   │   ├── pages/         TextsPage, SourcesPage, SearchPage, QuotesPage, LogicPage
│   │   ├── components/    ui, Sidebar, AssistantPanel, FilePicker, InlineEdit
│   │   ├── lib/           importFile (mammoth), format, labels
│   │   └── store/         ui.ts (zustand: вкладка, активный раздел/вариант)
│   └── vite.config.ts     base=/D1/ задаётся флагом в build:pages
├── index.html + assets/   собранный сайт в корне (публикуется Pages)
└── .github/workflows/     deploy.yml: сборка + публикация
```

## Команды

```bash
cd app
npm run dev          # http://localhost:5173 (или 5174, если порт занят)
npm run typecheck    # tsc -b --noEmit
npm run build        # обычная сборка
npm run build:pages  # сборка с base=/D1/ для GitHub Pages
```

## Правила работы с кодом

1. **Данные не пишутся напрямую из компонентов.** Любая запись — через функцию из `src/db/ops.ts`;
   любой `useLiveQuery` — через хук из `src/db/queries.ts`. Новый запрос или операцию добавлять
   туда, а не в страницу.
2. **Сущности создаются фабриками** из `src/db/factories.ts` (`makeSection`, `makeVariant`,
   `makeSource`, `makeQuote`). Не собирать объекты с `newId()` вручную.
3. **Подписи и форматирование** — `src/lib/labels.ts` (статусы, типы источников) и
   `src/lib/format.ts` (`errorMessage`, `sourceLabel`, `textStats`, `formatDateTime`).
   Не дублировать словари в страницах.
4. **UI-примитивы** — `src/components/ui.tsx`: `Button`, `Badge`, `Field`, `SelectField`,
   `EmptyState`, `Stub`, константы `INPUT_CLASS` / `SELECT_CLASS`. Редактируемое «на месте»
   поле — `InlineEdit` (mode `change` для мгновенного сохранения, `blur` для сохранения по уходу).
5. **Файловый ввод** — только через `FilePicker`; список расширений — `IMPORT_ACCEPT`
   в `src/lib/importFile.ts`.
6. **Асинхронные действия страницы** оборачивать в локальный `runBusy`: он ставит флаг,
   ловит ошибку и не даёт двойному клику создать дубль (так уже была потеряна нумерация версий).
7. **Каскадное удаление** — только транзакцией: `deleteSectionCascade` (раздел + варианты),
   `deleteSourceCascade` (источник + его цитаты).
8. **Тексты и интерфейс — на русском.** Комментарии в коде тоже русские.
9. Стиль: тёмная тема на токенах Tailwind (`ink-*`, `accent`), без новых цветов и шрифтов.

## Модель данных (кратко)

`Project → Section → TextVariant` (версии), `Source → Quote`, `Claim` (утверждение),
`LogicRun` (прогон проверок). Полная схема и индексы — в `references/architecture.md`.
При изменении схемы Dexie поднимать версию базы и добавлять `db.version(n).stores(...)`.

## Публикация

Сайт: https://vlad19527352.github.io/D1/ — источник Pages: ветка `main`, корень.
`deploy.yml` собирает `app` с `base=/D1/`, копирует `index.html` и `assets/` в корень
репозитория, коммитит с `[skip ci]` и дополнительно грузит артефакт Actions.

Важно: сборка обязана попасть в **корень** репозитория — Pages отдаёт корень `main`,
а не `app/dist`. Именно отсутствие `index.html` в корне давало 404.

Проверка после пуша:

```bash
curl -sL -o /dev/null -w "%{http_code}\n" https://vlad19527352.github.io/D1/   # ожидается 200
```

Локальная проверка «как на Pages» — запустить `scripts/build-and-publish.cjs` (собирает и
раскладывает файлы в корень, без коммита), затем раздать корень любым статик-сервером.

## Известные подводные камни

- `mammoth` подключается лениво (`mammoth/mammoth.browser`) и требует объявления типов —
  `src/types/mammoth-browser.d.ts`. Форматы: `.docx`, `.txt`, `.md`; старый `.doc` и `.rtf` не читаются.
- IndexedDB живёт в браузере: данные из `localhost` не видны на github.io и наоборот.
- Одноразовые миграции помечаются ключом в `localStorage` (см. `db/seed.ts`), иначе
  чистка разделов срабатывает при каждом запуске.
- `InlineEdit` держит контролируемое значение — не переводить обратно на `defaultValue`,
  иначе React ругается на uncontrolled → controlled.
- Не коммитить `app/node_modules` и `app/dist`; корневые `index.html`/`assets` — наоборот,
  коммитить нужно, они и есть сайт.