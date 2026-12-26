import { useMemo, useState, type ReactNode } from 'react';
import { useCheckIssues, useCheckRun } from '../db/queries';
import type { BibEntryRef, CheckIssue, CheckIssueKind, CheckIssueStatus } from '../db/types';
import {
  clearCheckRun,
  ignoreCheckIssue,
  importLinkCheck,
  reopenCheckIssue,
  resolveCheckIssue,
  updateCheckIssue,
  type LinkIssuesPayload,
} from '../db/ops';
import { Badge, Button, EmptyState, SELECT_CLASS } from '../components/ui';
import { FilePicker } from '../components/FilePicker';
import { InlineEdit } from '../components/InlineEdit';
import { JSON_ACCEPT, readJsonFile } from '../lib/importFile';
import { errorMessage, formatDateTime } from '../lib/format';
import {
  CHECK_KIND_LABEL,
  CHECK_KIND_TONE,
  CHECK_STATUS_LABEL,
  CHECK_STATUS_TONE,
  SECTION_LABEL,
} from '../lib/labels';

type KindFilter = 'all' | CheckIssueKind;
type StatusFilter = 'all' | CheckIssueStatus;

const KIND_FILTERS: { key: KindFilter; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'broken_link', label: 'Ссылки без источника' },
  { key: 'ambiguous_link', label: 'Неоднозначные' },
  { key: 'unused_source', label: 'Источники без ссылок' },
];

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'Любой статус' },
  { key: 'open', label: 'Открытые' },
  { key: 'resolved', label: 'Разобранные' },
  { key: 'ignored', label: 'Игнорируемые' },
];

function sectionTitle(section: string): string {
  if (!section) return '—';
  return SECTION_LABEL[section] ?? section;
}

export function CheckPage({ projectId }: { projectId: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const run = useCheckRun(projectId);
  const issues = useCheckIssues(projectId);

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

  const handleImport = (file: File) =>
    runBusy(async () => {
      const payload = await readJsonFile<LinkIssuesPayload>(file);
      await importLinkCheck(projectId, payload, file.name);
    });

  const counts = useMemo(() => {
    const list = issues ?? [];
    return {
      total: list.length,
      open: list.filter((i) => i.status === 'open').length,
      resolved: list.filter((i) => i.status === 'resolved').length,
      ignored: list.filter((i) => i.status === 'ignored').length,
      broken: list.filter((i) => i.kind === 'broken_link').length,
      ambiguous: list.filter((i) => i.kind === 'ambiguous_link').length,
      unused: list.filter((i) => i.kind === 'unused_source').length,
    };
  }, [issues]);

  const visible = useMemo(() => {
    const list = issues ?? [];
    return list.filter((issue) => {
      if (kindFilter !== 'all' && issue.kind !== kindFilter) return false;
      if (statusFilter !== 'all' && issue.status !== statusFilter) return false;
      return true;
    });
  }, [issues, kindFilter, statusFilter]);

  if (!run || !issues) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <EmptyState title="Сверка ещё не загружена">
          Загрузите файл link_issues.json — приложение покажет ссылки без источника,
          неоднозначные ссылки и источники, на которые нет ссылок в тексте.
        </EmptyState>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <FilePicker
            onPick={handleImport}
            disabled={busy}
            label="Загрузить сверку (JSON)"
            accept={JSON_ACCEPT}
          />
        </div>
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-500">Сверка ссылок и списка</p>
            <p className="text-sm text-slate-300">
              {run.fileName} · {formatDateTime(run.createdAt)}
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <FilePicker
              onPick={handleImport}
              disabled={busy}
              label="Загрузить другую сверку"
              accept={JSON_ACCEPT}
            />
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => void runBusy(() => clearCheckRun(projectId))}
            >
              Очистить сверку
            </Button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4 lg:grid-cols-7">
          <Stat label="Всего замечаний" value={counts.total} />
          <Stat label="Открытых" value={counts.open} tone="warn" />
          <Stat label="Разобрано" value={counts.resolved} tone="ok" />
          <Stat label="Игнорируется" value={counts.ignored} />
          <Stat label="Ссылки без источника" value={counts.broken} tone="err" />
          <Stat label="Неоднозначные" value={counts.ambiguous} tone="warn" />
          <Stat label="Источники без ссылок" value={counts.unused} tone="info" />
        </div>

        {error && (
          <div className="mt-3 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {KIND_FILTERS.map((item) => (
          <FilterButton
            key={item.key}
            active={kindFilter === item.key}
            onClick={() => setKindFilter(item.key)}
          >
            {item.label}
          </FilterButton>
        ))}
        <span className="mx-1 text-slate-700">|</span>
        {STATUS_FILTERS.map((item) => (
          <FilterButton
            key={item.key}
            active={statusFilter === item.key}
            onClick={() => setStatusFilter(item.key)}
          >
            {item.label}
          </FilterButton>
        ))}
        <span className="ml-auto text-xs text-slate-500">
          показано: {visible.length} из {counts.total}
        </span>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-auto pr-1">
        {visible.length === 0 && (
          <EmptyState title="Нет замечаний по выбранным фильтрам" />
        )}
        {visible.map((issue) => (
          <IssueCard key={issue.id} issue={issue} sources={run.sources} />
        ))}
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

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
        active ? 'bg-accent/20 text-accent-soft' : 'bg-ink-800 text-slate-400 hover:text-slate-200'
      }`}
    >
      {children}
    </button>
  );
}

function IssueCard({ issue, sources }: { issue: CheckIssue; sources: BibEntryRef[] }) {
  const [selected, setSelected] = useState<string>(
    issue.entryIndex != null ? String(issue.entryIndex) : '',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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

  const bind = (index: number) =>
    runBusy(async () => {
      setSelected(String(index));
      await resolveCheckIssue(issue.id, index);
    });

  const isLink = issue.kind !== 'unused_source';
  const title = isLink
    ? `${sectionTitle(issue.section)} · ${issue.shown || 'ссылка'} · параграф ${issue.paragraph ?? '—'}`
    : `Запись списка ${issue.entryIndex ?? '—'}`;

  return (
    <div
      className={`rounded-lg border p-4 ${
        issue.status === 'open'
          ? 'border-ink-700 bg-ink-900/50'
          : 'border-ink-800 bg-ink-900/20 opacity-80'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={CHECK_KIND_TONE[issue.kind]}>{CHECK_KIND_LABEL[issue.kind]}</Badge>
        <Badge tone={CHECK_STATUS_TONE[issue.status]}>{CHECK_STATUS_LABEL[issue.status]}</Badge>
        <span className="text-sm font-medium text-slate-200">{title}</span>
        {issue.reason && <span className="text-xs text-slate-500">{issue.reason}</span>}
      </div>

      {isLink && issue.context && (
        <p className="mt-2 max-h-24 overflow-auto rounded bg-ink-950/60 px-3 py-2 text-xs leading-5 text-slate-400">
          …{issue.context}…
        </p>
      )}

      {isLink && issue.url && (
        <p className="mt-1 break-all text-xs text-slate-500">
          URL: <span className="text-slate-400">{issue.url}</span>
        </p>
      )}

      {!isLink && (
        <p className="mt-2 text-sm leading-6 text-slate-300">{issue.context}</p>
      )}

      {issue.kind === 'ambiguous_link' && issue.candidates.length > 0 && (
        <div className="mt-3 space-y-1">
          <p className="text-xs uppercase tracking-wide text-slate-500">Кандидаты</p>
          {issue.candidates.map((cand) => (
            <div
              key={cand.index}
              className="flex items-start gap-2 rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2 text-xs"
            >
              <span className="shrink-0 text-slate-500">#{cand.index}</span>
              <span className="min-w-0 flex-1 text-slate-300">{cand.text}</span>
              <Button
                className="shrink-0"
                disabled={busy || issue.status === 'resolved'}
                onClick={() => void bind(cand.index)}
              >
                Привязать
              </Button>
            </div>
          ))}
        </div>
      )}

      {isLink && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Привязать к записи:</span>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className={SELECT_CLASS}
          >
            <option value="">— выберите запись —</option>
            {sources.map((src) => (
              <option key={src.index} value={String(src.index)}>
                #{src.index} · {src.text.slice(0, 80)}
              </option>
            ))}
          </select>
          <Button
            disabled={busy || !selected || issue.status === 'resolved'}
            onClick={() => void bind(Number(selected))}
          >
            Привязать
          </Button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <InlineEdit
          key={issue.id}
          value={issue.note}
          mode="blur"
          onCommit={(note) => void updateCheckIssue(issue.id, { note })}
          placeholder="Заметка к разбору…"
          className="min-w-[220px] flex-1 py-1 text-xs text-slate-300"
        />
        {issue.status === 'open' ? (
          <>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => void runBusy(() => resolveCheckIssue(issue.id))}
            >
              Разобрано
            </Button>
            <Button disabled={busy} onClick={() => void runBusy(() => ignoreCheckIssue(issue.id))}>
              Игнорировать
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={() => void runBusy(() => reopenCheckIssue(issue.id))}>
            Вернуть в работу
          </Button>
        )}
      </div>

      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
    </div>
  );
}
