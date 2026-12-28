import { useEffect, useState } from 'react';
import { useAssistantSettings, useInstructions, useProject, useSections } from '../db/queries';
import type { AssistantAction, AssistantInstruction, AssistantProvider, AssistantSettings, InstructionScope } from '../db/types';
import {
  deleteInstruction,
  ensureInstructions,
  resetInstructions,
  saveAssistantSettings,
  saveInstruction,
  saveProjectProfile,
  toggleInstruction,
} from '../db/ops';
import { Badge, Button, SELECT_CLASS } from '../components/ui';
import { AssistantWork } from '../components/AssistantWork';
import { PROVIDER_LIST, providerDef } from '../lib/assistant';
import { ASSISTANT_ACTION_LABEL } from '../lib/labels';
import { errorMessage } from '../lib/format';

const ACTIONS: AssistantAction[] = [
  'generate_section',
  'rewrite_paragraph',
  'pick_quotes',
  'critique',
  'extract_claims',
];

const SCOPE_LABEL: Record<InstructionScope, string> = {
  global: 'Всегда',
  action: 'Действие',
  section: 'Раздел',
};

/**
 * Страница «Ассистент»: работа с моделью, настройка провайдера, редактируемые
 * инструкции, объём ответа, стилевой профиль и глоссарий.
 */
export function AssistantPage({ projectId }: { projectId: string }) {
  const settings = useAssistantSettings();
  const project = useProject(projectId);
  const instructions = useInstructions(projectId);
  const sections = useSections(projectId);

  const [provider, setProvider] = useState<AssistantProvider>('openai');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [temperature, setTemperature] = useState('0.3');
  const [maxTokens, setMaxTokens] = useState('6000');
  const [criticEnabled, setCriticEnabled] = useState(false);
  const [keys, setKeys] = useState<Partial<Record<AssistantProvider, string>>>({});

  const [researchQuestion, setResearchQuestion] = useState('');
  const [styleGuide, setStyleGuide] = useState('');
  const [glossary, setGlossary] = useState('');
  const [targetVolume, setTargetVolume] = useState('');

  const [minWords, setMinWords] = useState('1000');
  const [maxWords, setMaxWords] = useState('1500');
  const [paragraphs, setParagraphs] = useState('6');

  const [editing, setEditing] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftScope, setDraftScope] = useState<InstructionScope>('global');
  const [draftAction, setDraftAction] = useState<AssistantAction>('generate_section');
  const [draftSection, setDraftSection] = useState<string>('');
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newScope, setNewScope] = useState<InstructionScope>('global');

  const [savedNote, setSavedNote] = useState('');
  const [profileNote, setProfileNote] = useState('');
  const [instructionNote, setInstructionNote] = useState('');
  const [error, setError] = useState('');
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle');
  const [testMessage, setTestMessage] = useState('');

  useEffect(() => {
    void ensureInstructions(projectId).catch((e: unknown) => setError(errorMessage(e)));
  }, [projectId]);

  // Загружаем сохранённые настройки один раз и при смене источника.
  useEffect(() => {
    if (!settings) return;
    setProvider(settings.provider);
    setModel(settings.model);
    setApiKey(settings.apiKey);
    setBaseUrl(settings.baseUrl);
    setTemperature(String(settings.temperature));
    setMaxTokens(String(settings.maxTokens));
    setCriticEnabled(settings.criticEnabled ?? false);
    setKeys(settings.keys ?? {});
    setMinWords(String(settings.minWords ?? 1000));
    setMaxWords(String(settings.maxWords ?? 1500));
    setParagraphs(String(settings.paragraphs ?? 6));
  }, [settings?.updatedAt]);

  useEffect(() => {
    if (!project) return;
    setResearchQuestion(project.researchQuestion ?? '');
    setStyleGuide(project.styleGuide ?? '');
    setGlossary(project.glossary ?? '');
    setTargetVolume(project.targetVolume ?? '');
  }, [project?.updatedAt]);

  const def = providerDef(provider);

  /** Переключение провайдера: сохраняем ключ текущего и подставляем данные нового. */
  const changeProvider = (next: AssistantProvider) => {
    if (next === provider) return;
    const nextKeys = { ...keys, [provider]: apiKey };
    setKeys(nextKeys);
    setProvider(next);
    setModel(providerDef(next).defaultModel);
    setBaseUrl(providerDef(next).defaultBaseUrl);
    setApiKey(nextKeys[next] ?? '');
    setTestState('idle');
    setTestMessage('');
    setSavedNote('');
  };

  const saveProvider = async () => {
    try {
      const nextKeys = { ...keys, [provider]: apiKey };
      const patch: Partial<AssistantSettings> = {
        provider,
        model: model.trim() || def.defaultModel,
        apiKey: apiKey.trim(),
        baseUrl: baseUrl.trim() || def.defaultBaseUrl,
        temperature: Math.min(1, Math.max(0, Number(temperature) || 0.3)),
        maxTokens: Math.min(16000, Math.max(500, Number(maxTokens) || 6000)),
        criticEnabled,
        keys: nextKeys,
      };
      await saveAssistantSettings(patch);
      setKeys(nextKeys);
      setSavedNote('Настройки провайдера сохранены');
      setError('');
      window.setTimeout(() => setSavedNote(''), 2500);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const saveVolume = async () => {
    try {
      const min = Math.max(50, Number(minWords) || 1000);
      const max = Math.max(min, Number(maxWords) || 1500);
      const count = Math.max(2, Math.min(20, Number(paragraphs) || 6));
      await saveAssistantSettings({ minWords: min, maxWords: max, paragraphs: count });
      setMinWords(String(min));
      setMaxWords(String(max));
      setParagraphs(String(count));
      setSavedNote('Требования к объёму сохранены');
      setError('');
      window.setTimeout(() => setSavedNote(''), 2500);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const toggleCritic = async (value: boolean) => {
    setCriticEnabled(value);
    try {
      await saveAssistantSettings({ criticEnabled: value });
      setSavedNote(
        value
          ? 'LLM-критик включён: шлюз будет вызывать модель'
          : 'LLM-критик выключен: шлюз работает только на правилах',
      );
      window.setTimeout(() => setSavedNote(''), 2500);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const testConnection = async () => {
    if (testState === 'testing') return;
    setTestState('testing');
    setTestMessage('Проверяем подключение…');
    try {
      const result = await def.test({
        model: model.trim() || def.defaultModel,
        apiKey: apiKey.trim(),
        baseUrl: baseUrl.trim() || def.defaultBaseUrl,
      });
      setTestState('ok');
      setTestMessage(`Подключение работает: ${result.model}, ${result.ms} мс`);
    } catch (e) {
      setTestState('error');
      setTestMessage(errorMessage(e));
    }
  };

  const saveProfile = async () => {
    try {
      await saveProjectProfile(projectId, {
        researchQuestion,
        styleGuide,
        glossary,
        targetVolume,
      });
      setProfileNote('Профиль проекта сохранён');
      setError('');
      window.setTimeout(() => setProfileNote(''), 2500);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const startEdit = (item: AssistantInstruction) => {
    setEditing(item.id);
    setDraftTitle(item.title);
    setDraftBody(item.body);
    setDraftScope(item.scope);
    setDraftAction(item.action ?? 'generate_section');
    setDraftSection(item.sectionId ?? '');
    setInstructionNote('');
  };

  const commitEdit = async (item: AssistantInstruction) => {
    try {
      await saveInstruction(projectId, {
        id: item.id,
        title: draftTitle.trim() || item.title,
        body: draftBody,
        scope: draftScope,
        action: draftScope === 'action' ? draftAction : null,
        sectionId: draftScope === 'section' ? draftSection || null : null,
      });
      setEditing(null);
      setInstructionNote('Инструкция сохранена');
      window.setTimeout(() => setInstructionNote(''), 2500);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const addInstruction = async () => {
    if (!newBody.trim()) return;
    try {
      await saveInstruction(projectId, {
        scope: newScope,
        action: newScope === 'action' ? draftAction : null,
        sectionId: newScope === 'section' ? draftSection || null : null,
        title: newTitle.trim() || 'Новая инструкция',
        body: newBody,
        order: (instructions?.length ?? 0) + 1,
      });
      setNewTitle('');
      setNewBody('');
      setNewScope('global');
      setInstructionNote('Инструкция добавлена');
      window.setTimeout(() => setInstructionNote(''), 2500);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const removeInstruction = async (id: string) => {
    try {
      await deleteInstruction(id);
      setEditing(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const resetToTemplates = async () => {
    try {
      await resetInstructions(projectId);
      setEditing(null);
      setInstructionNote('Инструкции сброшены к шаблонам');
      window.setTimeout(() => setInstructionNote(''), 2500);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (!settings || !project) {
    return <div className="p-6 text-sm text-slate-500">Загрузка…</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto pr-1">
      {/* Блок 0. Работа с ассистентом */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Работа с ассистентом</h2>
          <Badge tone="info">{settings.model || def.defaultModel}</Badge>
          <Badge tone="neutral">{def.label}</Badge>
          <span className="ml-auto text-xs text-slate-500">
            Инструкции, объём и профиль — ниже на этой странице
          </span>
        </div>
        <AssistantWork projectId={projectId} />
      </section>

      {/* Блок 1. Провайдер */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Провайдер модели</h2>
          <Badge tone="info">{def.label}</Badge>
          <Badge tone="neutral">{settings.model || def.defaultModel}</Badge>
          <span className="ml-auto text-xs text-slate-500">
            Ключ хранится только в этом браузере (IndexedDB)
          </span>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Провайдер
            </span>
            <select
              value={provider}
              onChange={(e) => changeProvider(e.target.value as AssistantProvider)}
              className={`w-full ${SELECT_CLASS}`}
            >
              {PROVIDER_LIST.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-slate-500">{def.description}</span>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Модель
            </span>
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              list="assistant-model-list"
              placeholder={def.defaultModel}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
            <datalist id="assistant-model-list">
              {def.models.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
            <span className="mt-1 block text-xs text-slate-500">
              Можно ввести своё название модели
            </span>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              API-ключ
            </span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={def.keyPlaceholder}
              autoComplete="off"
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
            <span className="mt-1 block text-xs text-slate-500">
              Для локальной модели (Ollama, LM Studio) ключ можно оставить пустым
            </span>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Базовый адрес API
            </span>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={def.defaultBaseUrl}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
            <span className="mt-1 block text-xs text-slate-500">
              {def.requiresBaseUrl
                ? 'Обязателен для своего прокси или локальной модели'
                : 'Меняйте только при работе через прокси'}
            </span>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Temperature
            </span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.1}
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Лимит токенов ответа
            </span>
            <input
              type="number"
              min={500}
              max={16000}
              step={500}
              value={maxTokens}
              onChange={(e) => setMaxTokens(e.target.value)}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
            <span className="mt-1 block text-xs text-slate-500">
              1000–1500 слов ≈ 3000–4500 токенов: ставьте 6000–8000, иначе ответ обрежется
            </span>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => void saveProvider()}>
            Сохранить провайдера
          </Button>
          <Button onClick={() => void testConnection()} disabled={testState === 'testing'}>
            Проверить подключение
          </Button>
          {savedNote && <span className="text-xs text-emerald-400">{savedNote}</span>}
        </div>

        {testState !== 'idle' && (
          <p
            className={`mt-2 text-xs ${
              testState === 'ok'
                ? 'text-emerald-400'
                : testState === 'error'
                  ? 'text-rose-400'
                  : 'text-slate-500'
            }`}
          >
            {testMessage}
          </p>
        )}

        <div className="mt-3 rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2 text-xs leading-5 text-slate-500">
          <span className="text-slate-400">Как быстро подключить нового провайдера:</span>{' '}
          выберите его в списке — модель и адрес API подставятся автоматически. Если нужного
          провайдера нет в списке, но у него OpenAI-совместимый API, выберите «Свой прокси» и
          укажите адрес. Ключи разных провайдеров запоминаются отдельно.
        </div>
      </section>

      {/* Блок 2. Инструкции ассистента */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Инструкции ассистента</h2>
          <Badge tone="neutral">{instructions?.length ?? 0}</Badge>
          <span className="ml-auto text-xs text-slate-500">
            Идут в system-часть запроса (instructions) в порядке: Всегда → Действие → Раздел
          </span>
        </div>

        <div className="space-y-2">
          {(instructions ?? []).map((item) => {
            const isEditing = editing === item.id;
            return (
              <div
                key={item.id}
                className="rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(e) => void toggleInstruction(item.id, e.target.checked)}
                      className="accent-sky-500"
                    />
                    <span className="text-sm font-medium text-slate-200">
                      {item.title || 'Без названия'}
                    </span>
                  </label>
                  <Badge tone="neutral">{SCOPE_LABEL[item.scope]}</Badge>
                  {item.scope === 'action' && item.action && (
                    <span className="text-xs text-slate-500">
                      {ASSISTANT_ACTION_LABEL[item.action]}
                    </span>
                  )}
                  {item.scope === 'section' && (
                    <span className="text-xs text-slate-500">
                      {sections?.find((s) => s.id === item.sectionId)?.title ?? 'раздел не выбран'}
                    </span>
                  )}
                  <span className="ml-auto flex items-center gap-2">
                    <Button
                      onClick={() => (isEditing ? setEditing(null) : startEdit(item))}
                    >
                      {isEditing ? 'Закрыть' : 'Изменить'}
                    </Button>
                    <Button variant="danger" onClick={() => void removeInstruction(item.id)}>
                      Удалить
                    </Button>
                  </span>
                </div>

                {isEditing ? (
                  <div className="mt-2 space-y-2">
                    <input
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      placeholder="Название инструкции"
                      className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
                    />
                    <div className="grid gap-2 sm:grid-cols-3">
                      <select
                        value={draftScope}
                        onChange={(e) => setDraftScope(e.target.value as InstructionScope)}
                        className={`w-full ${SELECT_CLASS}`}
                      >
                        <option value="global">Всегда</option>
                        <option value="action">Действие</option>
                        <option value="section">Раздел</option>
                      </select>
                      {draftScope === 'action' && (
                        <select
                          value={draftAction}
                          onChange={(e) => setDraftAction(e.target.value as AssistantAction)}
                          className={`w-full ${SELECT_CLASS}`}
                        >
                          {ACTIONS.map((a) => (
                            <option key={a} value={a}>
                              {ASSISTANT_ACTION_LABEL[a]}
                            </option>
                          ))}
                        </select>
                      )}
                      {draftScope === 'section' && (
                        <select
                          value={draftSection}
                          onChange={(e) => setDraftSection(e.target.value)}
                          className={`w-full ${SELECT_CLASS}`}
                        >
                          <option value="">— выберите раздел —</option>
                          {(sections ?? []).map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title || 'Без названия'}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <textarea
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                      rows={6}
                      className="w-full resize-y rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
                    />
                    <div className="flex items-center gap-2">
                      <Button variant="primary" onClick={() => void commitEdit(item)}>
                        Сохранить инструкцию
                      </Button>
                      <Button onClick={() => setEditing(null)}>Отмена</Button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs leading-5 text-slate-500">
                    {item.body}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-3 rounded-md border border-ink-800 bg-ink-950/40 p-3">
          <p className="mb-2 text-xs uppercase tracking-wide text-slate-500">
            Добавить инструкцию
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Название"
              className="rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
            <select
              value={newScope}
              onChange={(e) => setNewScope(e.target.value as InstructionScope)}
              className={`w-full ${SELECT_CLASS}`}
            >
              <option value="global">Всегда</option>
              <option value="action">Действие</option>
              <option value="section">Раздел</option>
            </select>
            {newScope === 'action' ? (
              <select
                value={draftAction}
                onChange={(e) => setDraftAction(e.target.value as AssistantAction)}
                className={`w-full ${SELECT_CLASS}`}
              >
                {ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {ASSISTANT_ACTION_LABEL[a]}
                  </option>
                ))}
              </select>
            ) : newScope === 'section' ? (
              <select
                value={draftSection}
                onChange={(e) => setDraftSection(e.target.value)}
                className={`w-full ${SELECT_CLASS}`}
              >
                <option value="">— выберите раздел —</option>
                {(sections ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title || 'Без названия'}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-slate-600 sm:col-span-1" />
            )}
          </div>
          <textarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={4}
            placeholder="Текст инструкции: что агент обязан делать и чего не должен…"
            className="mt-2 w-full resize-y rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/60"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => void addInstruction()}>
              Добавить
            </Button>
            <Button onClick={() => void resetToTemplates()}>
              Сбросить к шаблонам
            </Button>
            {instructionNote && (
              <span className="text-xs text-emerald-400">{instructionNote}</span>
            )}
          </div>
        </div>
      </section>

      {/* Блок 3. Объём ответа */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">Объём генерируемого текста</h2>
          <span className="ml-auto text-xs text-slate-500">
            Подставляется в запрос «Сгенерировать раздел»
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Минимум слов
            </span>
            <input
              type="number"
              min={50}
              step={50}
              value={minWords}
              onChange={(e) => setMinWords(e.target.value)}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Максимум слов
            </span>
            <input
              type="number"
              min={100}
              step={50}
              value={maxWords}
              onChange={(e) => setMaxWords(e.target.value)}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Абзацев
            </span>
            <input
              type="number"
              min={2}
              max={20}
              step={1}
              value={paragraphs}
              onChange={(e) => setParagraphs(e.target.value)}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
          </label>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button variant="primary" onClick={() => void saveVolume()}>
            Сохранить объём
          </Button>
          <span className="text-xs text-slate-500">
            После генерации панель покажет число слов и предупредит, если их меньше минимума
          </span>
        </div>
      </section>

      {/* Блок 4. LLM-критик в шлюзе */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-200">LLM-критик в шлюзе</h2>
          <Badge tone={criticEnabled ? 'warn' : 'ok'}>
            {criticEnabled ? 'включён' : 'выключен'}
          </Badge>
        </div>

        <label className="mt-3 flex items-start gap-2 text-sm text-slate-300">
          <input
            type="checkbox"
            checked={criticEnabled}
            onChange={(e) => void toggleCritic(e.target.checked)}
            className="mt-0.5 accent-sky-500"
          />
          <span>Вызывать модель для критики текста при прогоне шлюза</span>
        </label>

        <p className="mt-2 text-xs leading-5 text-slate-500">
          По умолчанию выключен: шлюз логической целостности работает <b>без LLM</b> — только
          на правилах (контракты разделов, утверждения, термины, ссылки, обещания). Это
          полностью рабочий режим: генерация и проверка не требуют вызова критика. Если
          включить — после правил шлюз дополнительно попросит модель найти противоречия и
          разрывы; это расходует токены и требует настроенного провайдера.
        </p>
      </section>

      {/* Блок 5. Стилевой профиль и глоссарий */}
      <section className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-200">
            Стилевой профиль, глоссарий и исследовательский вопрос
          </h2>
          <span className="ml-auto text-xs text-slate-500">
            Передаётся в каждый промпт ассистента
          </span>
        </div>

        <div className="grid gap-3">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Исследовательский вопрос
            </span>
            <textarea
              value={researchQuestion}
              onChange={(e) => setResearchQuestion(e.target.value)}
              rows={2}
              className="w-full resize-none rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Стилевой профиль
            </span>
            <textarea
              value={styleGuide}
              onChange={(e) => setStyleGuide(e.target.value)}
              rows={4}
              placeholder="Научный стиль, безличные конструкции, ссылки в квадратных скобках [n], терминология по глоссарию…"
              className="w-full resize-none rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/60"
            />
            <span className="mt-1 block text-xs text-slate-500">
              Эталонные абзацы берутся из утверждённых разделов автоматически
            </span>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Глоссарий (термин — определение, по строке на термин)
            </span>
            <textarea
              value={glossary}
              onChange={(e) => setGlossary(e.target.value)}
              rows={5}
              placeholder={'туристская политика — …\nинструмент — …'}
              className="w-full resize-none rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/60"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
              Целевой объём
            </span>
            <input
              value={targetVolume}
              onChange={(e) => setTargetVolume(e.target.value)}
              placeholder="40 000 знаков"
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent/60"
            />
          </label>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <Button variant="primary" onClick={() => void saveProfile()}>
            Сохранить профиль
          </Button>
          {profileNote && <span className="text-xs text-emerald-400">{profileNote}</span>}
        </div>
      </section>

      {error && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}
    </div>
  );
}
