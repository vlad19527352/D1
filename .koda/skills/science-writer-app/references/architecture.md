# Архитектура приложения

## Слои

```
pages/*.tsx        экран: разметка + локальное состояние + вызовы ops
  ↓
db/queries.ts      хуки useLiveQuery (чтение, реактивное обновление)
db/ops.ts          операции записи, транзакции, каскады
db/factories.ts    создание сущностей (id, даты, дефолты)
db/db.ts           схема Dexie + newId()
db/types.ts        TypeScript-типы сущностей
```

Страница не должна обращаться к `db` напрямую, кроме чтения проекта в `App.tsx`.

## Сущности

| Сущность | Таблица | Индексы | Назначение |
|---|---|---|---|
| Project | projects | id, title, updatedAt | тема, исследовательский вопрос, глоссарий, стиль |
| Section | sections | id, projectId, parentId, order | раздел/параграф |
| TextVariant | variants | id, projectId, sectionId, status, createdAt | версия текста раздела |
| Source | sources | id, projectId, doi, year, verification | публикация |
| Quote | quotes | id, projectId, sourceId, variantId, claimId | цитата из источника |
| Claim | claims | id, projectId, variantId, status | утверждение текста |
| LogicRun | logicRuns | id, projectId, createdAt | прогон проверок + находки |
| CheckRun | checkRuns | id, projectId, createdAt | загруженная сверка ссылок (файл + сводка) |
| CheckIssue | checks | id, projectId, runId, kind, status, createdAt | замечание сверки: ссылка без источника, неоднозначная ссылка, источник без ссылок |

Связи: `Section 1—N TextVariant`, `Source 1—N Quote`, `TextVariant 1—N Claim`,
`Claim N—N Quote` (через `Claim.quoteIds`).

## Ключевые поля TextVariant

- `version` — номер версии внутри раздела, считается через `nextVersionOf`.
- `status` — `draft | review | approved | archived`.
- `parentVariantId` — от какой версии ответвление (для diff и истории).
- `importedFrom` — имя файла, если текст загружен из DOCX/TXT.
- `model`, `prompt` — зарезервированы под генерацию ассистентом.

## Операции (`db/ops.ts`)

| Функция | Что делает |
|---|---|
| `createSection` | раздел + первый вариант, в одной транзакции |
| `createNextVariant` | копия текущего текста как новая версия |
| `createVariantFromText` | вариант с импортированным текстом |
| `saveVariantText` | автосохранение текста (дебаунс 600 мс в редакторе) |
| `saveSectionTitle` | сохранение названия на каждый ввод |
| `updateVariantStatus` | смена статуса версии |
| `deleteSectionCascade` | раздел + его варианты |
| `createSource` / `deleteSourceCascade` | источник; удаление вместе с цитатами |
| `createQuote` / `deleteQuote` | цитаты |

## Схема Dexie

`db.version(1)` в `src/db/db.ts` — базовые таблицы. `db.version(2)` добавляет `checkRuns`
и `checks` (вкладка «Сверка»). При добавлении полей, не входящих в индексы, миграция не нужна.
При добавлении индекса — новая версия:

```ts
this.version(3).stores({
  variants: 'id, projectId, sectionId, status, createdAt, updatedAt',
});
```

## Сверка ссылок и списка литературы (вкладка «Сверка»)

Данные готовит Python-скрипт `tools/mark_issues.py` → `data/link_issues.json`
(замечания: `broken_links`, `ambiguous_links`, `unused_sources`; плюс `used_sources`).
Вкладка `pages/CheckPage.tsx` загружает этот JSON через `FilePicker` + `readJsonFile`
и `importLinkCheck` (запись — только через `ops.ts`). Каждое замечание можно:
привязать к записи списка (`resolveCheckIssue`), игнорировать (`ignoreCheckIssue`),
вернуть в работу (`reopenCheckIssue`), оставить заметку (`updateCheckIssue`).
Повторная загрузка заменяет предыдущую сверку проекта целиком.

## UI-состояние (zustand, `store/ui.ts`)

`tab` — активная вкладка; `activeSectionId`, `activeVariantId` — что открыто в «Текстах»;
`assistantOpen` — видимость правой панели. В IndexedDB это не хранится.