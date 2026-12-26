import type { LlmChunk, LlmRequest, LlmStream, LlmTokens } from './types';

/** Человекочитаемая расшифровка ошибок OpenAI-совместимого API. */
function openAiErrorMessage(status: number, body: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    detail = parsed?.error?.message ?? '';
  } catch {
    detail = body.slice(0, 200);
  }

  if (status === 401) return 'Неверный API-ключ (401). Проверьте ключ в настройках ассистента.';
  if (status === 403) return 'Доступ запрещён (403). Проверьте ключ и права на модель.';
  if (status === 404) return 'Модель или адрес API не найдены (404). Проверьте название модели и baseUrl.';
  if (status === 429) return 'Превышен лимит запросов или закончилась квота (429). Попробуйте позже.';
  if (status >= 500) return `Сервер модели вернул ошибку ${status}. Попробуйте позже.`;
  return detail ? `Ошибка API (${status}): ${detail}` : `Ошибка API (${status}).`;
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
      Authorization: `Bearer ${request.apiKey}`,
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
      Authorization: `Bearer ${request.apiKey}`,
    },
    body: JSON.stringify({
      model: request.model,
      messages: [{ role: 'user', content: 'Ответь одним словом: работает' }],
      max_tokens: 8,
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
