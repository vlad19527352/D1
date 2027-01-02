import type {
  AssistantAction,
  AssistantRunStatus,
  CheckIssueKind,
  CheckIssueStatus,
  ClaimKind,
  ClaimLinkRelation,
  ClaimStatus,
  FindingSeverity,
  LogicRunTrigger,
  SourceKind,
  SupervisorStatus,
  VariantStatus,
} from '../db/types';

export const VARIANT_STATUS_LABEL: Record<VariantStatus, string> = {
  draft: 'черновик',
  review: 'на ревью',
  approved: 'утверждён',
  archived: 'архив',
};

/** Статус согласования раздела научным руководителем. */
export const SUPERVISOR_STATUS_LABEL: Record<SupervisorStatus, string> = {
  none: 'не отправлен',
  pending: 'у руководителя',
  approved: 'подтверждён',
  rejected: 'на доработке',
};

export const SUPERVISOR_STATUS_TONE: Record<
  SupervisorStatus,
  'neutral' | 'ok' | 'warn' | 'err'
> = {
  none: 'neutral',
  pending: 'warn',
  approved: 'ok',
  rejected: 'err',
};

export const VARIANT_STATUS_TONE: Record<VariantStatus, 'neutral' | 'warn' | 'ok'> = {
  draft: 'neutral',
  review: 'warn',
  approved: 'ok',
  archived: 'neutral',
};

export const SOURCE_KIND_LABEL: Record<SourceKind, string> = {
  article: 'статья',
  book: 'книга',
  chapter: 'глава',
  thesis: 'диссертация',
  conference: 'конференция',
  report: 'отчёт',
  web: 'веб-источник',
};

export const CHECK_KIND_LABEL: Record<CheckIssueKind, string> = {
  broken_link: 'ссылка без источника',
  ambiguous_link: 'неоднозначная ссылка',
  unused_source: 'источник без ссылок',
};

export const CHECK_KIND_TONE: Record<CheckIssueKind, 'err' | 'warn' | 'info'> = {
  broken_link: 'err',
  ambiguous_link: 'warn',
  unused_source: 'info',
};

export const CHECK_STATUS_LABEL: Record<CheckIssueStatus, string> = {
  open: 'открыто',
  resolved: 'разобрано',
  ignored: 'игнорируется',
};

export const CHECK_STATUS_TONE: Record<CheckIssueStatus, 'warn' | 'ok' | 'neutral'> = {
  open: 'warn',
  resolved: 'ok',
  ignored: 'neutral',
};

export const SECTION_LABEL: Record<string, string> = {
  intro: 'Введение',
  s1_1: '1.1',
  s1_2: '1.2',
  s1_3: '1.3',
  s1_4: '1.4',
  conclusion: 'Заключение',
};

// --- Логика и реестр утверждений --------------------------------------------

export const LOGIC_RULE_LABEL: Record<string, string> = {
  no_contract: 'нет контракта раздела',
  contract_incomplete: 'контракт не заполнен',
  section_empty: 'раздел без текста',
  term_undefined: 'термин не в глоссарии',
  depends_missing: 'зависимость на удалённый раздел',
  promise_not_in_text: 'обещание не раскрыто',
  promise_duplicate: 'обещание дублируется',
  text_no_citations: 'нет ссылок в тексте',
  section_needs_recheck: 'нужна повторная проверка',
  supervisor_pending: 'раздел у научного руководителя',
  supervisor_rejected: 'раздел возвращён на доработку',
  supervisor_outdated: 'подтверждение устарело после правки',
  claim_contradicted: 'утверждение противоречит',
  claim_unsupported: 'утверждение без цитаты',
  claim_orphan: 'утверждение без раздела',
  claim_not_in_text: 'утверждения нет в тексте',
  claim_link_broken: 'битая связь утверждений',
  claim_link_contradicts: 'связь «противоречит»',
  claim_duplicate: 'дубль утверждений',
  plan_no_markers: 'план: нет разметки по пунктам',
  plan_missing_item: 'план: пункт не найден',
  plan_volume_deviation: 'план: объём пункта вне допуска',
  plan_extra_block: 'план: блок вне плана',
  plan_total_volume: 'план: общий объём',
};

export const FINDING_SEVERITY_LABEL: Record<FindingSeverity, string> = {
  error: 'ошибка',
  warn: 'предупреждение',
  info: 'заметка',
};

export const FINDING_SEVERITY_TONE: Record<FindingSeverity, 'err' | 'warn' | 'info'> = {
  error: 'err',
  warn: 'warn',
  info: 'info',
};

export const CLAIM_KIND_LABEL: Record<ClaimKind, string> = {
  thesis: 'тезис',
  argument: 'аргумент',
  fact: 'факт',
  counterargument: 'контраргумент',
};

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  unverified: 'не проверено',
  supported: 'подтверждено',
  unsupported: 'не подтверждено',
  contradicted: 'противоречит',
};

export const CLAIM_STATUS_TONE: Record<ClaimStatus, 'neutral' | 'ok' | 'warn' | 'err'> = {
  unverified: 'neutral',
  supported: 'ok',
  unsupported: 'warn',
  contradicted: 'err',
};

export const CLAIM_LINK_LABEL: Record<ClaimLinkRelation, string> = {
  supports: 'поддерживает',
  refines: 'уточняет',
  contradicts: 'противоречит',
  follows: 'следует из',
};

export const LOGIC_TRIGGER_LABEL: Record<LogicRunTrigger, string> = {
  manual: 'ручной запуск',
  change: 'после изменения',
};

// --- Ассистент (LLM) --------------------------------------------------------

export const ASSISTANT_ACTION_LABEL: Record<AssistantAction, string> = {
  generate_section: 'Сгенерировать раздел',
  rewrite_paragraph: 'Переписать абзац',
  pick_quotes: 'Подобрать цитаты',
  critique: 'Раскритиковать аргументацию',
  extract_claims: 'Извлечь утверждения',
};

export const ASSISTANT_ACTION_HINT: Record<AssistantAction, string> = {
  generate_section: 'Текст раздела по контракту и эталонам стиля',
  rewrite_paragraph: 'Вставьте абзац — вернётся переписанный вариант',
  pick_quotes: 'Укажите утверждение — подберутся цитаты из проекта',
  critique: 'Разбор логики, противоречий и повторов',
  extract_claims: 'JSON утверждений для реестра',
};

export const ASSISTANT_RUN_STATUS_LABEL: Record<AssistantRunStatus, string> = {
  done: 'готово',
  error: 'ошибка',
  cancelled: 'отменено',
};

export const ASSISTANT_RUN_STATUS_TONE: Record<
  AssistantRunStatus,
  'ok' | 'err' | 'neutral'
> = {
  done: 'ok',
  error: 'err',
  cancelled: 'neutral',
};
