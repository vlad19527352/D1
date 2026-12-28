/**
 * Общая расшифровка ошибок HTTP-ответов API моделей (OpenAI-совместимого и Anthropic).
 * Раньше разбор тела и подбор сообщения по статусу дублировались в openai.ts и anthropic.ts.
 */

/** Контекст для текста ошибки: как назвать сервис и что подсказать пользователю. */
export interface ErrorContext {
  /** Название сервиса для сообщений 5xx: «модели», «Anthropic». */
  provider: string;
  /** Подсказка для 401: где проверить ключ. */
  keyHint: string;
  /** Подсказка для 404: что проверить в настройках. */
  notFoundHint: string;
}

/** Достаёт error.message из JSON-тела ответа; иначе возвращает начало текста. */
export function apiErrorDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    return parsed?.error?.message ?? '';
  } catch {
    return body.slice(0, 200);
  }
}

/** Человекочитаемое сообщение об ошибке API по HTTP-статусу и телу ответа. */
export function llmErrorMessage(status: number, body: string, ctx: ErrorContext): string {
  const detail = apiErrorDetail(body);

  if (status === 401) return `Неверный API-ключ (401). ${ctx.keyHint}`;
  if (status === 403) return 'Доступ запрещён (403). Проверьте ключ и права на модель.';
  if (status === 404) return `Модель или адрес API не найдены (404). ${ctx.notFoundHint}`;
  if (status === 429) return 'Превышен лимит запросов или квота (429). Попробуйте позже.';
  if (status >= 500) return `Сервер ${ctx.provider} вернул ошибку ${status}. Попробуйте позже.`;
  return detail ? `Ошибка API (${status}): ${detail}` : `Ошибка API (${status}).`;
}
