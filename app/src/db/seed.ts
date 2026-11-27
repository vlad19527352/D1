import { db, newId } from './db';
import type { Section, TextVariant } from './types';

const DEFAULT_SECTIONS = ['Введение', 'Глава 1', 'Глава 2', 'Заключение'];

export async function ensureSeed(): Promise<string> {
  const existing = await db.projects.toCollection().first();
  if (existing) return existing.id;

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

  const sections: Section[] = DEFAULT_SECTIONS.map((title, index) => ({
    id: newId(),
    projectId,
    parentId: null,
    title,
    order: index,
    createdAt: now,
  }));
  await db.sections.bulkAdd(sections);

  const variants: TextVariant[] = sections.map((section) => ({
    id: newId(),
    projectId,
    sectionId: section.id,
    version: 1,
    text: '',
    status: 'draft',
    model: '',
    prompt: '',
    parentVariantId: null,
    createdAt: now,
    updatedAt: now,
  }));
  await db.variants.bulkAdd(variants);

  return projectId;
}
