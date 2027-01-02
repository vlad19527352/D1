import { useEffect, useMemo, useRef, useState } from 'react';
import {
  useAssistantRuns,
  useAssistantSettings,
  useInstructions,
  useSectionPlan,
  useSections,
  useWorkSettings,
} from '../db/queries';
import type { AssistantAction, AssistantRunStatus } from '../db/types';
import {
  addExtractedClaims,
  createVariantFromAssistant,
  logAssistantRun,
  runLogicCheck,
} from '../db/ops';
import { useUi } from '../store/ui';
import { Badge, Button, SELECT_CLASS } from './ui';
import { SectionPlanEditor } from './SectionPlanEditor';
import { PlanCheckView } from './PlanCheckView';
import {
  activeInstructions,
  buildPrompt,
  countWords,
  loadPromptContext,
  parseClaimsJson,
  providerDef,
} from '../lib/assistant';
import { checkPlanText, matchedPlanLines } from '../lib/sectionPlan';
import { errorMessage } from '../lib/format';
import { useAsyncAction } from '../lib/hooks';
import {
  ASSISTANT_ACTION_HINT,
  ASSISTANT_ACTION_LABEL,
  ASSISTANT_RUN_STATUS_LABEL,
  ASSISTANT_RUN_STATUS_TONE,
} from '../lib/labels';

const ACTIONS: AssistantAction[] = [
  'generate_section',
  'rewrite_paragraph',
  'pick_quotes',
  'critique',
  'extract_claims',
];

const INPUT_PLACEHOLDER: Record<AssistantAction, string> = {
  generate_section: 'Уточнение к генерации (необязательно)…',
  rewrite_paragraph: 'Вставьте абзац для переписывания…',
  pick_quotes: 'Утверждение, под которое подбираем цитаты…',
  critique: 'На что обратить внимание (необязательно)…',
  extract_claims: 'Уточнение (необязательно)…',
};

const NEEDS_INPUT: Record<AssistantAction, boolean> = {
  generate_section: false,
  rewrite_paragraph: true,
  pick_quotes: true,
  critique: false,
  extract_claims: false,
};

/**
 * Рабочая часть ассистента: действие, раздел, запрос, потоковый ответ,
 * применение результата и история обращений.
 * Используется и в правой панели, и на странице «Ассистент».
 */
export function AssistantWork({ projectId }: { projectId: string }) {
  const sections = useSections(projectId);
  const settings = useAssistantSettings();
  const runs = useAssistantRuns(projectId);
  const instructions = useInstructions(projectId);

  const activeSectionId = useUi((s) => s.activeSectionId);
  const setActiveSectionId = useUi((s) => s.setActiveSectionId);
  const setActiveVariantId = useUi((s) => s.setActiveVariantId);

  const [action, setAction] = useState<AssistantAction>('generate_section');
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [streaming, setStreaming] = useState(false);
  // busy + error для применения результата (генерация идёт через streaming).
  const { busy, error, setError, run } = useAsyncAction();
  const [note, setNote] = useState('');
  const [currentRunId, setCurrentRunId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const promptRef = useRef('');
  const outputRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sections || sections.length === 0) return;
    if (!activeSectionId || !sections.some((s) => s.id === activeSectionId)) {
      setActiveSectionId(sections[0].id);
    }
  }, [sections, activeSectionId, setActiveSectionId]);

  useEffect(() => {
    if (outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [output]);

  const sectionId = activeSectionId ?? sections?.[0]?.id ?? null;
  const provider = settings ? providerDef(settings.provider) : null;
  // Локальной Ollama ключ не нужен: пустое поле не должно блокировать отправку.
  const hasKey =
    !(provider?.requiresKey ?? true) || (settings?.apiKey ?? '').trim().length > 0;
  const needsInput = NEEDS_INPUT[action];
  const canSend =
    !streaming && hasKey && !!sectionId && !!provider && (!needsInput || input.trim().length > 0);

  const words = countWords(output);
  const minWords = settings?.minWords ?? 1000;
  const tooShort = output.trim().length > 0 && !streaming && words < minWords;

  // План подраздела: сверка ответа модели с объёмами по пунктам плана.
  const plan = useSectionPlan(sectionId);
  const work = useWorkSettings(projectId);
  const planCheck = useMemo(
    () =>
      plan && action === 'generate_section' && output.trim() && !streaming
        ? checkPlanText(output, plan, work?.tolerancePct)
        : null,
    [plan, action, output, streaming, work?.tolerancePct],
  );
  // Строки ответа, совпавшие с пунктами плана, — выделяются жирным.
  const planLines = useMemo(
    () =>
      plan && action === 'generate_section' && output.trim()
        ? new Set(matchedPlanLines(output, plan))
        : null,
    [plan, action, output],
  );

  /**
   * Отправка запроса. `continueFrom` — текст, который модель уже написала:
   * включается в промпт, а новый ответ дописывается к нему.
   */
  const send = async (continueFrom?: string, inputOverride?: string) => {
    if (!canSend || !settings || !sectionId || !provider) return;
    const base = (continueFrom ?? '').trimEnd();
    const userInput = inputOverride ?? input;
    setStreaming(true);
    setError('');
    setNote('');
    setOutput(base);
    setCurrentRunId(null);

    const controller = new AbortController();
    abortRef.current = controller;

    let added = '';
    let full = base;
    let logText = '';
    let status: AssistantRunStatus = 'done';
    let errMsg = '';
    let tokens: { prompt: number; completion: number } | null = null;

    try {
      const ctx = await loadPromptContext(projectId, sectionId);
      const built = buildPrompt(ctx, action, userInput, {
        instructions: activeInstructions(instructions ?? [], action, sectionId),
        minWords: settings.minWords ?? 1000,
        maxWords: settings.maxWords ?? 1500,
        paragraphs: settings.paragraphs ?? 6,
        previousOutput: base || undefined,
      });
      logText = built.logText;
      promptRef.current = logText;

      for await (const chunk of provider.stream(
        {
          model: settings.model,
          messages: built.messages,
          temperature: settings.temperature,
          maxTokens: settings.maxTokens,
          apiKey: settings.apiKey,
          baseUrl: settings.baseUrl || provider.defaultBaseUrl,
        },
        controller.signal,
      )) {
        if (chunk.type === 'delta') {
          added += chunk.text;
          full = base ? `${base}\n\n${added}` : added;
          setOutput(full);
        } else {
          tokens = chunk.tokens;
        }
      }
    } catch (e) {
      if (controller.signal.aborted) {
        status = 'cancelled';
        errMsg = 'Запрос отменён.';
      } else {
        status = 'error';
        errMsg = errorMessage(e);
        setError(errMsg);
      }
    }

    abortRef.current = null;
    try {
      const run = await logAssistantRun({
        projectId,
        sectionId,
        action,
        model: settings.model,
        prompt: logText,
        response: full,
        status,
        error: errMsg,
        tokens,
      });
      setCurrentRunId(run.id);
    } catch (e) {
      setError(errorMessage(e));
    }
    setStreaming(false);
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  /** Применить ответ модели как новую версию раздела и прогнать шлюз логики. */
  const applyVariant = () =>
    run(async () => {
      if (!currentRunId || !sectionId || !output.trim()) return;
      const variant = await createVariantFromAssistant({
        projectId,
        sectionId,
        text: output,
        model: settings?.model ?? 'gpt-4o-mini',
        prompt: promptRef.current,
        runId: currentRunId,
      });
      await runLogicCheck(projectId, 'change');
      setActiveVariantId(variant.id);
      setNote(`Создана версия v${variant.version}. Шлюз логики запущен (правила).`);
    });

  /** Добавить из ответа модели извлечённые утверждения в реестр раздела. */
  const applyClaims = () =>
    run(async () => {
      if (!output.trim()) return;
      const items = parseClaimsJson(output);
      const created = await addExtractedClaims(projectId, sectionId, items);
      await runLogicCheck(projectId, 'change');
      setNote(`Добавлено утверждений: ${created.length}. Шлюз логики запущен.`);
    });

  const openRun = (runId: string, response: string) => {
    setOutput(response);
    setCurrentRunId(runId);
    setNote('');
    setError('');
  };

  return (
    <div className="space-y-3">
      {!hasKey && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          Укажите API-ключ в блоке «Провайдер модели», чтобы отправлять запросы.
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] uppercase tracking-wide text-slate-500">
            Действие
          </span>
          <select
            value={action}
            onChange={(e) => setAction(e.target.value as AssistantAction)}
            className={`w-full ${SELECT_CLASS}`}
            disabled={streaming}
          >
            {ACTIONS.map((item) => (
              <option key={item} value={item}>
                {ASSISTANT_ACTION_LABEL[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] uppercase tracking-wide text-slate-500">
            Раздел
          </span>
          <select
            value={sectionId ?? ''}
            onChange={(e) => setActiveSectionId(e.target.value || null)}
            className={`w-full ${SELECT_CLASS}`}
            disabled={streaming}
          >
            {(sections ?? []).map((section) => (
              <option key={section.id} value={section.id}>
                {section.title || 'Без названия'}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="text-[11px] leading-snug text-slate-500">{ASSISTANT_ACTION_HINT[action]}</p>

      {sectionId && <SectionPlanEditor projectId={projectId} sectionId={sectionId} />}

      <textarea
        value={input}
        onChange={(e) => setInput(e.target.value)}
        rows={3}
        placeholder={INPUT_PLACEHOLDER[action]}
        disabled={streaming}
        className="w-full resize-none rounded-md border border-ink-700 bg-ink-950 px-3 py-2 text-sm outline-none placeholder:text-slate-600 focus:border-accent/60 disabled:opacity-60"
      />

      <div className="flex items-center gap-2">
        {streaming ? (
          <Button variant="danger" onClick={stop} className="w-full">
            Остановить
          </Button>
        ) : (
          <Button
            variant="primary"
            disabled={!canSend}
            onClick={() => void send()}
            className="w-full"
          >
            Отправить
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {(output || streaming) && (
        <div className="rounded-lg border border-ink-800 bg-ink-950/40">
          <div className="flex items-center justify-between border-b border-ink-800 px-3 py-1.5">
            <span className="text-[11px] uppercase tracking-wide text-slate-500">
              Ответ модели
            </span>
            <span className="flex items-center gap-2">
              {streaming && <span className="text-[11px] text-amber-400">генерация…</span>}
              {!streaming && output.trim() && (
                <span className={`text-[11px] ${tooShort ? 'text-amber-400' : 'text-slate-500'}`}>
                  {words} слов
                </span>
              )}
            </span>
          </div>
          <div
            ref={outputRef}
            className="max-h-72 overflow-auto whitespace-pre-wrap px-3 py-2 text-sm leading-6 text-slate-200"
          >
            {planLines && planLines.size > 0
              ? output.split('\n').map((line, index) => (
                  <span
                    key={index}
                    className={
                      planLines.has(index)
                        ? 'font-semibold text-emerald-200'
                        : undefined
                    }
                  >
                    {line}
                    {'\n'}
                  </span>
                ))
              : output}
          </div>
        </div>
      )}

      {tooShort && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          Ответ короче требуемого: {words} из {minWords} слов. Нажмите «Продолжить», чтобы
          попросить модель дописать текст до объёма (или поднимите лимит токенов ответа).
        </div>
      )}

      {planCheck && <PlanCheckView result={planCheck} />}

      {note && <p className="text-xs text-emerald-400">{note}</p>}

      {!streaming && output.trim() && (
        <div className="flex flex-wrap items-center gap-2">
          {(action === 'generate_section' || action === 'rewrite_paragraph') && (
            <Button
              variant="primary"
              disabled={busy || !currentRunId}
              onClick={() => void applyVariant()}
            >
              Применить как новую версию
            </Button>
          )}
          {action === 'extract_claims' && (
            <Button variant="primary" disabled={busy} onClick={() => void applyClaims()}>
              Добавить утверждения
            </Button>
          )}
          {tooShort && action === 'generate_section' && (
            <Button
              disabled={busy || !canSend}
              title="Модель допишет текст с того места, где он оборвался; уже написанное сохранится"
              onClick={() => {
                const prompt = `Продолжи текст до ${minWords}–${settings?.maxWords ?? 1500} слов, сохранив структуру и стиль. Напиши только продолжение, без повторения уже написанного.`;
                setInput(prompt);
                void send(output, prompt);
              }}
            >
              Продолжить
            </Button>
          )}
          <Button
            onClick={() => {
              setOutput('');
              setNote('');
              setError('');
              setCurrentRunId(null);
            }}
          >
            Очистить
          </Button>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-500">
          История обращений
        </p>
        {runs && runs.length > 0 ? (
          <ul className="space-y-1">
            {runs.slice(0, 5).map((run) => (
              <li key={run.id}>
                <button
                  onClick={() => openRun(run.id, run.response)}
                  className="w-full rounded-md border border-ink-800 bg-ink-950/40 px-2.5 py-1.5 text-left text-xs hover:border-ink-700"
                >
                  <span className="flex items-center gap-2">
                    <Badge tone={ASSISTANT_RUN_STATUS_TONE[run.status]}>
                      {ASSISTANT_RUN_STATUS_LABEL[run.status]}
                    </Badge>
                    <span className="truncate text-slate-300">
                      {ASSISTANT_ACTION_LABEL[run.action]}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                    {new Date(run.createdAt).toLocaleString('ru-RU')} · {run.model}
                    {run.appliedVariantId ? ' · применено' : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-600">Обращений ещё не было.</p>
        )}
      </div>
    </div>
  );
}
