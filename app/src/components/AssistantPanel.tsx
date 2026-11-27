import { useState } from 'react';
import { useUi } from '../store/ui';
import { Badge, Button } from './ui';

const TOOLS = [
  'сгенерировать раздел по теме',
  'переписать абзац в научном стиле',
  'подобрать цитаты под утверждение',
  'раскритиковать аргументацию',
];

export function AssistantPanel() {
  const [draft, setDraft] = useState('');
  const toggleAssistant = useUi((s) => s.toggleAssistant);

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-ink-800 bg-ink-900/40">
      <div className="flex items-center justify-between border-b border-ink-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-200">Ассистент</span>
          <Badge tone="info">этап 5</Badge>
        </div>
        <Button variant="danger" onClick={toggleAssistant} aria-label="Скрыть панель">
          ✕
        </Button>
      </div>

      <div className="flex-1 space-y-3 overflow-auto p-4">
        <p className="text-sm leading-relaxed text-slate-400">
          Панель готова как место для агента. Подключение модели, стриминг и инструменты
          (поиск публикаций, генерация раздела, извлечение утверждений) — следующий этап.
        </p>
        <div>
          <p className="mb-2 text-xs uppercase tracking-wide text-slate-500">Планируемые действия</p>
          <ul className="space-y-1.5">
            {TOOLS.map((tool) => (
              <li
                key={tool}
                className="rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2 text-xs text-slate-400"
              >
                {tool}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="border-t border-ink-800 p-3">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          placeholder="Запрос к ассистенту…"
          className="w-full resize-none rounded-md border border-ink-700 bg-ink-950 px-3 py-2 text-sm outline-none placeholder:text-slate-600 focus:border-accent/60"
        />
        <Button variant="primary" disabled className="mt-2 w-full">
          Отправить
        </Button>
        <p className="mt-2 text-[11px] leading-snug text-slate-600">
          Кнопка станет активной после подключения провайдера модели.
        </p>
      </div>
    </aside>
  );
}
