import { useEffect, useState } from 'react';
import type { SectionPlanItem } from '../db/types';
import { useSectionPlan, useSections } from '../db/queries';
import { deleteSectionPlan, saveSectionPlan } from '../db/ops';
import { FilePicker } from './FilePicker';
import { Badge, Button } from './ui';
import { errorMessage } from '../lib/format';
import { useAsyncAction } from '../lib/hooks';
import { readTextFile } from '../lib/importFile';
import {
  DEFAULT_WORDS_PER_PAGE,
  methodsToInline,
  parseMethodsInline,
  parsePlanText,
  planSummary,
  renumberItems,
  sectionCodeOf,
  type ParsedPlan,
} from '../lib/sectionPlan';

const PLAN_ACCEPT = '.docx,.txt,.md,.markdown';

interface DraftItem {
  id: string;
  level: 0 | 1;
  code: string;
  title: string;
  pagesMin: string;
  pagesMax: string;
  /** Методы пункта одной строкой через «;». */
  methods: string;
}

function toDraft(item: SectionPlanItem): DraftItem {
  return {
    id: item.id,
    level: item.level,
    code: item.code,
    title: item.title,
    pagesMin: item.pagesMin != null ? String(item.pagesMin).replace('.', ',') : '',
    pagesMax: item.pagesMax != null ? String(item.pagesMax).replace('.', ',') : '',
    methods: methodsToInline(item.methods),
  };
}

function parseNum(raw: string): number | null {
  const value = Number(raw.trim().replace(',', '.'));
  return raw.trim() && Number.isFinite(value) && value > 0 ? value : null;
}

function newDraftItem(level: 0 | 1): DraftItem {
  return {
    id:
      globalThis.crypto?.randomUUID?.() ??
      `plan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    level,
    code: '',
    title: '',
    pagesMin: '',
    pagesMax: '',
    methods: '',
  };
}

function formatNum(value: number): string {
  return String(Math.round(value * 10) / 10).replace('.', ',');
}

/**
 * План подраздела (параграфа): загрузка файла .docx/.txt или вставка текста,
 * правка пунктов и объёмов в страницах, сохранение в IndexedDB.
 * План используется в промпте генерации и в сверке ответа модели.
 */
export function SectionPlanEditor({
  projectId,
  sectionId,
}: {
  projectId: string;
  sectionId: string | null;
}) {
  const plan = useSectionPlan(sectionId);
  const sections = useSections(projectId);
  // Номер параграфа: «2.1» (глава — одна цифра, параграф — «глава.номер»).
  const computedCode = sectionCodeOf(sections ?? [], sectionId ?? '');
  const [sectionCode, setSectionCode] = useState(computedCode);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [wordsPerPage, setWordsPerPage] = useState(String(DEFAULT_WORDS_PER_PAGE));
  const [maxPages, setMaxPages] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [pasted, setPasted] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, setError, run } = useAsyncAction();

  // Черновик синхронизируется с сохранённым планом при смене раздела/плана.
  useEffect(() => {
    if (plan) {
      let drafts = plan.items.map(toDraft);
      // Старые планы хранили методы на уровне параграфа — переносим их в первый пункт,
      // чтобы пользователь распределил методы по нужным пунктам.
      const legacy = plan.methods ?? [];
      const hasItemMethods = drafts.some((item) => item.methods.trim().length > 0);
      let legacyNote = '';
      if (legacy.length > 0 && !hasItemMethods) {
        const first = drafts.findIndex((item) => item.level === 0);
        if (first >= 0) {
          drafts = drafts.map((item, index) =>
            index === first ? { ...item, methods: methodsToInline(legacy) } : item,
          );
          legacyNote = 'Методы параграфа перенесены в пункт 1 — распределите их по нужным пунктам.';
        }
      }
      setItems(drafts);
      setWordsPerPage(String(plan.wordsPerPage));
      setMaxPages(plan.maxPages != null ? String(plan.maxPages).replace('.', ',') : '');
      setSourceName(plan.sourceFileName);
      setSectionCode(plan.sectionCode || computedCode);
      setNote(legacyNote);
    } else {
      setItems([]);
      setWordsPerPage(String(DEFAULT_WORDS_PER_PAGE));
      setMaxPages('');
      setSourceName('');
      setSectionCode(computedCode);
      setNote('');
    }
    setPasted('');
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.id, plan?.updatedAt, sectionId, computedCode]);

  const applyParsed = (parsed: ParsedPlan, fileName: string) => {
    if (parsed.items.length === 0) {
      setError(
        'В тексте плана не найдено пунктов с объёмом. Ожидается формат: «1. Название (2–3 стр.)».',
      );
      return;
    }
    setItems(parsed.items.map(toDraft));
    setMaxPages(parsed.maxPages != null ? formatNum(parsed.maxPages) : '');
    setSourceName(fileName);
    setError('');
    setNote(
      parsed.warnings.length > 0
        ? `Разобрано пунктов: ${parsed.items.length}. Замечания: ${parsed.warnings.join(' ')}`
        : `Разобрано пунктов: ${parsed.items.length}. Проверьте и сохраните план.`,
    );
  };

  const onPickFile = (file: File) => {
    void (async () => {
      try {
        const imported = await readTextFile(file);
        applyParsed(parsePlanText(imported.text, { sectionCode }), imported.fileName);
      } catch (e) {
        setError(errorMessage(e));
      }
    })();
  };

  const parsePasted = () => {
    if (!pasted.trim()) {
      setError('Вставьте текст плана в поле ниже.');
      return;
    }
    applyParsed(parsePlanText(pasted, { sectionCode }), 'вставленный текст');
  };

  const updateItem = (id: string, patch: Partial<DraftItem>) => {
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeItem = (id: string) => {
    setItems((list) => list.filter((item) => item.id !== id));
  };

  const save = () =>
    run(async () => {
      if (!sectionId) return;
      const parsed: SectionPlanItem[] = items
        .map((item) => ({
          id: item.id,
          level: item.level,
          code: item.code.trim(),
          title: item.title.trim(),
          pagesMin: parseNum(item.pagesMin),
          pagesMax: parseNum(item.pagesMax),
          methods: parseMethodsInline(item.methods),
        }))
        .filter((item) => item.title.length > 0);
      if (parsed.length === 0) {
        throw new Error('Добавьте хотя бы один пункт плана с названием.');
      }
      const wpp = Math.max(
        50,
        Number(wordsPerPage.trim().replace(',', '.')) || DEFAULT_WORDS_PER_PAGE,
      );
      await saveSectionPlan({
        projectId,
        sectionId,
        sectionCode: sectionCode.trim(),
        items: parsed,
        // Методы теперь живут у пунктов плана; поле параграфа очищаем.
        methods: [],
        wordsPerPage: wpp,
        maxPages: parseNum(maxPages),
        sourceFileName: sourceName,
      });
      setNote('План подраздела сохранён');
    });

  /** Перенумеровать пункты верхнего уровня под номер параграфа: 2.1.1, 2.1.2… */
  const renumber = () => {
    setItems((list) =>
      renumberItems(
        list.map((item) => ({
          id: item.id,
          level: item.level,
          code: item.code,
          title: item.title,
          pagesMin: parseNum(item.pagesMin),
          pagesMax: parseNum(item.pagesMax),
          methods: parseMethodsInline(item.methods),
        })),
        sectionCode.trim(),
      ).map((item) => ({
        id: item.id,
        level: item.level,
        code: item.code,
        title: item.title,
        pagesMin: item.pagesMin != null ? formatNum(item.pagesMin) : '',
        pagesMax: item.pagesMax != null ? formatNum(item.pagesMax) : '',
        methods: methodsToInline(item.methods),
      })),
    );
  };

  const remove = () =>
    run(async () => {
      if (!sectionId) return;
      await deleteSectionPlan(sectionId);
      setOpen(false);
      setNote('');
    });

  if (!sectionId) return null;

  const summary = plan ? planSummary(plan) : null;
  const draftWords = items.reduce((sum, item) => {
    if (item.level !== 0) return sum;
    const min = parseNum(item.pagesMin) ?? parseNum(item.pagesMax) ?? 0;
    const max = parseNum(item.pagesMax) ?? parseNum(item.pagesMin) ?? 0;
    return sum + (min + max) / 2;
  }, 0);
  const wppValue = Math.max(
    50,
    Number(wordsPerPage.trim().replace(',', '.')) || DEFAULT_WORDS_PER_PAGE,
  );

  return (
    <div className="rounded-md border border-ink-800 bg-ink-950/40">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <span className="text-[11px] uppercase tracking-wide text-slate-500">
          План подраздела
        </span>
        {plan ? (
          <Badge tone="ok">
            {summary?.topCount ?? 0} п. · {formatNum(summary?.minPages ?? 0)}–
            {formatNum(summary?.maxPages ?? 0)} стр.
            {(summary?.itemsWithMethods ?? 0) > 0
              ? ` · с методами: ${summary!.itemsWithMethods}`
              : ''}
          </Badge>
        ) : (
          <Badge tone="neutral">не загружен</Badge>
        )}
        <button
          onClick={() => setOpen((value) => !value)}
          className="ml-auto rounded-md bg-ink-800 px-2 py-1 text-xs text-slate-300 hover:bg-ink-700"
        >
          {open ? 'Свернуть' : plan ? 'Изменить' : 'Загрузить план'}
        </button>
      </div>

      {plan && !open && summary && (
        <div className="border-t border-ink-800 px-3 py-2">
          <p className="text-[11px] leading-5 text-slate-500">
            Параграф {plan.sectionCode || computedCode || '—'}: пунктов верхнего уровня{' '}
            {summary.topCount} (всего {summary.itemCount}), объём{' '}
            {formatNum(summary.minPages)}–{formatNum(summary.maxPages)} стр. ≈{' '}
            {summary.minWords}–{summary.maxWords} слов
            {summary.limitPages ? `, лимит ${formatNum(summary.limitPages)} стр.` : ''}. Генерация
            идёт строго по пунктам плана, после ответа показывается сверка объёмов.
          </p>
          <div className="mt-1.5">
            <span className="text-[11px] uppercase tracking-wide text-slate-500">
              Методы по пунктам
            </span>
            {plan.items.some((item) => (item.methods?.length ?? 0) > 0) ? (
              <ul className="mt-0.5 space-y-0.5">
                {plan.items
                  .filter((item) => (item.methods?.length ?? 0) > 0)
                  .map((item) => (
                    <li key={item.id} className="text-[11px] text-slate-300">
                      <span className="text-slate-500">
                        {item.code ? `${item.code}. ` : ''}
                        {item.title.length > 60 ? `${item.title.slice(0, 60)}…` : item.title}:
                      </span>{' '}
                      {item.methods!.join('; ')}
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500">
                не заданы — методы необязательны; задайте в поле под нужным пунктом («Изменить»)
              </p>
            )}
          </div>
        </div>
      )}

      {open && (
        <div className="space-y-2 border-t border-ink-800 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <FilePicker
              onPick={onPickFile}
              label="Загрузить файл плана"
              title="Файл .docx или .txt с пунктами плана и объёмами в страницах"
              accept={PLAN_ACCEPT}
              disabled={busy}
            />
            <span className="text-[11px] text-slate-500">
              План параграфа: «1. Название пункта (2–3 стр.)», подпункты — строками ниже.
              Номера приводятся к нумерации параграфа: 2.1.1, 2.1.2…
            </span>
          </div>

          <div>
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={3}
              placeholder="…или вставьте текст плана сюда"
              className="w-full resize-y rounded-md border border-ink-700 bg-ink-900 px-2 py-1.5 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/60"
            />
            <div className="mt-1 flex items-center gap-2">
              <Button onClick={parsePasted} disabled={busy || !pasted.trim()}>
                Разобрать текст
              </Button>
              {sourceName && (
                <span className="truncate text-[11px] text-slate-500">
                  источник: {sourceName}
                </span>
              )}
            </div>
          </div>

          {items.length > 0 && (
            <div className="space-y-1">
              {items.map((item) => (
                <div key={item.id} className={item.level === 1 ? 'pl-4' : ''}>
                  <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    value={item.code}
                    onChange={(e) => updateItem(item.id, { code: e.target.value })}
                    placeholder={item.level === 0 ? '1' : '—'}
                    title="Номер пункта"
                    className="w-12 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-xs text-slate-200 outline-none focus:border-accent/60"
                  />
                  <input
                    value={item.title}
                    onChange={(e) => updateItem(item.id, { title: e.target.value })}
                    placeholder="Название пункта"
                    title="Название пункта"
                    className="min-w-[160px] flex-1 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-xs text-slate-100 outline-none focus:border-accent/60"
                  />
                  <input
                    value={item.pagesMin}
                    onChange={(e) => updateItem(item.id, { pagesMin: e.target.value })}
                    placeholder="от"
                    title="Страниц: от"
                    className="w-12 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-xs text-slate-200 outline-none focus:border-accent/60"
                  />
                  <input
                    value={item.pagesMax}
                    onChange={(e) => updateItem(item.id, { pagesMax: e.target.value })}
                    placeholder="до"
                    title="Страниц: до"
                    className="w-12 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-xs text-slate-200 outline-none focus:border-accent/60"
                  />
                  <span className="text-[11px] text-slate-500">стр.</span>
                  <button
                    onClick={() =>
                      updateItem(item.id, { level: item.level === 0 ? 1 : 0 })
                    }
                    title={item.level === 0 ? 'Сделать подпунктом' : 'Сделать пунктом'}
                    className="rounded px-1 py-0.5 text-[11px] text-slate-500 hover:bg-ink-700 hover:text-slate-200"
                  >
                    {item.level === 0 ? '→' : '←'}
                  </button>
                  <button
                    onClick={() => removeItem(item.id)}
                    title="Удалить пункт"
                    className="rounded px-1 py-0.5 text-[11px] text-slate-600 hover:bg-rose-500/10 hover:text-rose-400"
                  >
                    ✕
                  </button>
                  </div>
                  {item.level === 0 && (
                    <input
                      value={item.methods}
                      onChange={(e) => updateItem(item.id, { methods: e.target.value })}
                      placeholder="Методы пункта (необязательно): сравнительно-правовой анализ; экспертный опрос"
                      title="Методы применяются в этом пункте; через «;» или «,». Пусто — методы не заданы"
                      className="mb-1 ml-14 w-full rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/60"
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setItems((list) => [...list, newDraftItem(0)])} disabled={busy}>
              + пункт
            </Button>
            <Button onClick={() => setItems((list) => [...list, newDraftItem(1)])} disabled={busy}>
              + подпункт
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
              Номер параграфа
              <input
                value={sectionCode}
                onChange={(e) => setSectionCode(e.target.value)}
                placeholder="2.1"
                title="Глава — одна цифра, параграф — глава.номер (2.1)"
                className="w-16 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-xs text-slate-200 outline-none focus:border-accent/60"
              />
            </label>
            <Button onClick={renumber} disabled={busy || !sectionCode.trim()}>
              Перенумеровать пункты
            </Button>
            <span className="text-[11px] text-slate-500">
              пункты получат номера {sectionCode.trim() || '2.1'}.1, {sectionCode.trim() || '2.1'}.2…
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
              Слов на страницу
              <input
                value={wordsPerPage}
                onChange={(e) => setWordsPerPage(e.target.value)}
                className="w-16 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-xs text-slate-200 outline-none focus:border-accent/60"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
              Лимит, стр. («не более»)
              <input
                value={maxPages}
                onChange={(e) => setMaxPages(e.target.value)}
                placeholder="—"
                className="w-14 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-xs text-slate-200 outline-none focus:border-accent/60"
              />
            </label>
            <span className="text-[11px] text-slate-500">
              ≈ {Math.round(draftWords * wppValue)} слов по пунктам
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => void save()} disabled={busy}>
              Сохранить план
            </Button>
            {plan && (
              <Button variant="danger" onClick={() => void remove()} disabled={busy}>
                Удалить план
              </Button>
            )}
            {note && <span className="text-[11px] text-emerald-400">{note}</span>}
          </div>
        </div>
      )}

      {error && (
        <p className="border-t border-ink-800 px-3 py-2 text-xs text-rose-300">{error}</p>
      )}
    </div>
  );
}
