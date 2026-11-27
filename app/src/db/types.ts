export type Id = string;

export type VariantStatus = 'draft' | 'review' | 'approved' | 'archived';

export interface Project {
  id: Id;
  title: string;
  researchQuestion: string;
  glossary: string;
  styleGuide: string;
  targetVolume: string;
  createdAt: number;
  updatedAt: number;
}

export interface Section {
  id: Id;
  projectId: Id;
  parentId: Id | null;
  title: string;
  order: number;
  createdAt: number;
}

export interface TextVariant {
  id: Id;
  projectId: Id;
  sectionId: Id;
  version: number;
  text: string;
  status: VariantStatus;
  model: string;
  prompt: string;
  parentVariantId: Id | null;
  importedFrom?: string;
  createdAt: number;
  updatedAt: number;
}

export type SourceKind = 'article' | 'book' | 'chapter' | 'thesis' | 'conference' | 'report' | 'web';
export type VerificationStatus = 'unverified' | 'verified' | 'not_found' | 'manual';

export interface Source {
  id: Id;
  projectId: Id;
  authors: string;
  year: number | null;
  title: string;
  container: string;
  doi: string;
  url: string;
  kind: SourceKind;
  language: string;
  verification: VerificationStatus;
  bibtex: string;
  notes: string;
  createdAt: number;
}

export interface Quote {
  id: Id;
  projectId: Id;
  sourceId: Id;
  page: string;
  text: string;
  translation: string;
  tag: string;
  variantId: Id | null;
  claimId: Id | null;
  createdAt: number;
}

export type ClaimKind = 'thesis' | 'argument' | 'fact' | 'counterargument';
export type ClaimStatus = 'unverified' | 'supported' | 'unsupported' | 'contradicted';

export interface Claim {
  id: Id;
  projectId: Id;
  variantId: Id | null;
  text: string;
  kind: ClaimKind;
  quoteIds: Id[];
  status: ClaimStatus;
  createdAt: number;
}

export type FindingSeverity = 'info' | 'warn' | 'error';

export interface LogicFinding {
  id: Id;
  severity: FindingSeverity;
  rule: string;
  sectionId: Id | null;
  variantId: Id | null;
  message: string;
  excerpt: string;
}

export interface LogicRun {
  id: Id;
  projectId: Id;
  createdAt: number;
  scope: string;
  findings: LogicFinding[];
}
