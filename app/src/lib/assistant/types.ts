/** Типы слоя ассистента: сообщения, запрос, потоковые куски, ошибки. */

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmRequest {
  model: string;
  messages: LlmMessage[];
  temperature: number;
  maxTokens: number;
  apiKey: string;
  baseUrl: string;
}

export interface LlmTokens {
  prompt: number;
  completion: number;
}

export type LlmChunk =
  | { type: 'delta'; text: string }
  | { type: 'done'; tokens: LlmTokens | null };

/** Потоковый провайдер: одинаковый интерфейс для любого API. */
export type LlmStream = (
  request: LlmRequest,
  signal?: AbortSignal,
) => AsyncGenerator<LlmChunk, void, void>;
