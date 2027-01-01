import type { LlmChunk, LlmRequest, LlmStream, LlmTokens } from './types';
import { llmErrorMessage, type ErrorContext } from './errors';

// Подсказки для сообщений об ошибках OpenAI-совместимого API.
const ERROR_CONTEXT: ErrorContext = {
  provider: 'модели',
  keyHint: 'Проверьте ключ в настройках ассистента.',
  notFoundHint: 'Проверьте название модели и baseUrl.',
};

/** Человекочитаемая расшифровка ошибок OpenAI-совместимого API. */
function openAiErrorMessage(status: number, body: string): string {
  return llmErrorMessage(status, body, ERROR_CONTEXT);
}

interface StreamChunk {
  choices?: { delta?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

/**
 * Потоковый вызов OpenAI-совместимого API (chat/completions, stream: true).
 * Поддерживает OpenAI, OpenRouter и собственный прокси — различается только baseUrl.
 */
export const streamOpenAI: LlmStream = async function* (
  request: LlmRequest,
  signal?: AbortSignal,
): AsyncGenerator<LlmChunk, void, void> {
  const base = request.baseUrl.replace(/\/+$/, '');
  const url = `${base}/chat/completions`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Локальная Ollama ключ не проверяет — пустой заголовок не отправляем.
      ...(request.apiKey.trim() ? { Authorization: `Bearer ${request.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: request.model,
      messages: request.messages,
      temperature: request.temperature,
      max_tokens: request.maxTokens,
      stream: true,
      stream_options: { include_usage: true },
    }),
    signal,
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(openAiErrorMessage(response.status, body));
  }
  if (!response.body) {
    throw new Error('Сервер вернул пустой ответ.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let tokens: LlmTokens | null = null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;

        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;

        let parsed: StreamChunk;
        try {
          parsed = JSON.parse(data) as StreamChunk;
        } catch {
          continue; // неполный или служебный кусок — пропускаем
        }

        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) {
          yield { type: 'delta', text: delta };
        }

        if (parsed.usage) {
          tokens = {
            prompt: parsed.usage.prompt_tokens ?? 0,
            completion: parsed.usage.completion_tokens ?? 0,
          };
        }
      }
    }

    yield { type: 'done', tokens };
  } finally {
    reader.releaseLock();
  }
};

/** Короткий запрос для кнопки «Проверить подключение». Возвращает модель и задержку. */
export async function testOpenAI(
  request: Omit<LlmRequest, 'messages' | 'temperature' | 'maxTokens'>,
): Promise<{ model: string; ms: number }> {
  const started = performance.now();
  const base = request.baseUrl.replace(/\/+$/, '');
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(request.apiKey.trim() ? { Authorization: `Bearer ${request.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: request.model,
      messages: [{ role: 'user', content: 'Ответь одним словом: работает' }],
      // 32, а не 8: прокси на effort-моделях может ответить «incomplete» на коротком лимите
      max_tokens: 32,
      temperature: 0,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(openAiErrorMessage(response.status, body));
  }

  const parsed = (await response.json().catch(() => ({}))) as { model?: string };
  return { model: parsed.model ?? request.model, ms: Math.round(performance.now() - started) };
}
