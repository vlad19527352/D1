import Dexie, { type Table } from 'dexie';
import type {
  Claim,
  LogicRun,
  Project,
  Quote,
  Section,
  Source,
  TextVariant,
} from './types';

export class AppDatabase extends Dexie {
  projects!: Table<Project, string>;
  sections!: Table<Section, string>;
  variants!: Table<TextVariant, string>;
  sources!: Table<Source, string>;
  quotes!: Table<Quote, string>;
  claims!: Table<Claim, string>;
  logicRuns!: Table<LogicRun, string>;

  constructor() {
    super('science-writer');
    this.version(1).stores({
      projects: 'id, title, updatedAt',
      sections: 'id, projectId, parentId, order',
      variants: 'id, projectId, sectionId, status, createdAt',
      sources: 'id, projectId, doi, year, verification',
      quotes: 'id, projectId, sourceId, variantId, claimId',
      claims: 'id, projectId, variantId, status',
      logicRuns: 'id, projectId, createdAt',
    });
  }
}

export const db = new AppDatabase();

export const newId = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
