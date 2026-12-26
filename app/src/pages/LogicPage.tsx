import { useMemo, useState } from 'react';
import {
  useAssistantSettings,
  useClaims,
  useLatestLogicRun,
  useLogicRuns,
  useSections,
} from '../db/queries';
import type {
  Claim,
  ClaimKind,
  ClaimStatus,
  FindingSeverity,
  LogicFinding,
} from '../db/types';
import {
  clearLogicRuns,
  createClaim,
  deleteClaim,
  runLogicCheck,
  updateClaim,
} from '../db/ops';
import { needsRecheck } from '../lib/logic';
import { Badge, Button, SELECT_CLASS } from '../components/ui';
import { InlineEdit } from '../components/InlineEdit';
import { errorMessage, formatDateTime } from '../lib/format';
import {
  CLAIM_KIND_LABEL,
  CLAIM_STATUS_LABEL,
  CLAIM_STATUS_TONE,
  FINDING_SEVERITY_LABEL,
  FINDING_SEVERITY_TONE,
  LOGIC_RULE_LABEL,
  LOGIC_TRIGGER_LABEL,
} from '../lib/labels';

type SeverityFilter = 'all' | FindingSeverity;

const SEVERITY_FILTERS: { key: SeverityFilter; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'error', label: 'Ошибки' },
  { key: 'warn', label: 'Предупреждения' },
  { key: 'info', label: 'Заметки' },
];

export function LogicPage({ projectId }: { projectId: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [severity, setSeverity] = useState<SeverityFilter>('all');

  const sections = useSections(projectId);
  const claims = useClaims(projectId);
  const runs = useLogicRuns(projectId);
  const latest = useLatestLogicRun(projectId);
  const assistant = useAssistantSettings();
  const criticEnabled = assistant?.criticEnabled ?? false;

  const runBusy = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const sectionTitle = useMemo(() => {
    const map = new Map((sections ?? []).map((section) => [section.id, section.title || 'Без названия']));
    return (id: string | null) => (id ? map.get(id) ?? 'удалённый раздел' : '—');
  }, [sections]);

  const findings = latest?.findings ?? [];
  const visibleFindings = useMemo(
    () => findings.filter((f) => severity === 'all' || f.severity === severity),
    [findings, severity],
  );

  const toRecheck = (sections ?? []).filter(needsRecheck);
  const lastContentChange = (sections ?? []).reduce(
    (max, section) => Math.max(max, section.contentUpdatedAt ?? 0),
    0,
  );
  const gateStale = toRecheck.length > 0 || (latest ? latest.createdAt < lastContentChange : false);

  const counts = useMemo(
    () => ({
      total: findings.length,
      errors: findings.filter((f) => f.severity === 'error').length,
      warns: findings.filter((f) => f.severity === 'warn').length,
      infos: findings.filter((f) => f.severity === 'info').length,
    }),
    [findings],
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {/* Шлюз: обязательная проверка после изменения текста */}
      <div
        className={`rounded-lg border p-4 ${
          gateStale
            ? 'border-amber-500/40 bg-amber-500/5'
            : 'border-emerald-500/30 bg-emerald-500/5'
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-500">Шлюз логической целостности</p>
            <p className="text-sm text-slate-200">
              {gateStale
                ? toRecheck.length > 0
                  ? `Изменены после последней проверки: ${toRecheck.length} разд. (${toRecheck
                      .map((section) => section.title || 'Без названия')
                      .join(', ')})`
                  : 'Текст менялся после последнего прогона — нужна повторная проверка'
                : latest
                  ? 'Проверка актуальна: после последнего прогона текст не менялся'
                  : 'Проверок ещё не было'}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => void runBusy(async () => void (await runLogicCheck(projectId, 'manual')))}
            >
              Запустить проверку
            </Button>
            {runs && runs.length > 0 && (
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void runBusy(() => clearLogicRuns(projectId))}
              >
                Очистить историю
              </Button>
            )}
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {criticEnabled
            ? 'LLM-критик включён: его можно запустить вручную действием «Раскритиковать аргументацию» в панели ассистента.'
            : 'Шлюз работает на правилах, без LLM: вызовы модели не требуются.'}{' '}
          Переключить — на вкладке «Ассистент».
        </p>
        {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
      </div>

      {/* Сводка последнего прогона */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <Stat label="Находок" value={counts.total} />
        <Stat label="Ошибок" value={counts.errors} tone="err" />
        <Stat label="Предупреждений" value={counts.warns} tone="warn" />
        <Stat label="Заметок" value={counts.infos} tone="info" />
        <Stat label="Разделов к перепроверке" value={toRecheck.length} tone={toRecheck.length ? 'warn' : 'ok'} />
      </div>

      {/* Находки последнего прогона */}
      <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Находки последнего прогона</h2>
          {latest && (
            <span className="text-xs text-slate-500">
              {formatDateTime(latest.createdAt)} · {LOGIC_TRIGGER_LABEL[latest.trigger ?? 'manual']}
            </span>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {SEVERITY_FILTERS.map((item) => (
              <button
                key={item.key}
                onClick={() => setSeverity(item.key)}
                className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                  severity === item.key
                    ? 'bg-accent/20 text-accent-soft'
                    : 'bg-ink-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {!latest ? (
          <p className="text-sm text-slate-500">
            Прогонов ещё не было. Заполните контракты разделов на вкладке «Карта» и запустите проверку.
          </p>
        ) : visibleFindings.length === 0 ? (
          <p className="text-sm text-emerald-300">Находок по выбранному фильтру нет.</p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-auto pr-1">
            {visibleFindings.map((item) => (
              <FindingCard key={item.id} finding={item} sectionTitle={sectionTitle} />
            ))}
          </ul>
        )}
      </div>

      {/* Реестр утверждений */}
      <ClaimsRegistry projectId={projectId} claims={claims ?? []} sections={sections ?? []} />

      {/* История прогонов */}
      <div className="min-h-0 flex-1 overflow-auto">
        <p className="mb-2 text-xs uppercase tracking-wide text-slate-500">История прогонов</p>
        {runs && runs.length > 0 ? (
          <ul className="space-y-2">
            {runs.map((run) => (
              <li
                key={run.id}
                className="flex flex-wrap items-center gap-3 rounded-md border border-ink-800 px-3 py-2 text-sm"
              >
                <span className="text-slate-300">{formatDateTime(run.createdAt)}</span>
                <Badge tone={run.trigger === 'change' ? 'info' : 'neutral'}>
                  {LOGIC_TRIGGER_LABEL[run.trigger ?? 'manual']}
                </Badge>
                <span className="text-xs text-slate-500">{run.scope}</span>
                <span className="ml-auto text-xs text-slate-500">{run.findings.length} находок</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Прогонов ещё не было.</p>
        )}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: number;
  tone?: 'neutral' | 'ok' | 'warn' | 'err' | 'info';
}) {
  const toneClass = {
    neutral: 'text-slate-200',
    ok: 'text-emerald-300',
    warn: 'text-amber-300',
    err: 'text-rose-300',
    info: 'text-sky-300',
  }[tone];
  return (
    <div className="rounded-md border border-ink-800 bg-ink-900/60 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-0.5 text-lg font-semibold ${toneClass}`}>{value}</p>
    </div>
  );
}

function FindingCard({
  finding,
  sectionTitle,
}: {
  finding: LogicFinding;
  sectionTitle: (id: string | null) => string;
}) {
  return (
    <li className="rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={FINDING_SEVERITY_TONE[finding.severity]}>
          {FINDING_SEVERITY_LABEL[finding.severity]}
        </Badge>
        <span className="text-xs text-slate-400">
          {LOGIC_RULE_LABEL[finding.rule] ?? finding.rule}
        </span>
        {finding.sectionId && (
          <span className="text-xs text-slate-500">· {sectionTitle(finding.sectionId)}</span>
        )}
      </div>
      <p className="mt-1 text-sm text-slate-200">{finding.message}</p>
      {finding.excerpt && (
        <p className="mt-1 text-xs leading-5 text-slate-500">«{finding.excerpt}»</p>
      )}
    </li>
  );
}

function ClaimsRegistry({
  projectId,
  claims,
  sections,
}: {
  projectId: string;
  claims: Claim[];
  sections: { id: string; title: string }[];
}) {
  const [text, setText] = useState('');
  const [kind, setKind] = useState<ClaimKind>('thesis');
  const [sectionId, setSectionId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await createClaim(projectId, {
        text,
        kind,
        sectionId: sectionId || null,
      });
      setText('');
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-slate-200">Реестр утверждений</h2>
        <span className="text-xs text-slate-500">
          {claims.length > 0 ? `${claims.length} шт.` : 'пусто'}
        </span>
      </div>

      <div className="mb-3 flex flex-wrap items-start gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          placeholder="Утверждение: тезис, аргумент, факт…"
          className="min-w-[280px] flex-1 resize-none rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/60"
        />
        <select value={kind} onChange={(e) => setKind(e.target.value as ClaimKind)} className={SELECT_CLASS}>
          {Object.entries(CLAIM_KIND_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} className={SELECT_CLASS}>
          <option value="">без раздела</option>
          {sections.map((section) => (
            <option key={section.id} value={section.id}>
              {section.title || 'Без названия'}
            </option>
          ))}
        </select>
        <Button variant="primary" disabled={busy || !text.trim()} onClick={() => void add()}>
          Добавить
        </Button>
      </div>

      {error && <p className="mb-2 text-xs text-rose-400">{error}</p>}

      {claims.length === 0 ? (
        <p className="text-sm text-slate-500">
          Утверждений пока нет. Добавьте ключевые тезисы — проверка найдёт те, что не подкреплены
          цитатой, не привязаны к разделу или противоречат друг другу.
        </p>
      ) : (
        <ul className="max-h-80 space-y-2 overflow-auto pr-1">
          {claims.map((claim) => (
            <ClaimCard key={claim.id} claim={claim} sections={sections} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ClaimCard({
  claim,
  sections,
}: {
  claim: Claim;
  sections: { id: string; title: string }[];
}) {
  return (
    <li className="rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <InlineEdit
          key={`${claim.id}-text`}
          value={claim.text}
          multiline
          onCommit={(value) => void updateClaim(claim.id, { text: value })}
          placeholder="Текст утверждения…"
          className="min-w-[260px] flex-1 py-1 text-sm text-slate-200"
        />
        <select
          value={claim.kind}
          onChange={(e) => void updateClaim(claim.id, { kind: e.target.value as ClaimKind })}
          className={SELECT_CLASS}
        >
          {Object.entries(CLAIM_KIND_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={claim.status}
          onChange={(e) => void updateClaim(claim.id, { status: e.target.value as ClaimStatus })}
          className={SELECT_CLASS}
        >
          {Object.entries(CLAIM_STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={claim.sectionId ?? ''}
          onChange={(e) =>
            void updateClaim(claim.id, { sectionId: e.target.value ? e.target.value : null })
          }
          className={SELECT_CLASS}
        >
          <option value="">без раздела</option>
          {sections.map((section) => (
            <option key={section.id} value={section.id}>
              {section.title || 'Без названия'}
            </option>
          ))}
        </select>
        <button
          onClick={() => void deleteClaim(claim.id)}
          aria-label="Удалить утверждение"
          title="Удалить утверждение"
          className="shrink-0 rounded px-1.5 py-1 text-xs text-slate-600 hover:bg-rose-500/10 hover:text-rose-400"
        >
          ✕
        </button>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <Badge tone={CLAIM_STATUS_TONE[claim.status]}>{CLAIM_STATUS_LABEL[claim.status]}</Badge>
        <span>цитат: {claim.quoteIds.length}</span>
        {claim.links && claim.links.length > 0 && <span>связей: {claim.links.length}</span>}
      </div>
    </li>
  );
}
