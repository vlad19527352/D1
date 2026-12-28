import { useState } from 'react';
import { useProjectQuotes, useProjectSources } from '../db/queries';
import { createQuote, deleteQuote } from '../db/ops';
import { Badge, Button, EmptyState, SELECT_CLASS } from '../components/ui';
import { sourceLabel } from '../lib/format';
import { useAsyncAction } from '../lib/hooks';

const COMPACT_INPUT_CLASS =
  'rounded-md border border-ink-700 bg-ink-950 px-2 py-1.5 text-sm outline-none placeholder:text-slate-600';

export function QuotesPage({ projectId }: { projectId: string }) {
  const [sourceId, setSourceId] = useState('');
  const [text, setText] = useState('');
  const [page, setPage] = useState('');
  const [tag, setTag] = useState('');
  // error + run для добавления цитаты (защита от двойного клика и перехват ошибки).
  const { error, run } = useAsyncAction();

  const sources = useProjectSources(projectId);
  const quotes = useProjectQuotes(projectId);
  const chosenSourceId = sourceId || sources?.[0]?.id || '';

  const add = () =>
    run(async () => {
      if (!text.trim() || !chosenSourceId) return;
      await createQuote({ projectId, sourceId: chosenSourceId, text, page, tag });
      setText('');
      setPage('');
      setTag('');
    });

  if (sources && sources.length === 0) {
    return (
      <EmptyState title="Сначала добавьте источники">
        Цитаты привязываются к источникам из вкладки «Литература». Без них список цитат пуст.
      </EmptyState>
    );
  }

  const sourceById = new Map((sources ?? []).map((source) => [source.id, source]));

  return (
    <div className="flex h-full min-h-0 gap-4">
      <div className="flex w-64 shrink-0 flex-col gap-3">
        <div className="space-y-2 rounded-lg border border-ink-800 bg-ink-900/40 p-4">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">Источник</span>
            <select
              value={chosenSourceId}
              onChange={(e) => setSourceId(e.target.value)}
              className={`w-full ${SELECT_CLASS}`}
            >
              {sources?.map((source) => (
                <option key={source.id} value={source.id}>
                  {sourceLabel(source)} — {source.title.slice(0, 40)}
                </option>
              ))}
            </select>
          </label>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            placeholder="Точная цитата из источника…"
            className="w-full resize-none rounded-md border border-ink-700 bg-ink-950 px-3 py-2 text-sm outline-none placeholder:text-slate-600 focus:border-accent/60"
          />
          <div className="flex gap-2">
            <input
              value={page}
              onChange={(e) => setPage(e.target.value)}
              placeholder="С. 42"
              className={`w-24 ${COMPACT_INPUT_CLASS}`}
            />
            <input
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="тег темы"
              className={`flex-1 ${COMPACT_INPUT_CLASS}`}
            />
          </div>
          <Button variant="primary" onClick={add} className="w-full" disabled={!text.trim()}>
            Сохранить цитату
          </Button>
          {error && <p className="text-xs text-rose-400">{error}</p>}
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          Автопроверка «цитата действительно есть в источнике» и привязка к абзацу — этап 4.
        </p>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-auto">
        {quotes?.map((quote) => (
          <div key={quote.id} className="rounded-lg border border-ink-800 bg-ink-900/40 p-3">
            <div className="mb-2 flex items-center gap-2 text-xs text-slate-500">
              <Badge tone="info">{sourceLabel(sourceById.get(quote.sourceId))}</Badge>
              {quote.page && <span>{quote.page}</span>}
              {quote.tag && <span className="text-slate-400">#{quote.tag}</span>}
              <Button variant="danger" className="ml-auto" onClick={() => void deleteQuote(quote.id)}>
                Удалить
              </Button>
            </div>
            <p className="font-serif text-sm leading-6 text-slate-200">«{quote.text}»</p>
          </div>
        ))}
        {quotes?.length === 0 && (
          <EmptyState title="Цитат пока нет">Добавьте выдержку из источника слева.</EmptyState>
        )}
      </div>
    </div>
  );
}
