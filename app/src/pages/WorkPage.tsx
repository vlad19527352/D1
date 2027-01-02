import { useEffect, useMemo, useState } from 'react';
import { useSections, useWorkSettings } from '../db/queries';
import { db, newId } from '../db/db';
import {
  applyWorkSettingsToData,
  createSectionsFromStructure,
  ensureWorkSettings,
  saveWorkSettings,
} from '../db/ops';
import type { WorkKind, WorkSettings, WorkStructureChapter } from '../db/types';
import { Badge, Button, INPUT_CLASS, SELECT_CLASS } from '../components/ui';
import { errorMessage } from '../lib/format';
import { useAsyncAction, useFlashNote } from '../lib/hooks';
import {
  FONT_OPTIONS,
  WORK_KIND_LABEL,
  WORK_PRESETS,
  applyWorkPreset,
  effectiveWordsPerPage,
  estimateWordsPerPage,
  formatSummary,
  workChapterTitle,
  workParagraphTitle,
} from '../lib/workSettings';
import { renumberItems, sectionCodeOf } from '../lib/sectionPlan';

const PAPER_OPTIONS: WorkSettings['format']['paper'][] = ['A4', 'A5'];
const SPACING_OPTIONS = [1, 1.5, 2];

function numOrNull(raw: string): number | null {
  const value = Number(raw.trim().replace(',', '.'));
  return raw.trim() && Number.isFinite(value) && value > 0 ? value : null;
}

function str(value: number | null): string {
  return value == null ? '' : String(value).replace('.', ',');
}

function makeChapter(): WorkStructureChapter {
  return { id: newId(), title: '', paragraphs: [] };
}

/**
 * Страница «Работа»: вид работы (один на проект), формат страницы и текста,
 * целевые объёмы, глубина нумерации и ручная структура (главы → параграфы).
 */
export function WorkPage({ projectId }: { projectId: string }) {
  const settings = useWorkSettings(projectId);
  const sections = useSections(projectId);
  const { busy, error, setError, run } = useAsyncAction();
  const { note, show: showNote, clear: clearNote } = useFlashNote();

  // Черновик настроек: редактируется локально, сохраняется кнопкой.
  const [kind, setKind] = useState<WorkKind>('dissertation');
  const [paper, setPaper] = useState<WorkSettings['format']['paper']>('A4');
  const [fontFamily, setFontFamily] = useState('Times New Roman');
  const [fontSize, setFontSize] = useState('14');
  const [lineSpacing, setLineSpacing] = useState('1,5');
  const [marginLeft, setMarginLeft] = useState('30');
  const [marginRight, setMarginRight] = useState('15');
  const [marginTop, setMarginTop] = useState('20');
  const [marginBottom, setMarginBottom] = useState('20');
  const [align, setAlign] = useState<'both' | 'left'>('both');
  const [firstLineIndent, setFirstLineIndent] = useState('1,25');
  const [pageNumbers, setPageNumbers] = useState(true);
  const [wordsPerPage, setWordsPerPage] = useState('');
  const [targetPages, setTargetPages] = useState('');
  const [targetWords, setTargetWords] = useState('');
  const [chapters, setChapters] = useState('');
  const [paragraphsPerChapter, setParagraphsPerChapter] = useState('');
  const [tolerancePct, setTolerancePct] = useState('10');
  const [elements, setElements] = useState({
    intro: true,
    conclusion: true,
    bibliography: true,
    appendices: false,
  });
  const [numberingDepth, setNumberingDepth] = useState<'2' | '3'>('3');
  const [structure, setStructure] = useState<WorkStructureChapter[]>([]);

  useEffect(() => {
    void ensureWorkSettings(projectId).catch((e: unknown) => setError(errorMessage(e)));
  }, [projectId, setError]);

  useEffect(() => {
    if (!settings) return;
    setKind(settings.kind);
    setPaper(settings.format.paper);
    setFontFamily(settings.format.fontFamily);
    setFontSize(String(settings.format.fontSize));
    setLineSpacing(String(settings.format.lineSpacing).replace('.', ','));
    setMarginLeft(String(settings.format.marginLeft));
    setMarginRight(String(settings.format.marginRight));
    setMarginTop(String(settings.format.marginTop));
    setMarginBottom(String(settings.format.marginBottom));
    setAlign(settings.format.align);
    setFirstLineIndent(String(settings.format.firstLineIndent).replace('.', ','));
    setPageNumbers(settings.format.pageNumbers);
    setWordsPerPage(settings.format.wordsPerPage != null ? String(settings.format.wordsPerPage) : '');
    setTargetPages(str(settings.targetPages));
    setTargetWords(str(settings.targetWords));
    setChapters(str(settings.chapters));
    setParagraphsPerChapter(str(settings.paragraphsPerChapter));
    setTolerancePct(String(settings.tolerancePct));
    setElements({ ...settings.requiredElements });
    setNumberingDepth(String(settings.numberingDepth) as '2' | '3');
    setStructure(
      settings.structure.map((chapter) => ({
        ...chapter,
        paragraphs: chapter.paragraphs.map((paragraph) => ({ ...paragraph })),
      })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.updatedAt]);

  // Вид работы фиксируется в начале: при наличии разделов менять нельзя.
  const kindLocked = (sections?.length ?? 0) > 0;

  /** Собирает черновик в объект WorkSettings. */
  const buildSettings = (): WorkSettings => {
    const base = settings;
    const format = {
      paper,
      fontFamily,
      fontSize: Math.min(36, Math.max(8, Number(fontSize) || 14)),
      lineSpacing: Math.min(3, Math.max(1, Number(lineSpacing.replace(',', '.')) || 1.5)),
      marginLeft: Number(marginLeft) || 30,
      marginRight: Number(marginRight) || 15,
      marginTop: Number(marginTop) || 20,
      marginBottom: Number(marginBottom) || 20,
      align,
      firstLineIndent: Number(firstLineIndent.replace(',', '.')) || 1.25,
      pageNumbers,
      wordsPerPage: numOrNull(wordsPerPage),
    };
    return {
      id: base?.id ?? `work-${projectId}`,
      projectId,
      kind,
      format,
      targetPages: numOrNull(targetPages),
      targetWords: numOrNull(targetWords),
      chapters: numOrNull(chapters),
      paragraphsPerChapter: numOrNull(paragraphsPerChapter),
      tolerancePct: Math.min(50, Math.max(0, Number(tolerancePct.replace(',', '.')) || 10)),
      requiredElements: { ...elements },
      numberingDepth: numberingDepth === '3' ? 3 : 2,
      structure,
      updatedAt: Date.now(),
    };
  };

  const draftFormat = useMemo(
    () => buildSettings().format,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paper, fontFamily, fontSize, lineSpacing, marginLeft, marginRight, marginTop, marginBottom, align, firstLineIndent, pageNumbers, wordsPerPage],
  );
  const autoWords = estimateWordsPerPage(draftFormat);
  const effectiveWords = effectiveWordsPerPage(draftFormat);

  const save = () =>
    run(async () => {
      await saveWorkSettings(buildSettings());
      showNote('Параметры работы сохранены');
    });

  const applyAndRecalc = () =>
    run(async () => {
      const next = buildSettings();
      await saveWorkSettings(next);
      const result = await applyWorkSettingsToData(projectId, next);
      const parts = [`Планов обновлено: ${result.plansUpdated}`];
      if (result.minWords > 0) {
        parts.push(`объём параграфа для ассистента: ${result.minWords}–${result.maxWords} слов`);
      }
      showNote(`Применено. ${parts.join(', ')}`);
    });

  const changeKind = (next: WorkKind) => {
    if (kindLocked) return;
    setKind(next);
    const preset = applyWorkPreset(buildSettings(), next);
    setPaper(preset.format.paper);
    setFontFamily(preset.format.fontFamily);
    setFontSize(String(preset.format.fontSize));
    setLineSpacing(String(preset.format.lineSpacing).replace('.', ','));
    setMarginLeft(String(preset.format.marginLeft));
    setMarginRight(String(preset.format.marginRight));
    setMarginTop(String(preset.format.marginTop));
    setMarginBottom(String(preset.format.marginBottom));
    setAlign(preset.format.align);
    setFirstLineIndent(String(preset.format.firstLineIndent).replace('.', ','));
    setPageNumbers(preset.format.pageNumbers);
    setWordsPerPage(preset.format.wordsPerPage != null ? String(preset.format.wordsPerPage) : '');
    setTargetPages(str(preset.targetPages));
    setTargetWords('');
    setChapters(str(preset.chapters));
    setParagraphsPerChapter(str(preset.paragraphsPerChapter));
    setTolerancePct(String(preset.tolerancePct));
    setElements({ ...preset.requiredElements });
    setNumberingDepth(String(preset.numberingDepth) as '2' | '3');
    clearNote();
  };

  const resetPreset = () => changeKind(kind);

  // --- Ручная структура ----------------------------------------------------

  const addChapter = () => setStructure((list) => [...list, makeChapter()]);
  const removeChapter = (id: string) =>
    setStructure((list) => list.filter((chapter) => chapter.id !== id));
  const renameChapter = (id: string, title: string) =>
    setStructure((list) => list.map((c) => (c.id === id ? { ...c, title } : c)));
  const addParagraph = (chapterId: string) =>
    setStructure((list) =>
      list.map((c) =>
        c.id === chapterId
          ? { ...c, paragraphs: [...c.paragraphs, { id: newId(), title: '' }] }
          : c,
      ),
    );
  const removeParagraph = (chapterId: string, paragraphId: string) =>
    setStructure((list) =>
      list.map((c) =>
        c.id === chapterId
          ? { ...c, paragraphs: c.paragraphs.filter((p) => p.id !== paragraphId) }
          : c,
      ),
    );
  const renameParagraph = (chapterId: string, paragraphId: string, title: string) =>
    setStructure((list) =>
      list.map((c) =>
        c.id === chapterId
          ? {
              ...c,
              paragraphs: c.paragraphs.map((p) => (p.id === paragraphId ? { ...p, title } : p)),
            }
          : c,
      ),
    );

  const createSections = () =>
    run(async () => {
      const filled = structure.filter((c) => c.title.trim());
      if (filled.length === 0) {
        throw new Error('Добавьте хотя бы одну главу с названием.');
      }
      const next = buildSettings();
      await saveWorkSettings(next);
      const result = await createSectionsFromStructure(projectId, filled);
      showNote(
        `Создано разделов: глав ${result.chapters}, параграфов ${result.paragraphs}.`,
      );
    });

  /** Перенумеровать пункты планов подразделов под текущий номер параграфа. */
  const renumberPlans = () =>
    run(async () => {
      const allSections = sections ?? [];
      const plans = await db.sectionPlans.where('projectId').equals(projectId).toArray();
      let updated = 0;
      for (const plan of plans) {
        const code = sectionCodeOf(allSections, plan.sectionId);
        if (!code) continue;
        const nextItems = renumberItems(plan.items, code);
        const changed = nextItems.some((item, index) => item.code !== plan.items[index]?.code);
        if (changed || plan.sectionCode !== code) {
          await db.sectionPlans.update(plan.id, {
            items: nextItems,
            sectionCode: code,
            updatedAt: Date.now(),
          });
          updated += 1;
        }
      }
      showNote(`Перенумеровано планов: ${updated}`);
    });

  if (!settings) {
    return <div className="p-6 text-sm text-slate-500">Загрузка…</div>;
  }

  const draftSettings = buildSettings();
  const preset = WORK_PRESETS[kind];
  const filledStructure = structure.filter((c) => c.title.trim());
  const structureParagraphs = filledStructure.reduce(
    (sum, chapter) => sum + chapter.paragraphs.filter((p) => p.title.trim()).length,
    0,
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto pr-1">
      {/* Блок 1. Вид работы */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Вид работы</h2>
          <Badge tone={kindLocked ? 'neutral' : 'info'}>
            {kindLocked ? 'зафиксирован' : 'можно менять'}
          </Badge>
          <span className="ml-auto text-xs text-slate-500">
            Один вид на проект; меняется только до создания разделов
          </span>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Вид научной работы
            </span>
            <select
              value={kind}
              onChange={(e) => changeKind(e.target.value as WorkKind)}
              disabled={kindLocked}
              className={`w-full ${SELECT_CLASS} disabled:opacity-60`}
            >
              {Object.entries(WORK_KIND_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-slate-500">
              {kindLocked
                ? 'В проекте уже есть разделы — вид работы зафиксирован на выбранном в начале.'
                : preset.description}
            </span>
          </label>

          <div className="flex flex-col justify-end gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={resetPreset} disabled={busy || kindLocked}>
                Сбросить к пресету
              </Button>
              <span className="text-xs text-slate-500">
                подставит формат, объём и нумерацию для вида работы
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Блок 2. Формат страницы и текста */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Формат страницы и текста</h2>
          <Badge tone="neutral">{formatSummary(draftFormat)}</Badge>
          <span className="ml-auto text-xs text-slate-500">
            Используется при экспорте .docx
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Формат листа
            </span>
            <select
              value={paper}
              onChange={(e) => setPaper(e.target.value as WorkSettings['format']['paper'])}
              className={`w-full ${SELECT_CLASS}`}
            >
              {PAPER_OPTIONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Шрифт
            </span>
            <select
              value={fontFamily}
              onChange={(e) => setFontFamily(e.target.value)}
              className={`w-full ${SELECT_CLASS}`}
            >
              {FONT_OPTIONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Размер, pt
            </span>
            <input
              type="number"
              min={8}
              max={36}
              value={fontSize}
              onChange={(e) => setFontSize(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Межстрочный интервал
            </span>
            <select
              value={lineSpacing}
              onChange={(e) => setLineSpacing(e.target.value)}
              className={`w-full ${SELECT_CLASS}`}
            >
              {SPACING_OPTIONS.map((item) => (
                <option key={item} value={String(item).replace('.', ',')}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Поле левое, мм
            </span>
            <input value={marginLeft} onChange={(e) => setMarginLeft(e.target.value)} className={INPUT_CLASS} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Поле правое, мм
            </span>
            <input value={marginRight} onChange={(e) => setMarginRight(e.target.value)} className={INPUT_CLASS} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Поле верхнее, мм
            </span>
            <input value={marginTop} onChange={(e) => setMarginTop(e.target.value)} className={INPUT_CLASS} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Поле нижнее, мм
            </span>
            <input value={marginBottom} onChange={(e) => setMarginBottom(e.target.value)} className={INPUT_CLASS} />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Выравнивание
            </span>
            <select
              value={align}
              onChange={(e) => setAlign(e.target.value as 'both' | 'left')}
              className={`w-full ${SELECT_CLASS}`}
            >
              <option value="both">по ширине</option>
              <option value="left">по левому краю</option>
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Абзацный отступ, см
            </span>
            <input
              value={firstLineIndent}
              onChange={(e) => setFirstLineIndent(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Слов на страницу
            </span>
            <input
              value={wordsPerPage}
              onChange={(e) => setWordsPerPage(e.target.value)}
              placeholder={`авто: ≈ ${autoWords}`}
              className={INPUT_CLASS}
            />
            <span className="mt-1 block text-xs text-slate-500">
              авто-расчёт: ≈ {autoWords} слов; сейчас {effectiveWords}
            </span>
          </label>

          <label className="mt-6 flex items-center gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={pageNumbers}
              onChange={(e) => setPageNumbers(e.target.checked)}
              className="accent-sky-500"
            />
            Нумерация страниц в экспорте
          </label>
        </div>
      </section>

      {/* Блок 3. Объём и структура */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Объём и структура работы</h2>
          <span className="ml-auto text-xs text-slate-500">
            Целевые ориентиры; фактический объём сверяется по планам подразделов
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Объём, стр.
            </span>
            <input value={targetPages} onChange={(e) => setTargetPages(e.target.value)} className={INPUT_CLASS} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Объём, слов
            </span>
            <input value={targetWords} onChange={(e) => setTargetWords(e.target.value)} className={INPUT_CLASS} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Глав (примерно)
            </span>
            <input value={chapters} onChange={(e) => setChapters(e.target.value)} className={INPUT_CLASS} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Параграфов в главе
            </span>
            <input
              value={paragraphsPerChapter}
              onChange={(e) => setParagraphsPerChapter(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Допуск ±, %
            </span>
            <input
              value={tolerancePct}
              onChange={(e) => setTolerancePct(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4">
          <span className="text-xs uppercase tracking-wide text-slate-500">Обязательные элементы:</span>
          {(
            [
              ['intro', 'Введение'],
              ['conclusion', 'Заключение'],
              ['bibliography', 'Список источников'],
              ['appendices', 'Приложения'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={elements[key]}
                onChange={(e) => setElements({ ...elements, [key]: e.target.checked })}
                className="accent-sky-500"
              />
              {label}
            </label>
          ))}
        </div>
      </section>

      {/* Блок 4. Нумерация */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Нумерация</h2>
          <span className="ml-auto text-xs text-slate-500">
            Глава — «Глава 1. Название», параграф — «1.1. Название»
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Глубина нумерации
            </span>
            <select
              value={numberingDepth}
              onChange={(e) => setNumberingDepth(e.target.value as '2' | '3')}
              className={SELECT_CLASS}
            >
              <option value="2">2 уровня: 1.1</option>
              <option value="3">3 уровня: 1.1.1</option>
            </select>
          </label>
          <Button onClick={() => void renumberPlans()} disabled={busy}>
            Перенумеровать пункты планов
          </Button>
          <span className="text-xs text-slate-500">
            {numberingDepth === '3'
              ? 'пункты планов получат номера 2.1.1, 2.1.2…'
              : 'пункты планов получат номера 2.1, 2.2…'}
          </span>
        </div>
      </section>

      {/* Блок 5. Ручная структура работы */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Структура работы</h2>
          <Badge tone="neutral">
            {filledStructure.length} гл. · {structureParagraphs} параграфов
          </Badge>
          <span className="ml-auto text-xs text-slate-500">
            Ручной ввод: главы и параграфы → разделы проекта
          </span>
        </div>

        <div className="space-y-2">
          {structure.map((chapter, ci) => (
            <div key={chapter.id} className="rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-[11px] text-slate-500">Глава {ci + 1}</span>
                <input
                  value={chapter.title}
                  onChange={(e) => renameChapter(chapter.id, e.target.value)}
                  placeholder="Название главы"
                  className="min-w-[200px] flex-1 rounded border border-ink-700 bg-ink-900 px-2 py-1 text-sm text-slate-100 outline-none focus:border-accent/60"
                />
                <Button onClick={() => addParagraph(chapter.id)} disabled={busy}>
                  + параграф
                </Button>
                <Button variant="danger" onClick={() => removeChapter(chapter.id)} disabled={busy}>
                  Удалить главу
                </Button>
              </div>

              {chapter.paragraphs.length > 0 && (
                <div className="mt-2 space-y-1 pl-16">
                  {chapter.paragraphs.map((paragraph, pi) => (
                    <div key={paragraph.id} className="flex flex-wrap items-center gap-2">
                      <span className="w-10 text-[11px] text-slate-500">
                        {ci + 1}.{pi + 1}
                      </span>
                      <input
                        value={paragraph.title}
                        onChange={(e) => renameParagraph(chapter.id, paragraph.id, e.target.value)}
                        placeholder="Название параграфа"
                        className="min-w-[200px] flex-1 rounded border border-ink-700 bg-ink-900 px-2 py-1 text-sm text-slate-100 outline-none focus:border-accent/60"
                      />
                      <button
                        onClick={() => removeParagraph(chapter.id, paragraph.id)}
                        title="Удалить параграф"
                        className="rounded px-1.5 py-0.5 text-xs text-slate-600 hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {chapter.title.trim() && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Раздел: «{workChapterTitle(ci, chapter.title)}»
                  {chapter.paragraphs.some((p) => p.title.trim()) &&
                    ` · «${workParagraphTitle(
                      ci,
                      Math.max(0, chapter.paragraphs.findIndex((p) => p.title.trim())),
                      chapter.paragraphs.find((p) => p.title.trim())!.title,
                    )}»`}
                </p>
              )}
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button onClick={addChapter} disabled={busy}>
            + глава
          </Button>
          <Button variant="primary" onClick={() => void createSections()} disabled={busy}>
            Создать разделы
          </Button>
          <span className="text-xs text-slate-500">
            создаст «Глава N. Название» и «N.M. Название»; планы подразделов загружаются отдельно
          </span>
        </div>
      </section>

      {/* Блок 6. Применение */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Применение</h2>
          <span className="ml-auto text-xs text-slate-500">
            Экспорт .docx — только по команде (вкладка «Тексты»)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => void save()} disabled={busy}>
            Сохранить параметры
          </Button>
          <Button onClick={() => void applyAndRecalc()} disabled={busy}>
            Применить и пересчитать
          </Button>
          <span className="text-xs text-slate-500">
            обновит «слов на страницу» в планах подразделов и объём параграфа для ассистента
          </span>
        </div>

        <p className="mt-3 text-xs leading-5 text-slate-500">
          Сейчас: {WORK_KIND_LABEL[draftSettings.kind]} · {formatSummary(draftSettings.format)} ·
          слов на страницу {effectiveWords} · допуск ±{draftSettings.tolerancePct} % · глубина
          нумерации {draftSettings.numberingDepth}
          {draftSettings.targetPages ? ` · цель ${draftSettings.targetPages} стр.` : ''}
          {draftSettings.chapters ? ` · глав ≈ ${draftSettings.chapters}` : ''}.
        </p>

        {note && <p className="mt-2 text-xs text-emerald-400">{note}</p>}
      </section>

      {error && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}
    </div>
  );
}
