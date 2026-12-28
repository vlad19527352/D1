import { useEffect, useMemo, useRef, useState } from 'react';
import { useSectionVariants, useSections } from '../db/queries';
import type { Section, TextVariant, VariantStatus } from '../db/types';
import {
  createNextVariant,
  createSection,
  createVariantFromText,
  deleteSectionCascade,
  saveSectionTitle,
  saveVariantText,
  updateVariantStatus,
} from '../db/ops';
import { useUi } from '../store/ui';
import { Badge, Button, EmptyState, SELECT_CLASS } from '../components/ui';
import { FilePicker } from '../components/FilePicker';
import { InlineEdit } from '../components/InlineEdit';
import { readTextFile, sectionTitleFromFile } from '../lib/importFile';
import { errorMessage, textStats } from '../lib/format';
import { docxFileName, exportDocx } from '../lib/exportDocx';
import { needsRecheck } from '../lib/logic';
import { VARIANT_STATUS_LABEL, VARIANT_STATUS_TONE } from '../lib/labels';

const EMPTY_SECTIONS_HINT =
  'Создайте раздел и введите его название или загрузите готовый текст файлом — раздел появится автоматически.';

export function TextsPage({ projectId }: { projectId: string }) {
  const [busy, setBusy] = useState(false);
  const [importAsSection, setImportAsSection] = useState(false);
  const [importError, setImportError] = useState('');

  const sections = useSections(projectId);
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

  const runBusy = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setImportError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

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
          importAsSection={importAsSection}
          onImportAsSectionChange={setImportAsSection}
          onSelectVariant={setActiveVariantId}
          onCreateVersion={createVersion}
          onImport={handleImport}
          sectionTitle={section?.title ?? ''}
        />

        {importError && (
          <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {importError}
          </div>
        )}

        {variant ? <VariantEditor key={variant.id} variant={variant} /> : <EmptyState title="Выберите раздел" />}
      </div>
    </div>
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
  return (
    <div className="flex w-44 shrink-0 flex-col">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs uppercase tracking-wide text-slate-500">Разделы</p>
        <Button onClick={onAdd} disabled={busy} aria-label="Добавить раздел">
          +
        </Button>
      </div>
      <div className="space-y-1 overflow-auto">
        {sections.map((section) => {
          const active = section.id === activeId;
          return (
            <div
              key={section.id}
              className={`group flex items-center rounded-md transition-colors ${
                active ? 'bg-ink-800' : 'hover:bg-ink-800/50'
              }`}
            >
              <button
                onClick={() => onSelect(section.id)}
                className={`min-w-0 flex-1 truncate py-2 text-left text-sm ${
                  section.parentId ? 'pl-6 pr-3' : 'px-3'
                } ${active ? 'text-slate-100' : 'text-slate-400'}`}
                title={section.title || 'Без названия'}
              >
                {section.title || 'Без названия'}
              </button>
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
  importAsSection,
  onImportAsSectionChange,
  onSelectVariant,
  onCreateVersion,
  onImport,
  sectionTitle,
}: {
  variants: TextVariant[];
  variant: TextVariant | null;
  busy: boolean;
  needsRecheckFlag: boolean;
  importAsSection: boolean;
  onImportAsSectionChange: (value: boolean) => void;
  onSelectVariant: (id: string) => void;
  onCreateVersion: () => void;
  onImport: (file: File) => void;
  sectionTitle: string;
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
        <FilePicker onPick={onImport} disabled={busy} title="Загрузить готовый текст" />
        <Button onClick={onCreateVersion} disabled={!variant || busy}>
          Новая версия
        </Button>
        <Button
          onClick={() =>
            variant && exportDocx(docxFileName(sectionTitle, variant.version), sectionTitle, variant.text)
          }
          disabled={!variant || busy}
          title="Скачать текст раздела в Word (.docx) вместе со списком источников, если он есть в тексте"
        >
          Экспорт .docx
        </Button>
        {variant && (
          <select
            value={variant.status}
            onChange={(e) => void updateVariantStatus(variant.id, e.target.value as VariantStatus)}
            className={SELECT_CLASS}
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

function VariantEditor({ variant }: { variant: TextVariant }) {
  const [text, setText] = useState(variant.text);
  const [state, setState] = useState<'saved' | 'saving'>('saved');
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(variant.text);
  const dirty = useRef(false);
  const stats = textStats(text);

  useEffect(() => {
    return () => {
      window.clearTimeout(timer.current);
      if (dirty.current) void saveVariantText(variant.id, latest.current);
    };
  }, [variant.id]);

  const onChange = (value: string) => {
    setText(value);
    latest.current = value;
    dirty.current = true;
    setState('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      await saveVariantText(variant.id, value);
      dirty.current = false;
      setState('saved');
    }, 600);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Текст раздела. Начните писать или сгенерируйте через ассистента…"
        className="min-h-[320px] flex-1 resize-none rounded-lg border border-ink-800 bg-ink-900/50 p-5 font-serif text-[15px] leading-7 text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/40"
      />
      <div className="flex items-center gap-4 text-xs text-slate-500">
        <span>{stats.chars} знаков</span>
        <span>{stats.words} слов</span>
        <span className={`ml-auto ${state === 'saving' ? 'text-amber-400' : 'text-emerald-400'}`}>
          {state === 'saving' ? 'Сохранение…' : 'Сохранено'}
        </span>
      </div>
    </div>
  );
}
