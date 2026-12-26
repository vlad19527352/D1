import { db, newId } from './db';
import { makeSection, makeVariant } from './factories';
import {
  chapterTitle,
  findChapter,
  PLANNED_CHAPTER_CODE,
  subsectionTitle,
} from '../lib/plan';

const MIGRATION_KEY = 'sw:cleanup-legacy-sections:v1';
const LEGACY_TITLE = /^(введение|заключение|глава\s*\d+|новый раздел\s*\d+)$/i;
const PLAN_MIGRATION_KEY = 'sw:dissertation-plan:v1';

/** Тема диссертационного исследования, которая показывается на главной странице. */
export const PROJECT_TITLE =
  'Региональные особенности реализации государственной политики в сфере туризма ' +
  'в Северо-Западном федеральном округе: типология инструментов и результаты';

const DEFAULT_TITLE = 'Тема диссертационного исследования';
const TITLE_MIGRATION_KEY = 'sw:project-title:v1';

/**
 * Одноразовое заполнение темы проекта: если пользователь ещё не менял
 * заголовок (стоит дефолтная заготовка), подставляем реальную тему работы.
 */
async function applyProjectTitle(projectId: string): Promise<void> {
  if (localStorage.getItem(TITLE_MIGRATION_KEY)) return;

  const project = await db.projects.get(projectId);
  if (project && (!project.title.trim() || project.title.trim() === DEFAULT_TITLE)) {
    await db.projects.update(projectId, { title: PROJECT_TITLE, updatedAt: Date.now() });
  }

  localStorage.setItem(TITLE_MIGRATION_KEY, String(Date.now()));
}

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

/**
 * Одноразовый перенос плана главы 2 диссертации в разделы проекта:
 * создаёт раздел главы и её подразделы 2.1–2.4 (с parentId на главу).
 * Уже существующие разделы с такими названиями не дублируются.
 */
async function applyDissertationPlan(projectId: string): Promise<void> {
  if (localStorage.getItem(PLAN_MIGRATION_KEY)) return;

  const chapter = findChapter(PLANNED_CHAPTER_CODE);
  if (!chapter) return;

  const sections = await db.sections.where('projectId').equals(projectId).toArray();
  const byTitle = new Map(sections.map((section) => [section.title.trim(), section]));
  let order = sections.reduce((max, section) => Math.max(max, section.order), -1);

  const chapterText = chapterTitle(chapter);
  let chapterSection = byTitle.get(chapterText);
  const toCreate: { title: string; parentId: string | null }[] = [];

  if (!chapterSection) {
    toCreate.push({ title: chapterText, parentId: null });
  }

  for (const sub of chapter.subsections) {
    const text = subsectionTitle(sub);
    if (byTitle.has(text)) continue;
    toCreate.push({ title: text, parentId: null }); // parentId подставим ниже
  }

  if (toCreate.length === 0) {
    localStorage.setItem(PLAN_MIGRATION_KEY, String(Date.now()));
    return;
  }

  await db.transaction('rw', db.sections, db.variants, async () => {
    for (const item of toCreate) {
      const section = makeSection(projectId, ++order, item.title);
      await db.sections.add(section);

      if (item.parentId !== null) {
        section.parentId = item.parentId;
        await db.sections.put(section);
      }

      if (item.title === chapterText) {
        chapterSection = section;
      }
    }

    if (!chapterSection) return;

    // Подразделы главы 2, созданные выше без parentId, привязываем к главе.
    const created = await db.sections
      .where('projectId')
      .equals(projectId)
      .toArray();
    const chapterSubs = new Set(chapter.subsections.map((sub) => subsectionTitle(sub)));
    await db.sections.bulkPut(
      created
        .filter(
          (section) =>
            chapterSubs.has(section.title.trim()) && section.parentId === null,
        )
        .map((section) => ({ ...section, parentId: chapterSection!.id })),
    );

    // Для новых разделов создаём пустые варианты текста, чтобы их можно было открыть.
    const existingSectionIds = new Set(
      (await db.variants.where('projectId').equals(projectId).toArray()).map(
        (variant) => variant.sectionId,
      ),
    );
    const variantsToAdd = [];
    for (const section of await db.sections.where('projectId').equals(projectId).toArray()) {
      const isPlanned =
        section.title.trim() === chapterText || chapterSubs.has(section.title.trim());
      if (isPlanned && !existingSectionIds.has(section.id)) {
        variantsToAdd.push(
          makeVariant({ projectId, sectionId: section.id, text: '' }),
        );
      }
    }
    if (variantsToAdd.length > 0) await db.variants.bulkAdd(variantsToAdd);
  });

  localStorage.setItem(PLAN_MIGRATION_KEY, String(Date.now()));
}

export async function ensureSeed(): Promise<string> {
  const existing = await db.projects.toCollection().first();
  if (existing) {
    await cleanupLegacySections();
    await applyProjectTitle(existing.id);
    await applyDissertationPlan(existing.id);
    return existing.id;
  }

  const now = Date.now();
  const projectId = newId();

  await db.projects.add({
    id: projectId,
    title: PROJECT_TITLE,
    researchQuestion: 'Сформулируйте основной исследовательский вопрос.',
    glossary: 'ключевой термин — определение',
    styleGuide: 'Научный стиль, безличные конструкции, ссылки в квадратных скобках.',
    targetVolume: '40 000 знаков',
    createdAt: now,
    updatedAt: now,
  });

  localStorage.setItem(MIGRATION_KEY, String(now));
  localStorage.setItem(TITLE_MIGRATION_KEY, String(now));
  await applyDissertationPlan(projectId);
  return projectId;
}
