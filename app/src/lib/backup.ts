import { db } from '../db/db';
import type {
  AssistantInstruction,
  AssistantRun,
  CheckIssue,
  CheckRun,
  Claim,
  LogicRun,
  Project,
  Quote,
  Section,
  SectionContract,
  Source,
  TextVariant,
} from '../db/types';

/**
 * Резервная копия проекта в JSON: все данные текущего проекта из IndexedDB.
 * API-ключи и настройки провайдера не экспортируются — они хранятся только в браузере.
 */
export interface ProjectBackup {
  app: 'science-writer';
  version: 1;
  exportedAt: string;
  project: Project;
  sections: Section[];
  variants: TextVariant[];
  sources: Source[];
  quotes: Quote[];
  claims: Claim[];
  logicRuns: LogicRun[];
  checkRuns: CheckRun[];
  checks: CheckIssue[];
  contracts: SectionContract[];
  assistantRuns: AssistantRun[];
  instructions: AssistantInstruction[];
}

export async function collectProjectBackup(projectId: string): Promise<ProjectBackup> {
  const project = await db.projects.get(projectId);
  if (!project) throw new Error('Проект не найден.');

  return {
    app: 'science-writer',
    version: 1,
    exportedAt: new Date().toISOString(),
    project,
    sections: await db.sections.where('projectId').equals(projectId).sortBy('order'),
    variants: await db.variants.where('projectId').equals(projectId).toArray(),
    sources: await db.sources.where('projectId').equals(projectId).toArray(),
    quotes: await db.quotes.where('projectId').equals(projectId).toArray(),
    claims: await db.claims.where('projectId').equals(projectId).toArray(),
    logicRuns: await db.logicRuns.where('projectId').equals(projectId).toArray(),
    checkRuns: await db.checkRuns.where('projectId').equals(projectId).toArray(),
    checks: await db.checks.where('projectId').equals(projectId).toArray(),
    contracts: await db.contracts.where('projectId').equals(projectId).toArray(),
    assistantRuns: await db.assistantRuns.where('projectId').equals(projectId).toArray(),
    instructions: await db.instructions.where('projectId').equals(projectId).toArray(),
  };
}

export async function exportProjectToFile(projectId: string): Promise<void> {
  const backup = await collectProjectBackup(projectId);
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const date = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = url;
  link.download = `science-writer-${date}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function importProjectFromFile(projectId: string, file: File): Promise<ProjectBackup> {
  let parsed: ProjectBackup;
  try {
    parsed = JSON.parse(await file.text()) as ProjectBackup;
  } catch {
    throw new Error('Не удалось разобрать JSON-файл.');
  }
  if (parsed.app !== 'science-writer' || parsed.version !== 1 || !parsed.project) {
    throw new Error('Это не резервная копия «Научного текста» (ожидается app=science-writer, version=1).');
  }
  if (!Array.isArray(parsed.sections) || !Array.isArray(parsed.variants)) {
    throw new Error('В файле нет разделов или вариантов текста.');
  }

  // Импорт полностью заменяет данные текущего проекта.
  await db.transaction(
    'rw',
    [
      db.projects,
      db.sections,
      db.variants,
      db.sources,
      db.quotes,
      db.claims,
      db.logicRuns,
      db.checkRuns,
      db.checks,
      db.contracts,
      db.assistantRuns,
      db.instructions,
    ],
    async () => {
      await db.sections.where('projectId').equals(projectId).delete();
      await db.variants.where('projectId').equals(projectId).delete();
      await db.sources.where('projectId').equals(projectId).delete();
      await db.quotes.where('projectId').equals(projectId).delete();
      await db.claims.where('projectId').equals(projectId).delete();
      await db.logicRuns.where('projectId').equals(projectId).delete();
      await db.checkRuns.where('projectId').equals(projectId).delete();
      await db.checks.where('projectId').equals(projectId).delete();
      await db.contracts.where('projectId').equals(projectId).delete();
      await db.assistantRuns.where('projectId').equals(projectId).delete();
      await db.instructions.where('projectId').equals(projectId).delete();

      await db.projects.put({
        ...parsed.project,
        id: projectId,
        updatedAt: Date.now(),
      });

      const withProject = <T extends { projectId: string }>(rows: T[] | undefined) =>
        (rows ?? []).map((row) => ({ ...row, projectId }));

      await db.sections.bulkAdd(withProject(parsed.sections));
      await db.variants.bulkAdd(withProject(parsed.variants));
      await db.sources.bulkAdd(withProject(parsed.sources));
      await db.quotes.bulkAdd(withProject(parsed.quotes));
      await db.claims.bulkAdd(withProject(parsed.claims));
      await db.logicRuns.bulkAdd(withProject(parsed.logicRuns));
      await db.checkRuns.bulkAdd(withProject(parsed.checkRuns));
      await db.checks.bulkAdd(withProject(parsed.checks));
      await db.contracts.bulkAdd(withProject(parsed.contracts));
      await db.assistantRuns.bulkAdd(withProject(parsed.assistantRuns));
      await db.instructions.bulkAdd(withProject(parsed.instructions));
    },
  );

  return parsed;
}
