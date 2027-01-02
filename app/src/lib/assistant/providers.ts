import type { AssistantProvider } from '../../db/types';
import type { LlmRequest, LlmStream } from './types';
import { streamOpenAI, testOpenAI } from './openai';
import { streamAnthropic, testAnthropic } from './anthropic';

export type ProviderTestRequest = Omit<LlmRequest, 'messages' | 'temperature' | 'maxTokens'>;

/** Описание провайдера: всё, что нужно UI и слою вызовов. */
export interface ProviderDef {
  id: AssistantProvider;
  label: string;
  description: string;
  defaultBaseUrl: string;
  defaultModel: string;
  /** Подсказки моделей в выпадающем списке (можно ввести и свою). */
  models: string[];
  keyPlaceholder: string;
  /** Нужно ли обязательно указывать свой адрес API (для прокси). */
  requiresBaseUrl: boolean;
  /** Нужен ли API-ключ: у локальной Ollama его нет, поле можно оставить пустым. */
  requiresKey: boolean;
  /** Учитывает ли API параметр temperature (прокси Perplexity Agent API — нет). */
  usesTemperature: boolean;
  /** Подсказка под полем «Модель», если она отличается от общей. */
  modelHint?: string;
  /** Подсказка под полем «Базовый адрес API», если она отличается от общей. */
  baseUrlHint?: string;
  stream: LlmStream;
  test: (request: ProviderTestRequest) => Promise<{ model: string; ms: number }>;
}

/**
 * Реестр провайдеров.
 *
 * Чтобы подключить нового провайдера:
 * 1) если он OpenAI-совместимый — достаточно добавить запись с baseUrl и streamOpenAI;
 * 2) если у него свой протокол — написать адаптер (как anthropic.ts) и указать здесь.
 * Больше ничего в UI и панели ассистента менять не нужно: провайдер выбирается по id.
 */
export const PROVIDERS: Record<AssistantProvider, ProviderDef> = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    description: 'Официальный API OpenAI. Модель по умолчанию — gpt-4o-mini.',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    keyPlaceholder: 'sk-…',
    requiresBaseUrl: false,
    requiresKey: true,
    usesTemperature: true,
    stream: streamOpenAI,
    test: testOpenAI,
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    description: 'Шлюз к разным моделям (OpenAI, Anthropic, Google) по одному ключу.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    models: [
      'openai/gpt-4o-mini',
      'openai/gpt-4o',
      'anthropic/claude-3.5-sonnet',
      'google/gemini-2.0-flash-001',
    ],
    keyPlaceholder: 'sk-or-…',
    requiresBaseUrl: false,
    requiresKey: true,
    usesTemperature: true,
    stream: streamOpenAI,
    test: testOpenAI,
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'Messages API Anthropic. Вызов напрямую из браузера (для localhost).',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    models: ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest', 'claude-sonnet-4-20250514'],
    keyPlaceholder: 'sk-ant-…',
    requiresBaseUrl: false,
    requiresKey: true,
    usesTemperature: true,
    stream: streamAnthropic,
    test: testAnthropic,
  },
  perplexity: {
    id: 'perplexity',
    label: 'Perplexity (прокси)',
    description:
      'Perplexity Agent API через PHP-прокси на текст.ушаковсветло.рф: OpenAI-совместимый адрес, ключ — client_token из config.php прокси.',
    defaultBaseUrl: 'https://текст.ушаковсветло.рф/index.php/v1',
    defaultModel: 'low',
    models: ['low', 'medium', 'high', 'fast', 'xhigh', 'ultra'],
    keyPlaceholder: 'client_token из config.php прокси',
    requiresBaseUrl: false,
    requiresKey: true,
    usesTemperature: false,
    modelHint:
      'Уровень (low/medium/high/fast/xhigh/ultra) или id модели, например openai/gpt-6.2-sol',
    baseUrlHint:
      'Прокси: https://текст.ушаковсветло.рф/index.php/v1 (при проблемах с кириллицей — https://xn--e1akvbd.xn--80aeamwjrexmd4d.xn--p1ai/index.php/v1)',
    stream: streamOpenAI,
    test: testOpenAI,
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (локально)',
    description:
      'Локальная модель на своём компьютере: Ollama поднимает OpenAI-совместимый адрес http://localhost:11434/v1, ключ не нужен.',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen3:8b',
    models: ['qwen3:8b', 'qwen3:0.6b', 'llama3.1:8b', 'mistral:7b'],
    keyPlaceholder: 'не нужен — оставьте пустым',
    requiresBaseUrl: false,
    requiresKey: false,
    usesTemperature: true,
    modelHint:
      'Имя модели из «ollama list» целиком, с тегом: qwen3:8b, llama3.1:8b и т. п.',
    baseUrlHint: 'По умолчанию http://localhost:11434/v1 — менять только при другом порте',
    stream: streamOpenAI,
    test: testOpenAI,
  },
  custom: {
    id: 'custom',
    label: 'Свой прокси',
    description:
      'OpenAI-совместимый адрес: прокси (уровни fast/low/medium/high/xhigh/ultra), локальная модель (LM Studio) или корпоративный шлюз.',
    defaultBaseUrl: 'http://localhost:1234/v1',
    defaultModel: 'low',
    models: ['low', 'medium', 'high', 'fast', 'xhigh', 'ultra', 'gpt-4o-mini', 'local-model'],
    keyPlaceholder: 'ключ или пусто для локальной модели',
    requiresBaseUrl: true,
    requiresKey: true,
    usesTemperature: false,
    modelHint:
      'Для прокси — уровень (low/medium/high) или id модели; для локальной модели — её имя',
    stream: streamOpenAI,
    test: testOpenAI,
  },
};

export const PROVIDER_LIST: ProviderDef[] = [
  PROVIDERS.openai,
  PROVIDERS.openrouter,
  PROVIDERS.anthropic,
  PROVIDERS.perplexity,
  PROVIDERS.ollama,
  PROVIDERS.custom,
];

export function providerDef(id: AssistantProvider): ProviderDef {
  return PROVIDERS[id] ?? PROVIDERS.openai;
}
