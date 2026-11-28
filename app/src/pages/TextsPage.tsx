import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId } from '../db/db';
import type { TextVariant, VariantStatus } from '../db/types';
import { useUi } from '../store/ui';
import { Badge, Button, EmptyState } from '../components/ui';
import { readTextFile, sectionTitleFromFile } from '../lib/importFile';

const STATUS_LABEL: Record<VariantStatus, string> = {
  draft: 'черновик',
  review: 'на ревью',
  approved: 'утверждён',
  archived: 'архив',
};

const STATUS_TONE: Record<VariantStatus, 'neutral' | 'warn' | 'ok'> = {
  draft: 'neutral',
  review: 'warn',
  approved: 'ok',
  archived: 'neutral',
};

export function TextsPage({ projectId }: { projectId: string }) {
  const [busy, setBusy] = useState(false);
  const [importAsSection, setImportAsSection] = useState(false);
  const [importError, setImportError] = useState('');
  const fileInput = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const sections = useLiveQuery(
    () => db.sections.where('projectId').equals(projectId).sortBy('order'),
    [projectId],
  );

  const activeSectionId = useUi((s) => s.activeSectionId);
  const setActiveSectionId = useUi((s) => s.setActiveSectionId);
  const activeVariantId = useUi((s) => s.activeVariantId);
  const setActiveVariantId = useUi((s) => s.setActiveVariantId);

  const sectionId = activeSectionId ?? sections?.[0]?.id ?? null;

  const variants = useLiveQuery(
    () =>
      sectionId
        ? db.variants.where('sectionId').equals(sectionId).sortBy('version')
        : Promise.resolve([] as TextVariant[]),
    [sectionId],
  );

  const variant = useMemo(() => {
    if (!variants || variants.length === 0) return null;
    return variants.find((v) => v.id === activeVariantId) ?? variants[variants.length - 1];
  }, [variants, activeVariantId]);

  const section = sections?.find((s) => s.id === sectionId) ?? null;

  useEffect(() => {
    if (section && !section.title) titleRef.current?.focus();
  }, [section]);

  const addSection = async () => {
    if (!sections || busy) return;
    setBusy(true);
    try {
      const id = newId();
      const now = Date.now();
      await db.sections.add({
        id,
        projectId,
        parentId: null,
        title: '',
        order: sections.length,
        createdAt: now,
      });
      await db.variants.add({
        id: newId(),
        projectId,
        sectionId: id,
        version: 1,
        text: '',
        status: 'draft',
        model: '',
        prompt: '',
        parentVariantId: null,
        createdAt: now,
        updatedAt: now,
      });
      setActiveSectionId(id);
      setActiveVariantId(null);
    } finally {
      setBusy(false);
    }
  };

  const removeSection = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await db.transaction('rw', db.sections, db.variants, db.quotes, db.claims, async () => {
        await db.variants.where('sectionId').equals(id).delete();
        await db.sections.delete(id);
      });
      if (sectionId === id) {
        setActiveSectionId(null);
        setActiveVariantId(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const createVersion = async () => {    if (!variant || busy) return;
    setBusy(true);
    try {
      const existing = await db.variants.where('sectionId').equals(variant.sectionId).toArray();
      const nextVersion = existing.reduce((max, v) => Math.max(max, v.version), 0) + 1;
      const now = Date.now();
      const id = newId();
      await db.variants.add({
        ...variant,
        id,
        version: nextVersion,
        status: 'draft',
        parentVariantId: variant.id,
        createdAt: now,
        updatedAt: now,
      });
      setActiveVariantId(id);
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (file: File, forceAsSection = false) => {
    if (busy) return;
    setBusy(true);
    setImportError('');
    try {
      const imported = await readTextFile(file);
      if (!imported.text) {
        setImportError('Файл пустой или текст не извлёкся.');
        return;
      }
      const now = Date.now();

      if (forceAsSection || importAsSection) {
        const order = (sections ?? []).reduce((max, s) => Math.max(max, s.order), -1) + 1;
        const sectionIdNew = newId();
        await db.sections.add({
          id: sectionIdNew,
          projectId,
          parentId: null,
          title: sectionTitleFromFile(file.name),
          order,
          createdAt: now,
        });
        const variantIdNew = newId();
        await db.variants.add({
          id: variantIdNew,
          projectId,
          sectionId: sectionIdNew,
          version: 1,
          text: imported.text,
          status: 'draft',
          model: '',
          prompt: '',
          parentVariantId: null,
          importedFrom: imported.fileName,
          createdAt: now,
          updatedAt: now,
        });
        setActiveSectionId(sectionIdNew);
        setActiveVariantId(variantIdNew);
        return;
      }

      if (!sectionId) {
        setImportError('Сначала выберите раздел.');
        return;
      }
      const existing = await db.variants.where('sectionId').equals(sectionId).toArray();
      const nextVersion = existing.reduce((max, v) => Math.max(max, v.version), 0) + 1;
      const id = newId();
      await db.variants.add({
        id,
        projectId,
        sectionId,
        version: nextVersion,
        text: imported.text,
        status: 'draft',
        model: '',
        prompt: '',
        parentVariantId: variant?.id ?? null,
        importedFrom: imported.fileName,
        createdAt: now,
        updatedAt: now,
      });
      setActiveVariantId(id);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Не удалось прочитать файл.');
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  if (!sections) return <div className="p-6 text-sm text-slate-500">Загрузка…</div>;
  if (sections.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <EmptyState title="Разделов пока нет">
          Создайте раздел и введите его название или загрузите готовый текст файлом — раздел
          появится автоматически.
        </EmptyState>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="primary" onClick={addSection} disabled={busy}>
            Создать раздел
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".docx,.txt,.md,.markdown"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importFile(file, true);
            }}
          />
          <Button onClick={() => fileInput.current?.click()} disabled={busy}>
            Загрузить текст
          </Button>
        </div>
        {importError && <p className="text-xs text-rose-400">{importError}</p>}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 gap-4">
      <div className="flex w-56 shrink-0 flex-col">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs uppercase tracking-wide text-slate-500">Разделы</p>
          <Button onClick={addSection} aria-label="Добавить раздел">
            +
          </Button>
        </div>
        <div className="space-y-1 overflow-auto">
          {sections.map((s) => (
            <div
              key={s.id}
              className={`group flex items-center rounded-md transition-colors ${
                s.id === sectionId ? 'bg-ink-800' : 'hover:bg-ink-800/50'
              }`}
            >
              <button
                onClick={() => {
                  setActiveSectionId(s.id);
                  setActiveVariantId(null);
                }}
                className={`min-w-0 flex-1 truncate px-3 py-2 text-left text-sm ${
                  s.id === sectionId ? 'text-slate-100' : 'text-slate-400'
                }`}
                title={s.title || 'Без названия'}
              >
                {s.title || 'Без названия'}
              </button>
              <button
                onClick={() => removeSection(s.id)}
                aria-label="Удалить раздел"
                title="Удалить раздел"
                className="mr-1 shrink-0 rounded px-1.5 py-1 text-xs text-slate-600 hover:bg-rose-500/10 hover:text-rose-400"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {section && (
          <input
            key={section.id}
            ref={titleRef}
            value={section.title ?? ''}
            onChange={(e) => db.sections.update(section.id, { title: e.target.value })}
            placeholder="Название раздела"
            className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-xl font-semibold text-slate-100 outline-none placeholder:text-slate-600 hover:border-ink-700 focus:border-accent/50"
          />
        )}

        <div className="flex flex-wrap items-center gap-2">
          {variants && variants.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {variants.map((v) => (
                <button
                  key={v.id}
                  onClick={() => setActiveVariantId(v.id)}
                  className={`rounded px-2 py-1 text-xs transition-colors ${
                    v.id === variant?.id
                      ? 'bg-accent/20 text-accent-soft'
                      : 'bg-ink-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  v{v.version}
                </button>
              ))}
            </div>
          )}
          {variant && <Badge tone={STATUS_TONE[variant.status]}>{STATUS_LABEL[variant.status]}</Badge>}
          {variant?.importedFrom && <Badge tone="info">импорт: {variant.importedFrom}</Badge>}
          <div className="ml-auto flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-400">
              <input
                type="checkbox"
                checked={importAsSection}
                onChange={(e) => setImportAsSection(e.target.checked)}
                className="accent-sky-500"
              />
              новый раздел
            </label>
            <input
              ref={fileInput}
              type="file"
              accept=".docx,.txt,.md,.markdown"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importFile(file);
              }}
            />
            <Button onClick={() => fileInput.current?.click()} disabled={busy} title="Загрузить готовый текст">
              Загрузить текст
            </Button>
            <Button onClick={createVersion} disabled={!variant || busy}>
              Новая версия
            </Button>
            {variant && (
              <select
                value={variant.status}
                onChange={(e) =>
                  db.variants.update(variant.id, { status: e.target.value as VariantStatus })
                }
                className="rounded-md border border-ink-700 bg-ink-900 px-2 py-1.5 text-sm text-slate-200 outline-none"
              >
                {Object.entries(STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {importError && (
          <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {importError}
          </div>
        )}

        {variant ? (
          <VariantEditor key={variant.id} variant={variant} />
        ) : (
          <EmptyState title="Выберите раздел" />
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

  useEffect(() => {
    return () => {
      window.clearTimeout(timer.current);
      if (dirty.current) {
        void db.variants.update(variant.id, { text: latest.current, updatedAt: Date.now() });
      }
    };
  }, [variant.id]);

  const onChange = (value: string) => {
    setText(value);
    latest.current = value;
    dirty.current = true;
    setState('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      await db.variants.update(variant.id, { text: value, updatedAt: Date.now() });
      dirty.current = false;
      setState('saved');
    }, 600);
  };

  const chars = text.trim().length;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Текст раздела. Начните писать или сгенерируйте через ассистента…"
        className="min-h-[320px] flex-1 resize-none rounded-lg border border-ink-800 bg-ink-900/50 p-5 font-serif text-[15px] leading-7 text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/40"
      />
      <div className="flex items-center gap-4 text-xs text-slate-500">
        <span>{chars} знаков</span>
        <span>{words} слов</span>
        <span className="ml-auto">
          {state === 'saving' ? (
            <span className="text-amber-400">Сохранение…</span>
          ) : (
            <span className="text-emerald-400">Сохранено</span>
          )}
        </span>
      </div>
    </div>
  );
}
