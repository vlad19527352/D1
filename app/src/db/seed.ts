import { db, newId } from './db';

const MIGRATION_KEY = 'sw:cleanup-legacy-sections:v1';
const LEGACY_TITLE = /^(введение|заключение|глава\s*\d+|новый раздел\s*\d+)$/i;

/**
 * Одноразовая миграция: удаляет пустые разделы с типовыми названиями,
 * которые создавала прежняя версия автозаполнения. Выполняется один раз,
 * отметка хранится в localStorage, поэтому разделы, созданные пользователем
 * позже, не затрагиваются.
 */
async function cleanupLegacySections(): Promise<void> {
  if (localStorage.getItem(MIGRATION_KEY)) return;

  const sections = await db.sections.toArray();
  const removable: string[] = [];

  for (const section of sections) {
    if (!LEGACY_TITLE.test(section.title.trim())) continue;
    const variants = await db.variants.where('sectionId').equals(section.id).toArray();
    if (variants.some((v) => v.text.trim().length > 0)) continue;
    removable.push(section.id);
  }

  if (removable.length > 0) {
    await db.transaction('rw', db.sections, db.variants, db.quotes, db.claims, async () => {
      const variantIds = await db.variants.where('sectionId').anyOf(removable).primaryKeys();
      await db.variants.bulkDelete(variantIds);
      await db.sections.bulkDelete(removable);
    });
  }

  localStorage.setItem(MIGRATION_KEY, String(Date.now()));
}

export async function ensureSeed(): Promise<string> {
  const existing = await db.projects.toCollection().first();
  if (existing) {
    await cleanupLegacySections();
    return existing.id;
  }

  const now = Date.now();
  const projectId = newId();

  await db.projects.add({
    id: projectId,
    title: 'Тема диссертационного исследования',
    researchQuestion: 'Сформулируйте основной исследовательский вопрос.',
    glossary: 'ключевой термин — определение',
    styleGuide: 'Научный стиль, безличные конструкции, ссылки в квадратных скобках.',
    targetVolume: '40 000 знаков',
    createdAt: now,
    updatedAt: now,
  });

  localStorage.setItem(MIGRATION_KEY, String(now));
  return projectId;
}
