import { db, newId } from './db';

const LEGACY_SET = ['Введение', 'Глава 1', 'Глава 2', 'Заключение'];

/**
 * Удаляет стартовый набор разделов, созданный прежней версией автозаполнения.
 * Срабатывает только если набор совпадает целиком и все варианты пустые,
 * чтобы не тронуть разделы, которые пользователь создал сам.
 */
async function cleanupLegacySeed(): Promise<void> {
  const sections = await db.sections.toArray();
  if (sections.length !== LEGACY_SET.length) return;

  const titles = new Set(sections.map((s) => s.title.trim()));
  if (titles.size !== LEGACY_SET.length) return;
  if (!LEGACY_SET.every((title) => titles.has(title))) return;

  for (const section of sections) {
    const variants = await db.variants.where('sectionId').equals(section.id).toArray();
    if (variants.some((v) => v.text.trim().length > 0)) return;
  }

  await db.transaction('rw', db.sections, db.variants, async () => {
    const sectionIds = sections.map((s) => s.id);
    const variantIds = await db.variants.where('sectionId').anyOf(sectionIds).primaryKeys();
    await db.variants.bulkDelete(variantIds);
    await db.sections.bulkDelete(sectionIds);
  });
}

export async function ensureSeed(): Promise<string> {
  const existing = await db.projects.toCollection().first();
  if (existing) {
    await cleanupLegacySeed();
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

  return projectId;
}
