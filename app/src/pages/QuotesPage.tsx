import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId } from '../db/db';
import { Badge, Button, EmptyState } from '../components/ui';

export function QuotesPage({ projectId }: { projectId: string }) {
  const [sourceId, setSourceId] = useState('');
  const [text, setText] = useState('');
  const [page, setPage] = useState('');
  const [tag, setTag] = useState('');

  const sources = useLiveQuery(
    () => db.sources.where('projectId').equals(projectId).sortBy('authors'),
    [projectId],
  );

  const quotes = useLiveQuery(
    () => db.quotes.where('projectId').equals(projectId).reverse().sortBy('createdAt'),
    [projectId],
  );

  const add = async () => {
    if (!text.trim()) return;
    const chosen = sourceId || sources?.[0]?.id;
    if (!chosen) return;
    await db.quotes.add({
      id: newId(),
      projectId,
      sourceId: chosen,
      page: page.trim(),
      text: text.trim(),
      translation: '',
      tag: tag.trim(),
      variantId: null,
      claimId: null,
      createdAt: Date.now(),
    });
    setText('');
    setPage('');
    setTag('');
  };

  if (sources && sources.length === 0) {
    return (
      <EmptyState title="Сначала добавьте источники">
        Цитаты привязываются к источникам из вкладки «Литература». Без них список цитат пуст.
      </EmptyState>
    );
  }

  const sourceById = new Map((sources ?? []).map((s) => [s.id, s]));

  return (
    <div className="flex h-full min-h-0 gap-4">
      <div className="flex w-80 shrink-0 flex-col gap-3">
        <div className="space-y-2 rounded-lg border border-ink-800 bg-ink-900/40 p-4">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">Источник</span>
            <select
              value={sourceId || sources?.[0]?.id || ''}
              onChange={(e) => setSourceId(e.target.value)}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-2 py-2 text-sm text-slate-100 outline-none"
            >
              {sources?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.authors}
                  {s.year ? `, ${s.year}` : ''} — {s.title.slice(0, 40)}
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
              className="w-24 rounded-md border border-ink-700 bg-ink-950 px-2 py-1.5 text-sm outline-none"
            />
            <input
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="тег темы"
              className="flex-1 rounded-md border border-ink-700 bg-ink-950 px-2 py-1.5 text-sm outline-none"
            />
          </div>
          <Button variant="primary" onClick={add} className="w-full" disabled={!text.trim()}>
            Сохранить цитату
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          Автопроверка «цитата действительно есть в источнике» и привязка к абзацу — этап 4.
        </p>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-auto">
        {quotes?.map((q) => {
          const src = sourceById.get(q.sourceId);
          return (
            <div key={q.id} className="rounded-lg border border-ink-800 bg-ink-900/40 p-3">
              <div className="mb-2 flex items-center gap-2 text-xs text-slate-500">
                <Badge tone="info">{src ? `${src.authors}, ${src.year ?? 'б.г.'}` : 'источник удалён'}</Badge>
                {q.page && <span>{q.page}</span>}
                {q.tag && <span className="text-slate-400">#{q.tag}</span>}
                <Button
                  variant="danger"
                  className="ml-auto"
                  onClick={() => db.quotes.delete(q.id)}
                >
                  Удалить
                </Button>
              </div>
              <p className="font-serif text-sm leading-6 text-slate-200">«{q.text}»</p>
            </div>
          );
        })}
        {quotes?.length === 0 && (
          <EmptyState title="Цитат пока нет">Добавьте выдержку из источника слева.</EmptyState>
        )}
      </div>
    </div>
  );
}
