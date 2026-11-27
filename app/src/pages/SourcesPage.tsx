import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId } from '../db/db';
import type { Source, SourceKind } from '../db/types';
import { Badge, Button, Field } from '../components/ui';

const KIND_LABEL: Record<SourceKind, string> = {
  article: 'статья',
  book: 'книга',
  chapter: 'глава',
  thesis: 'диссертация',
  conference: 'конференция',
  report: 'отчёт',
  web: 'веб-источник',
};

const EMPTY = {
  authors: '',
  year: '',
  title: '',
  container: '',
  doi: '',
  url: '',
  kind: 'article' as SourceKind,
  language: 'ru',
};

export function SourcesPage({ projectId }: { projectId: string }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');

  const sources = useLiveQuery(
    () => db.sources.where('projectId').equals(projectId).reverse().sortBy('createdAt'),
    [projectId],
  );

  const add = async () => {
    if (!form.title.trim() || !form.authors.trim()) {
      setError('Нужны хотя бы авторы и название.');
      return;
    }
    const source: Source = {
      id: newId(),
      projectId,
      authors: form.authors.trim(),
      year: form.year ? Number(form.year) : null,
      title: form.title.trim(),
      container: form.container.trim(),
      doi: form.doi.trim(),
      url: form.url.trim(),
      kind: form.kind,
      language: form.language,
      verification: 'unverified',
      bibtex: '',
      notes: '',
      createdAt: Date.now(),
    };
    await db.sources.add(source);
    setForm(EMPTY);
    setError('');
  };

  const remove = async (id: string) => {
    await db.transaction('rw', db.sources, db.quotes, async () => {
      await db.quotes.where('sourceId').equals(id).delete();
      await db.sources.delete(id);
    });
  };

  const usedIds = useLiveQuery(async () => {
    const quotes = await db.quotes.where('projectId').equals(projectId).toArray();
    return new Set(quotes.map((q) => q.sourceId));
  }, [projectId]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Field
            label="Авторы"
            value={form.authors}
            onChange={(e) => setForm({ ...form, authors: e.target.value })}
            placeholder="Иванов И. И., Петров П. П."
            className="col-span-2"
          />
          <Field
            label="Год"
            value={form.year}
            onChange={(e) => setForm({ ...form, year: e.target.value })}
            placeholder="2024"
          />
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">Тип</span>
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as SourceKind })}
              className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none"
            >
              {Object.entries(KIND_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Название"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Название публикации"
            className="col-span-2"
          />
          <Field
            label="Журнал / издание"
            value={form.container}
            onChange={(e) => setForm({ ...form, container: e.target.value })}
            className="col-span-2"
          />
          <Field
            label="DOI"
            value={form.doi}
            onChange={(e) => setForm({ ...form, doi: e.target.value })}
            placeholder="10.xxxx/xxxxx"
            className="col-span-2"
          />
          <Field
            label="URL"
            value={form.url}
            onChange={(e) => setForm({ ...form, url: e.target.value })}
            placeholder="https://"
            className="col-span-2"
          />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <Button variant="primary" onClick={add}>
            Добавить источник
          </Button>
          {error && <span className="text-xs text-rose-400">{error}</span>}
          <span className="ml-auto text-xs text-slate-500">Импорт BibTeX и проверка DOI — этап 2</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-ink-800">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-ink-900 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Авторы, год</th>
              <th className="px-3 py-2">Название</th>
              <th className="px-3 py-2">Издание</th>
              <th className="px-3 py-2">DOI</th>
              <th className="px-3 py-2">Статус</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {sources?.map((s) => (
              <tr key={s.id} className="border-t border-ink-800/70 hover:bg-ink-900/40">
                <td className="max-w-[220px] truncate px-3 py-2 text-slate-300" title={s.authors}>
                  {s.authors}
                  {s.year ? `, ${s.year}` : ''}
                </td>
                <td className="max-w-[320px] px-3 py-2 text-slate-200">{s.title}</td>
                <td className="max-w-[200px] truncate px-3 py-2 text-slate-400" title={s.container}>
                  {s.container || '—'}
                </td>
                <td className="px-3 py-2 text-slate-400">
                  {s.doi ? (
                    <a
                      href={`https://doi.org/${s.doi}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent hover:underline"
                    >
                      {s.doi}
                    </a>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-2">
                  <div className="flex gap-1">
                    <Badge tone="neutral">{KIND_LABEL[s.kind]}</Badge>
                    {usedIds?.has(s.id) && <Badge tone="ok">цитируется</Badge>}
                  </div>
                </td>
                <td className="px-3 py-2 text-right">
                  <Button variant="danger" onClick={() => remove(s.id)}>
                    Удалить
                  </Button>
                </td>
              </tr>
            ))}
            {sources?.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-sm text-slate-500">
                  Список пуст. Добавьте первый источник.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
