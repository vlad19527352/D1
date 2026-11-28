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

`db.version(1)` в `src/db/db.ts`. При добавлении полей, не входящих в индексы, миграция не нужна.
При добавлении индекса — новая версия:

```ts
this.version(2).stores({
  variants: 'id, projectId, sectionId, status, createdAt, updatedAt',
});
```

## UI-состояние (zustand, `store/ui.ts`)

`tab` — активная вкладка; `activeSectionId`, `activeVariantId` — что открыто в «Текстах»;
`assistantOpen` — видимость правой панели. В IndexedDB это не хранится.