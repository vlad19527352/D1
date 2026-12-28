import { newId } from '../db/db';
import type {
  Claim,
  FindingSeverity,
  LogicFinding,
  Project,
  Quote,
  Section,
  SectionContract,
  TextVariant,
} from '../db/types';

/** Данные, которые нужны движку проверок логической целостности. */
export interface LogicInput {
  project: Project;
  sections: Section[];
  variants: TextVariant[];
  contracts: SectionContract[];
  claims: Claim[];
  quotes: Quote[];
}

/** Последний (актуальный) вариант текста для каждого раздела. */
export function latestVariants(variants: TextVariant[]): Map<string, TextVariant> {
  const map = new Map<string, TextVariant>();
  for (const variant of variants) {
    const current = map.get(variant.sectionId);
    if (!current || variant.version > current.version) {
      map.set(variant.sectionId, variant);
    }
  }
  return map;
}

/** Раздел требует повторной проверки, если текст менялся позже последней проверки. */
export function needsRecheck(section: Section): boolean {
  if (!section.contentUpdatedAt) return false;
  if (!section.checkedAt) return true;
  return section.contentUpdatedAt > section.checkedAt;
}

/** Раздел подтверждён научным руководителем, но текст после этого менялся. */
export function supervisorOutdated(section: Section): boolean {
  if (section.supervisorStatus !== 'approved') return false;
  if (!section.contentUpdatedAt) return false;
  return section.contentUpdatedAt > (section.supervisorAt ?? 0);
}

/**
 * Текст раздела подтверждён научным руководителем и после подтверждения не менялся —
 * правка текста заблокирована, пока раздел не отправлен на повторное согласование.
 */
export function isLockedBySupervisor(section: Section | null | undefined): boolean {
  if (!section || section.supervisorStatus !== 'approved') return false;
  return !supervisorOutdated(section);
}

const CITATION_RE = /\[\d+(?:\s*[,;–—-]\s*\d+)*\]/;

/** Значимые слова строки: без коротких служебных слов. */
function keywords(text: string): string[] {
  return (text.toLowerCase().match(/[а-яёa-z]{5,}/g) ?? []).filter((word) => word.length >= 5);
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^а-яёa-z0-9]+/g, ' ').trim();
}

function finding(
  rule: string,
  severity: FindingSeverity,
  message: string,
  opts: {
    sectionId?: string | null;
    variantId?: string | null;
    claimId?: string | null;
    excerpt?: string;
  } = {},
): LogicFinding {
  return {
    id: newId(),
    rule,
    severity,
    message,
    excerpt: opts.excerpt ?? '',
    sectionId: opts.sectionId ?? null,
    variantId: opts.variantId ?? null,
    claimId: opts.claimId ?? null,
  };
}

/**
 * Движок проверок логической целостности.
 * Контракты разделов и реестр утверждений — источник истины (варианты B и A),
 * результат прогона — обязательный шлюз после каждого изменения текста (вариант C).
 */
export function evaluateLogic(input: LogicInput): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const { project, sections, variants, contracts, claims } = input;

  const latest = latestVariants(variants);
  const contractBySection = new Map<string, SectionContract>();
  for (const contract of contracts) contractBySection.set(contract.sectionId, contract);
  const sectionById = new Map(sections.map((section) => [section.id, section]));
  const claimById = new Map(claims.map((claim) => [claim.id, claim]));
  const glossary = project.glossary.toLowerCase();

  // --- Контракты и структура (вариант B) ------------------------------------
  const promiseOwners = new Map<string, string[]>();

  for (const section of sections) {
    const contract = contractBySection.get(section.id);
    const variant = latest.get(section.id);
    const text = variant?.text ?? '';
    const title = section.title || 'Без названия';

    // Согласование научным руководителем: проверяется независимо от контракта.
    if (text.trim()) {
      if (section.supervisorStatus === 'pending') {
        findings.push(
          finding(
            'supervisor_pending',
            'info',
            `Раздел «${title}» находится на рассмотрении у научного руководителя.`,
            { sectionId: section.id },
          ),
        );
      } else if (section.supervisorStatus === 'rejected') {
        findings.push(
          finding(
            'supervisor_rejected',
            'warn',
            `Раздел «${title}» возвращён научным руководителем на доработку.`,
            { sectionId: section.id, excerpt: (section.supervisorNote ?? '').slice(0, 160) },
          ),
        );
      } else if (supervisorOutdated(section)) {
        findings.push(
          finding(
            'supervisor_outdated',
            'warn',
            `Раздел «${title}» подтверждён научным руководителем, но текст изменён после подтверждения — требуется повторное согласование.`,
            { sectionId: section.id },
          ),
        );
      }
    }

    if (!contract) {
      if (text.trim()) {
        findings.push(
          finding('no_contract', 'warn', `У раздела «${title}» нет контракта (цель и тезис).`, {
            sectionId: section.id,
            variantId: variant?.id ?? null,
          }),
        );
      }
      continue;
    }

    if (!contract.goal.trim() || !contract.thesis.trim()) {
      findings.push(
        finding(
          'contract_incomplete',
          'warn',
          `Контракт раздела «${title}» не заполнен: нужны цель и главный тезис.`,
          { sectionId: section.id },
        ),
      );
    }

    if (!text.trim()) {
      findings.push(
        finding('section_empty', 'info', `Раздел «${title}» не содержит текста.`, {
          sectionId: section.id,
        }),
      );
    }

    for (const term of contract.terms) {
      if (term.trim() && !glossary.includes(term.trim().toLowerCase())) {
        findings.push(
          finding(
            'term_undefined',
            'warn',
            `Термин «${term.trim()}» из раздела «${title}» не описан в глоссарии проекта.`,
            { sectionId: section.id },
          ),
        );
      }
    }

    for (const depId of contract.dependsOn) {
      if (!sectionById.has(depId)) {
        findings.push(
          finding(
            'depends_missing',
            'error',
            `Раздел «${title}» опирается на удалённый раздел.`,
            { sectionId: section.id },
          ),
        );
      }
    }

    for (const promise of contract.promises) {
      const key = normalize(promise);
      if (!key) continue;
      const owners = promiseOwners.get(key) ?? [];
      owners.push(title);
      promiseOwners.set(key, owners);

      if (text.trim()) {
        const words = keywords(promise);
        if (words.length > 0 && !words.some((word) => normalize(text).includes(word))) {
          findings.push(
            finding(
              'promise_not_in_text',
              'warn',
              `Обещание раздела «${title}» не отражено в тексте: «${promise.trim()}».`,
              { sectionId: section.id, variantId: variant?.id ?? null, excerpt: promise.trim() },
            ),
          );
        }
      }
    }

    if (text.trim() && !CITATION_RE.test(text)) {
      findings.push(
        finding(
          'text_no_citations',
          'warn',
          `В тексте раздела «${title}» нет ссылок на источники.`,
          { sectionId: section.id, variantId: variant?.id ?? null },
        ),
      );
    }

    if (needsRecheck(section)) {
      findings.push(
        finding(
          'section_needs_recheck',
          'warn',
          `Раздел «${title}» изменён после последней проверки — нужен повторный прогон.`,
          { sectionId: section.id },
        ),
      );
    }

  }

  for (const [key, owners] of promiseOwners) {
    if (owners.length > 1) {
      findings.push(
        finding(
          'promise_duplicate',
          'warn',
          `Обещание «${key}» заявлено в нескольких разделах: ${owners.join(', ')}.`,
          { excerpt: key },
        ),
      );
    }
  }

  // --- Реестр утверждений (вариант A) ---------------------------------------
  const seenTexts = new Map<string, Claim[]>();

  for (const claim of claims) {
    const section = claim.sectionId ? sectionById.get(claim.sectionId) : undefined;
    const excerpt = claim.text.slice(0, 160);
    const key = normalize(claim.text);
    if (key) {
      const list = seenTexts.get(key) ?? [];
      list.push(claim);
      seenTexts.set(key, list);
    }

    if (claim.status === 'contradicted') {
      findings.push(
        finding('claim_contradicted', 'error', 'Утверждение помечено как противоречащее.', {
          claimId: claim.id,
          sectionId: claim.sectionId ?? null,
          variantId: claim.variantId ?? null,
          excerpt,
        }),
      );
    }

    if (claim.quoteIds.length === 0 && claim.status !== 'supported') {
      findings.push(
        finding('claim_unsupported', 'warn', 'Утверждение не подкреплено цитатой.', {
          claimId: claim.id,
          sectionId: claim.sectionId ?? null,
          variantId: claim.variantId ?? null,
          excerpt,
        }),
      );
    }

    if (!claim.sectionId) {
      findings.push(
        finding('claim_orphan', 'warn', 'Утверждение не привязано к разделу.', {
          claimId: claim.id,
          variantId: claim.variantId ?? null,
          excerpt,
        }),
      );
    } else if (section) {
      const variant = latest.get(section.id);
      const text = variant?.text ?? '';
      if (text.trim() && key && !normalize(text).includes(key)) {
        findings.push(
          finding(
            'claim_not_in_text',
            'info',
            `Утверждение не найдено дословно в тексте раздела «${section.title || 'Без названия'}».`,
            {
              claimId: claim.id,
              sectionId: section.id,
              variantId: variant?.id ?? null,
              excerpt,
            },
          ),
        );
      }
    }

    for (const link of claim.links ?? []) {
      if (!claimById.has(link.targetId)) {
        findings.push(
          finding('claim_link_broken', 'error', 'Утверждение ссылается на удалённое утверждение.', {
            claimId: claim.id,
            sectionId: claim.sectionId ?? null,
            excerpt,
          }),
        );
      } else if (link.relation === 'contradicts') {
        findings.push(
          finding('claim_link_contradicts', 'warn', 'Утверждение противоречит другому утверждению.', {
            claimId: claim.id,
            sectionId: claim.sectionId ?? null,
            excerpt,
          }),
        );
      }
    }
  }

  for (const [, list] of seenTexts) {
    if (list.length > 1) {
      findings.push(
        finding(
          'claim_duplicate',
          'warn',
          `Дубли утверждений (${list.length} шт.): «${list[0].text.slice(0, 120)}».`,
          { claimId: list[0].id, excerpt: list[0].text.slice(0, 160) },
        ),
      );
    }
  }

  return findings;
}

export interface LogicSummary {
  total: number;
  errors: number;
  warns: number;
  infos: number;
  sectionsToRecheck: number;
}

export function summarizeFindings(findings: LogicFinding[], sections: Section[]): LogicSummary {
  return {
    total: findings.length,
    errors: findings.filter((f) => f.severity === 'error').length,
    warns: findings.filter((f) => f.severity === 'warn').length,
    infos: findings.filter((f) => f.severity === 'info').length,
    sectionsToRecheck: sections.filter(needsRecheck).length,
  };
}
