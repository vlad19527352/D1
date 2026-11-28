import { useState } from 'react';
import { useCitedSourceIds, useProjectSources } from '../db/queries';
import type { SourceKind } from '../db/types';
import { createSource, deleteSourceCascade } from '../db/ops';
import { Badge, Button, Field, SelectField } from '../components/ui';
import { errorMessage } from '../lib/format';
import { SOURCE_KIND_LABEL } from '../lib/labels';

const EMPTY_FORM = {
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
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');

  const sources = useProjectSources(projectId);
  const citedIds = useCitedSourceIds(projectId);

  const updateField = <K extends keyof typeof EMPTY_FORM>(key: K, value: (typeof EMPTY_FORM)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const add = async () => {
    if (!form.title.trim() || !form.authors.trim()) {
      setError('Нужны хотя бы авторы и название.');
      return;
    }
    try {
      await createSource(projectId, form);
      setForm(EMPTY_FORM);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Field
            label="Авторы"
            value={form.authors}
            onChange={(e) => updateField('authors', e.target.value)}
            placeholder="Иванов И. И., Петров П. П."
            className="col-span-2"
          />
          <Field
            label="Год"
            value={form.year}
            onChange={(e) => updateField('year', e.target.value)}
            placeholder="2024"
          />
          <SelectField
            label="Тип"
            value={form.kind}
            onChange={(e) => updateField('kind', e.target.value as SourceKind)}
          >
            {Object.entries(SOURCE_KIND_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <Field
            label="Название"
            value={form.title}
            onChange={(e) => updateField('title', e.target.value)}
            placeholder="Название публикации"
            className="col-span-2"
          />
          <Field
            label="Журнал / издание"
            value={form.container}
            onChange={(e) => updateField('container', e.target.value)}
            className="col-span-2"
          />
          <Field
            label="DOI"
            value={form.doi}
            onChange={(e) => updateField('doi', e.target.value)}
            placeholder="10.xxxx/xxxxx"
            className="col-span-2"
          />
          <Field
            label="URL"
            value={form.url}
            onChange={(e) => updateField('url', e.target.value)}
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
            {sources?.map((source) => (
              <tr key={source.id} className="border-t border-ink-800/70 hover:bg-ink-900/40">
                <td className="max-w-[220px] truncate px-3 py-2 text-slate-300" title={source.authors}>
                  {source.authors}
                  {source.year ? `, ${source.year}` : ''}
                </td>
                <td className="max-w-[320px] px-3 py-2 text-slate-200">{source.title}</td>
                <td
                  className="max-w-[200px] truncate px-3 py-2 text-slate-400"
                  title={source.container}
                >
                  {source.container || '—'}
                </td>
                <td className="px-3 py-2 text-slate-400">
                  {source.doi ? (
                    <a
                      href={`https://doi.org/${source.doi}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent hover:underline"
                    >
                      {source.doi}
                    </a>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-2">
                  <div className="flex gap-1">
                    <Badge tone="neutral">{SOURCE_KIND_LABEL[source.kind]}</Badge>
                    {citedIds?.has(source.id) && <Badge tone="ok">цитируется</Badge>}
                  </div>
                </td>
                <td className="px-3 py-2 text-right">
                  <Button variant="danger" onClick={() => void deleteSourceCascade(source.id)}>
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
