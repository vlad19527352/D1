import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from './format';

/**
 * Обёртка для асинхронных действий кнопок и форм.
 *
 * Возвращает флаг busy (блокирует повторный запуск и кнопки), строку error
 * с текстом последней ошибки и функцию run, которая:
 * - не запускает действие повторно, пока предыдущее ещё выполняется;
 * - сбрасывает прошлую ошибку в начале действия (ошибки, выставленные внутри
 *   самого действия через setError, сохраняются);
 * - перехватывает исключение и кладёт его текст в error.
 */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const busyRef = useRef(false);

  const run = useCallback(async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}

/**
 * Короткая заметка об успешном действии («сохранено»), которая сама
 * скрывается через duration миллисекунд. Повторный вызов show сбрасывает таймер.
 */
export function useFlashNote(duration = 2500) {
  const [note, setNote] = useState('');
  const timerRef = useRef<number | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setNote('');
  }, []);

  const show = useCallback(
    (text: string) => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      setNote(text);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setNote('');
      }, duration);
    },
    [duration],
  );

  // Не оставляем таймер висеть при размонтировании компонента.
  useEffect(() => clear, [clear]);

  return { note, show, clear };
}
