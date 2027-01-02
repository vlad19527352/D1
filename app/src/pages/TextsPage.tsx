import { useEffect, useMemo, useRef, useState } from 'react';
import { useProjectVariants, useSectionVariants, useSections, useWorkSettings } from '../db/queries';
import type { Section, TextVariant, VariantStatus } from '../db/types';
import {
  createNextVariant,
  createSection,
  createVariantFromText,
  deleteSectionCascade,
  deleteVariant,
  saveSectionTitle,
  saveVariantText,
  splitSectionByHeadings,
  updateVariantStatus,
} from '../db/ops';
import { canSplitByHeadings } from '../lib/splitHeadings';
import { useUi } from '../store/ui';
import { Badge, Button, EmptyState, SELECT_CLASS } from '../components/ui';
import { FilePicker } from '../components/FilePicker';
import { InlineEdit } from '../components/InlineEdit';
import { readTextFile, sectionTitleFromFile } from '../lib/importFile';
import { errorMessage, textStats } from '../lib/format';
import { useAsyncAction } from '../lib/hooks';
import { docxFileName, exportDocxBlocks, type DocxBlock, type DocxOptions } from '../lib/exportDocx';
import { isLockedBySupervisor, needsRecheck, supervisorOutdated } from '../lib/logic';
import {
  SUPERVISOR_STATUS_LABEL,
  SUPERVISOR_STATUS_TONE,
  VARIANT_STATUS_LABEL,
  VARIANT_STATUS_TONE,
} from '../lib/labels';
import { buildStructureTree, flattenStructure } from '../lib/structure';
import type { SupervisorStatus } from '../db/types';

const EMPTY_SECTIONS_HINT =
  'Создайте раздел и введите его название или загрузите готовый текст файлом — раздел появится автоматически.';

export function TextsPage({ projectId }: { projectId: string }) {
  const [importAsSection, setImportAsSection] = useState(false);
  const [splitNote, setSplitNote] = useState('');
  // busy + ошибка импорта/разделения; runBusy блокирует повторный запуск.
  const { busy, error: importError, setError: setImportError, run: runBusy } = useAsyncAction();

  const sections = useSections(projectId);
  // Формат экспорта .docx берётся из параметров работы (вкладка «Работа»).
  const workSettings = useWorkSettings(projectId);
  const docxOptions: DocxOptions | undefined = workSettings
    ? {
        paper: workSettings.format.paper,
        fontFamily: workSettings.format.fontFamily,
        fontSize: workSettings.format.fontSize,
        lineSpacing: workSettings.format.lineSpacing,
        marginLeft: workSettings.format.marginLeft,
        marginRight: workSettings.format.marginRight,
        marginTop: workSettings.format.marginTop,
        marginBottom: workSettings.format.marginBottom,
        align: workSettings.format.align,
        firstLineIndent: workSettings.format.firstLineIndent,
        pageNumbers: workSettings.format.pageNumbers,
      }
    : undefined;
  const activeSectionId = useUi((s) => s.activeSectionId);
  const setActiveSectionId = useUi((s) => s.setActiveSectionId);
  const activeVariantId = useUi((s) => s.activeVariantId);
  const setActiveVariantId = useUi((s) => s.setActiveVariantId);

  const sectionId = activeSectionId ?? sections?.[0]?.id ?? null;
  const variants = useSectionVariants(sectionId);
  const section = sections?.find((s) => s.id === sectionId) ?? null;

  const variant = useMemo(() => {
    if (!variants || variants.length === 0) return null;
    return variants.find((v) => v.id === activeVariantId) ?? variants[variants.length - 1];
  }, [variants, activeVariantId]);

  const selectSection = (id: string | null) => {
    setActiveSectionId(id);
    setActiveVariantId(null);
  };

  const addSection = () =>
    runBusy(async () => {
      const { section: created } = await createSection(projectId);
      selectSection(created.id);
    });

  const removeSection = (id: string) =>
    runBusy(async () => {
      await deleteSectionCascade(id);
      if (sectionId === id) selectSection(null);
    });

  const createVersion = () =>
    runBusy(async () => {
      if (!variant) return;
      const created = await createNextVariant(variant);
      setActiveVariantId(created.id);
    });

  /** Удаляет выбранную версию; подтверждение — у пользователя. */
  const removeVersion = () =>
    runBusy(async () => {
      if (!variant) return;
      if ((variants ?? []).length <= 1) {
        throw new Error('Нельзя удалить единственную версию раздела.');
      }
      const ok = window.confirm(
        `Удалить версию v${variant.version}? Текст этой версии будет потерян.`,
      );
      if (!ok) return;
      await deleteVariant(variant.id);
      setActiveVariantId(null);
    });

  const hasChildren = (sections ?? []).some((s) => s.parentId === sectionId);
  const projectVariants = useProjectVariants(projectId);

  /**
   * Экспорт раздела: если у раздела есть подразделы, документ собирается
   * из него самого и всех вложенных подразделов (по порядку) — заголовок
   * главы, затем подзаголовки параграфов с их последними версиями текста.
   */
  const handleExport = () => {
    if (!section) return;
    const blocks: DocxBlock[] = [];
    const childrenOf = (id: string) => (sections ?? []).filter((s) => s.parentId === id);
    const latestVariantOf = (id: string, own: TextVariant | null): TextVariant | null => {
      if (own) return own;
      const list = (projectVariants ?? []).filter((v) => v.sectionId === id);
      if (list.length === 0) return null;
      return list.reduce((best, item) => (item.version > best.version ? item : best));
    };
    const walk = (current: Section, isRoot: boolean) => {
      blocks.push({ text: current.title, style: isRoot ? 'title' : 'heading' });
      const own = latestVariantOf(current.id, isRoot ? variant : null);
      if (own?.text.trim()) blocks.push({ text: own.text, style: 'paragraph' });
      for (const child of childrenOf(current.id)) walk(child, false);
    };
    walk(section, true);
    if (blocks.length <= 1) {
      setImportError(
        'В разделе нет текста: выберите раздел с текстом или сгенерируйте/загрузите текст.',
      );
      return;
    }
    setImportError('');
    exportDocxBlocks(
      docxFileName(section.title, variant?.version ?? 1),
      blocks,
      docxOptions,
    );
  };
  const canSplit =
    !!section &&
    !!variant &&
    !isLockedBySupervisor(section) &&
    !hasChildren &&
    canSplitByHeadings(variant.text);

  const handleSplit = () =>
    runBusy(async () => {
      if (!section) return;
      setImportError('');
      setSplitNote('');
      const result = await splitSectionByHeadings(section.id);
      setSplitNote(
        `Глава разбита по заголовкам: создано подразделов ${result.created.length} ` +
          `(блоков ${result.total}). Структура — в левой колонке «Структура разделов» ` +
          `(отступы показывают уровни: глава → подраздел → подпункт).`,
      );
    });

  const handleImport = (file: File, forceAsSection = false) =>
    runBusy(async () => {
      setImportError('');
      const imported = await readTextFile(file);
      if (!imported.text) {
        setImportError('Файл пустой или текст не извлёкся.');
        return;
      }

      if (forceAsSection || importAsSection) {
        const { section: created, variant: createdVariant } = await createSection(projectId, {
          title: sectionTitleFromFile(file.name),
          text: imported.text,
          importedFrom: imported.fileName,
        });
        setActiveSectionId(created.id);
        setActiveVariantId(createdVariant.id);
        return;
      }

      if (!sectionId) {
        setImportError('Сначала выберите раздел.');
        return;
      }

      const created = await createVariantFromText({
        projectId,
        sectionId,
        text: imported.text,
        parentVariantId: variant?.id ?? null,
        importedFrom: imported.fileName,
      });
      setActiveVariantId(created.id);
    });

  if (!sections) return <div className="p-6 text-sm text-slate-500">Загрузка…</div>;

  if (sections.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <EmptyState title="Разделов пока нет">{EMPTY_SECTIONS_HINT}</EmptyState>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="primary" onClick={addSection} disabled={busy}>
            Создать раздел
          </Button>
          <FilePicker onPick={(file) => handleImport(file, true)} disabled={busy} />
        </div>
        {importError && <p className="text-xs text-rose-400">{importError}</p>}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 gap-4">
      <SectionList
        sections={sections}
        activeId={sectionId}
        busy={busy}
        onSelect={selectSection}
        onRemove={removeSection}
        onAdd={addSection}
      />

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {section && (
          <InlineEdit
            key={section.id}
            value={section.title ?? ''}
            mode="change"
            onCommit={(title) => void saveSectionTitle(section.id, title)}
            placeholder="Название раздела"
            className="w-full py-1 text-xl font-semibold text-slate-100"
          />
        )}

        <VariantToolbar
          variants={variants ?? []}
          variant={variant}
          busy={busy}
          needsRecheckFlag={section ? needsRecheck(section) : false}
          supervisorStatus={section?.supervisorStatus ?? 'none'}
          outdated={section ? supervisorOutdated(section) : false}
          locked={isLockedBySupervisor(section)}
          canSplit={canSplit}
          onSplit={handleSplit}
          importAsSection={importAsSection}
          onImportAsSectionChange={setImportAsSection}
          onSelectVariant={setActiveVariantId}
          onCreateVersion={createVersion}
          onDeleteVersion={removeVersion}
          onImport={handleImport}
          onExport={handleExport}
          exportHint={
            hasChildren
              ? 'Скачать главу целиком (.docx): заголовок и все вложенные подразделы'
              : 'Скачать текст раздела в Word (.docx) вместе со списком источников, если он есть в тексте'
          }
        />

        {importError && (
          <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {importError}
          </div>
        )}
        {splitNote && (
          <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            {splitNote}
          </div>
        )}

        {variant ? (
          <VariantEditor key={variant.id} variant={variant} locked={isLockedBySupervisor(section)} />
        ) : (
          <EmptyState title="Выберите раздел" />
        )}
      </div>
    </div>
  );
}

/** Значок статуса согласования раздела научным руководителем. */
export function SupervisorMark({ status }: { status: SupervisorStatus }) {
  if (status === 'none') return null;
  const symbol = status === 'approved' ? '✓' : status === 'pending' ? '…' : '!';
  const color =
    status === 'approved'
      ? 'text-emerald-400'
      : status === 'pending'
        ? 'text-amber-400'
        : 'text-rose-400';
  return (
    <span
      className={`shrink-0 text-xs font-bold ${color}`}
      title={`Научный руководитель: ${SUPERVISOR_STATUS_LABEL[status]}`}
      aria-label={`Научный руководитель: ${SUPERVISOR_STATUS_LABEL[status]}`}
    >
      {symbol}
    </span>
  );
}

function SectionList({
  sections,
  activeId,
  busy,
  onSelect,
  onRemove,
  onAdd,
}: {
  sections: Section[];
  activeId: string | null;
  busy: boolean;
  onSelect: (id: string | null) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
}) {
  // Дерево всех уровней: глава → подразделы → подпункты.
  const nodes = flattenStructure(buildStructureTree(sections));

  return (
    <div className="flex w-72 shrink-0 flex-col">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs uppercase tracking-wide text-slate-500">
          Структура разделов
          <span className="ml-1 normal-case text-slate-600">({nodes.length})</span>
        </p>
        <Button onClick={onAdd} disabled={busy} aria-label="Добавить раздел">
          +
        </Button>
      </div>
      <div className="space-y-1 overflow-auto">
        {nodes.map(({ section, depth }) => {
          const active = section.id === activeId;
          return (
            <div
              key={section.id}
              className={`group flex items-start rounded-md transition-colors ${
                active ? 'bg-ink-800' : 'hover:bg-ink-800/50'
              }`}
            >
              <button
                onClick={() => onSelect(section.id)}
                className={`min-w-0 flex-1 break-words py-1.5 pr-2 text-left text-sm leading-5 ${
                  depth === 0 ? 'font-medium' : ''
                } ${active ? 'text-slate-100' : 'text-slate-400'}`}
                style={{ paddingLeft: 12 + depth * 14 }}
                title={section.title || 'Без названия'}
              >
                {section.title || 'Без названия'}
              </button>
              <SupervisorMark status={section.supervisorStatus ?? 'none'} />
              <button
                onClick={() => onRemove(section.id)}
                disabled={busy}
                aria-label="Удалить раздел"
                title="Удалить раздел"
                className="mr-1 shrink-0 rounded px-1.5 py-1 text-xs text-slate-600 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VariantToolbar({
  variants,
  variant,
  busy,
  needsRecheckFlag,
  supervisorStatus,
  outdated,
  locked,
  canSplit,
  onSplit,
  importAsSection,
  onImportAsSectionChange,
  onSelectVariant,
  onCreateVersion,
  onDeleteVersion,
  onImport,
  onExport,
  exportHint,
}: {
  variants: TextVariant[];
  variant: TextVariant | null;
  busy: boolean;
  needsRecheckFlag: boolean;
  supervisorStatus: SupervisorStatus;
  outdated: boolean;
  locked: boolean;
  canSplit: boolean;
  onSplit: () => void;
  importAsSection: boolean;
  onImportAsSectionChange: (value: boolean) => void;
  onSelectVariant: (id: string) => void;
  onCreateVersion: () => void;
  onDeleteVersion: () => void;
  onImport: (file: File) => void;
  onExport: () => void;
  exportHint: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {variants.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {variants.map((item) => (
            <button
              key={item.id}
              onClick={() => onSelectVariant(item.id)}
              className={`rounded px-2 py-1 text-xs transition-colors ${
                item.id === variant?.id
                  ? 'bg-accent/20 text-accent-soft'
                  : 'bg-ink-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              v{item.version}
            </button>
          ))}
        </div>
      )}

      {variant && (
        <Badge tone={VARIANT_STATUS_TONE[variant.status]}>{VARIANT_STATUS_LABEL[variant.status]}</Badge>
      )}
      {needsRecheckFlag && <Badge tone="warn">нужна проверка</Badge>}
      {supervisorStatus !== 'none' && (
        <Badge tone={supervisorStatus === 'approved' && outdated ? 'warn' : SUPERVISOR_STATUS_TONE[supervisorStatus]}>
          научрук: {SUPERVISOR_STATUS_LABEL[supervisorStatus]}
          {supervisorStatus === 'approved' && outdated ? ' · текст изменён' : ''}
        </Badge>
      )}
      {locked && <Badge tone="info">🔒 правка заблокирована</Badge>}
      {variant?.importedFrom && <Badge tone="info">импорт: {variant.importedFrom}</Badge>}

      <div className="ml-auto flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-slate-400">
          <input
            type="checkbox"
            checked={importAsSection}
            onChange={(e) => onImportAsSectionChange(e.target.checked)}
            className="accent-sky-500"
          />
          новый раздел
        </label>
        <FilePicker onPick={onImport} disabled={busy || locked} title="Загрузить готовый текст" />
        {canSplit && (
          <Button onClick={onSplit} disabled={busy || locked} title="Создать подразделы по заголовкам текста">
            Разбить на подразделы
          </Button>
        )}
        <Button onClick={onCreateVersion} disabled={!variant || busy || locked}>
          Новая версия
        </Button>
        {variant && variants.length > 1 && (
          <Button
            variant="danger"
            onClick={onDeleteVersion}
            disabled={busy || locked}
            title="Удалить выбранную версию текста"
          >
            Удалить v{variant.version}
          </Button>
        )}
        <Button
          onClick={onExport}
          disabled={busy}
          title={exportHint}
        >
          Экспорт .docx
        </Button>
        {variant && (
          <select
            value={variant.status}
            onChange={(e) => void updateVariantStatus(variant.id, e.target.value as VariantStatus)}
            className={SELECT_CLASS}
            disabled={locked}
          >
            {Object.entries(VARIANT_STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

function VariantEditor({ variant, locked }: { variant: TextVariant; locked: boolean }) {
  const [text, setText] = useState(variant.text);
  const [state, setState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [error, setError] = useState('');
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(variant.text);
  const dirty = useRef(false);
  const stats = textStats(text);

  useEffect(() => {
    return () => {
      window.clearTimeout(timer.current);
      if (dirty.current) void saveVariantText(variant.id, latest.current).catch(() => undefined);
    };
  }, [variant.id]);

  const onChange = (value: string) => {
    if (locked) return;
    setText(value);
    latest.current = value;
    dirty.current = true;
    setState('saving');
    setError('');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        await saveVariantText(variant.id, value);
        dirty.current = false;
        setState('saved');
      } catch (e) {
        dirty.current = false;
        setState('error');
        setError(errorMessage(e));
      }
    }, 600);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        readOnly={locked}
        placeholder="Текст раздела. Начните писать или сгенерируйте через ассистента…"
        className={`min-h-[320px] flex-1 resize-none rounded-lg border border-ink-800 p-5 font-serif text-[15px] leading-7 outline-none placeholder:text-slate-600 ${
          locked
            ? 'cursor-not-allowed bg-ink-800/60 text-slate-400'
            : 'bg-ink-900/50 text-slate-100 focus:border-accent/40'
        }`}
      />
      {locked && (
        <div className="rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-300">
          🔒 Текст подтверждён научным руководителем — правка заблокирована. Чтобы изменить текст,
          переведите раздел в статус «у руководителя» (вкладка «Карта»).
        </div>
      )}
      {error && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}
      <div className="flex items-center gap-4 text-xs text-slate-500">
        <span>{stats.chars} знаков</span>
        <span>{stats.words} слов</span>
        <span
          className={`ml-auto ${
            state === 'error'
              ? 'text-rose-400'
              : state === 'saving'
                ? 'text-amber-400'
                : 'text-emerald-400'
          }`}
        >
          {state === 'error' ? 'Не сохранено' : state === 'saving' ? 'Сохранение…' : 'Сохранено'}
        </span>
      </div>
    </div>
  );
}
