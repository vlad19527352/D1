import type { LlmChunk, LlmRequest, LlmStream, LlmTokens } from './types';

/** Расшифровка ошибок Anthropic Messages API. */
function anthropicErrorMessage(status: number, body: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    detail = parsed?.error?.message ?? '';
  } catch {
    detail = body.slice(0, 200);
  }

  if (status === 401) return 'Неверный API-ключ (401). Проверьте ключ Anthropic.';
  if (status === 403) return 'Доступ запрещён (403). Проверьте ключ и права на модель.';
  if (status === 404) return 'Модель или адрес API не найдены (404). Проверьте название модели.';
  if (status === 429) return 'Превышен лимит запросов или квота (429). Попробуйте позже.';
  if (status >= 500) return `Сервер Anthropic вернул ошибку ${status}. Попробуйте позже.`;
  return detail ? `Ошибка API (${status}): ${detail}` : `Ошибка API (${status}).`;
}

function anthropicHeaders(apiKey: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
    // Прямой вызов из браузера: Anthropic требует явного разрешения.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

/** Системные сообщения Anthropic передаёт отдельным полем `system`. */
function splitSystem(request: LlmRequest): {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
} {
  const system = request.messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const messages = request.messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({
      role: message.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: message.content,
    }));
  return { system, messages };
}

interface AnthropicEvent {
  type?: string;
  delta?: { type?: string; text?: string };
  usage?: { input_tokens?: number; output_tokens?: number };
  message?: { usage?: { input_tokens?: number } };
}

/**
 * Потоковый вызов Anthropic Messages API (SSE).
 * Формат отличается от OpenAI: другой endpoint, заголовки и события.
 */
export const streamAnthropic: LlmStream = async function* (
  request: LlmRequest,
  signal?: AbortSignal,
): AsyncGenerator<LlmChunk, void, void> {
  const base = request.baseUrl.replace(/\/+$/, '');
  const url = `${base}/messages`;
  const { system, messages } = splitSystem(request);

  const response = await fetch(url, {
    method: 'POST',
    headers: anthropicHeaders(request.apiKey),
    body: JSON.stringify({
      model: request.model,
      max_tokens: request.maxTokens,
      temperature: request.temperature,
      system,
      messages,
      stream: true,
    }),
    signal,
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(anthropicErrorMessage(response.status, body));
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
        if (!line.startsWith('data:')) continue;

        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;

        let event: AnthropicEvent;
        try {
          event = JSON.parse(data) as AnthropicEvent;
        } catch {
          continue;
        }

        if (event.type === 'message_start' && event.message?.usage?.input_tokens) {
          const prev = tokens as LlmTokens | null;
          tokens = {
            prompt: event.message.usage.input_tokens,
            completion: prev?.completion ?? 0,
          };
        }

        if (event.type === 'content_block_delta') {
          const text = event.delta?.text;
          if (typeof text === 'string' && text) {
            yield { type: 'delta', text };
          }
        }

        if (event.type === 'message_delta' && event.usage?.output_tokens) {
          const prev = tokens as LlmTokens | null;
          tokens = {
            prompt: prev?.prompt ?? 0,
            completion: event.usage.output_tokens,
          };
        }
      }
    }

    yield { type: 'done', tokens };
  } finally {
    reader.releaseLock();
  }
};

/** Короткий запрос для кнопки «Проверить подключение». */
export async function testAnthropic(
  request: Omit<LlmRequest, 'messages' | 'temperature' | 'maxTokens'>,
): Promise<{ model: string; ms: number }> {
  const started = performance.now();
  const base = request.baseUrl.replace(/\/+$/, '');
  const response = await fetch(`${base}/messages`, {
    method: 'POST',
    headers: anthropicHeaders(request.apiKey),
    body: JSON.stringify({
      model: request.model,
      max_tokens: 8,
      temperature: 0,
      messages: [{ role: 'user', content: 'Ответь одним словом: работает' }],
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(anthropicErrorMessage(response.status, body));
  }

  const parsed = (await response.json().catch(() => ({}))) as { model?: string };
  return { model: parsed.model ?? request.model, ms: Math.round(performance.now() - started) };
}
