import Dexie, { type Table } from 'dexie';
import type {
  AssistantInstruction,
  AssistantRun,
  AssistantSettings,
  CheckIssue,
  CheckRun,
  Claim,
  LogicRun,
  Project,
  Quote,
  Section,
  SectionContract,
  SectionPlan,
  Source,
  TextVariant,
  WorkSettings,
} from './types';

export class AppDatabase extends Dexie {
  projects!: Table<Project, string>;
  sections!: Table<Section, string>;
  variants!: Table<TextVariant, string>;
  sources!: Table<Source, string>;
  quotes!: Table<Quote, string>;
  claims!: Table<Claim, string>;
  logicRuns!: Table<LogicRun, string>;
  checkRuns!: Table<CheckRun, string>;
  checks!: Table<CheckIssue, string>;
  contracts!: Table<SectionContract, string>;
  settings!: Table<AssistantSettings, string>;
  assistantRuns!: Table<AssistantRun, string>;
  instructions!: Table<AssistantInstruction, string>;
  sectionPlans!: Table<SectionPlan, string>;
  workSettings!: Table<WorkSettings, string>;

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
    this.version(2).stores({
      checkRuns: 'id, projectId, createdAt',
      checks: 'id, projectId, runId, kind, status, createdAt',
    });
    this.version(3).stores({
      contracts: 'id, projectId, sectionId',
      sections: 'id, projectId, parentId, order',
    });
    this.version(4).stores({
      settings: 'id',
      assistantRuns: 'id, projectId, sectionId, createdAt',
    });
    this.version(5).stores({
      instructions: 'id, projectId, scope, action, sectionId, order',
    });
    this.version(6).stores({
      sectionPlans: 'id, projectId, sectionId',
    });
    this.version(7).stores({
      workSettings: 'id, projectId',
    });
  }
}

export const db = new AppDatabase();

export const newId = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
