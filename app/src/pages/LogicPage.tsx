import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { Badge, Button } from '../components/ui';

const RULES = [
  'Утверждения без подтверждающей цитаты',
  'Источники в списке, но не использованные в тексте',
  'Противоречия между разделами',
  'Дубли и повторы формулировок',
  'Разрывы в цепочке «посылка → вывод»',
  'Отклонение абзаца от темы и глоссария',
];

export function LogicPage({ projectId }: { projectId: string }) {
  const stats = useLiveQuery(async () => {
    const [variants, claims, quotes, sources] = await Promise.all([
      db.variants.where('projectId').equals(projectId).count(),
      db.claims.where('projectId').equals(projectId).count(),
      db.quotes.where('projectId').equals(projectId).count(),
      db.sources.where('projectId').equals(projectId).count(),
    ]);
    return { variants, claims, quotes, sources };
  }, [projectId]);

  const runs = useLiveQuery(
    () => db.logicRuns.where('projectId').equals(projectId).reverse().sortBy('createdAt'),
    [projectId],
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Вариантов текста', stats?.variants],
          ['Утверждений', stats?.claims],
          ['Цитат', stats?.quotes],
          ['Источников', stats?.sources],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-100">{value ?? '—'}</p>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
        <div className="mb-3 flex items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-200">Сквозная проверка логики</h2>
          <Badge tone="info">этап 6</Badge>
          <Button variant="primary" disabled className="ml-auto">
            Запустить проверку
          </Button>
        </div>
        <ol className="grid gap-2 md:grid-cols-2">
          {RULES.map((rule, index) => (
            <li
              key={rule}
              className="flex items-start gap-2 rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2 text-sm text-slate-400"
            >
              <span className="mt-0.5 text-xs text-slate-600">{index + 1}</span>
              {rule}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-slate-500">
          Проверка включится после извлечения утверждений и подключения модели (этапы 5–6).
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <p className="mb-2 text-xs uppercase tracking-wide text-slate-500">История прогонов</p>
        {runs && runs.length > 0 ? (
          <ul className="space-y-2">
            {runs.map((run) => (
              <li key={run.id} className="rounded-md border border-ink-800 px-3 py-2 text-sm">
                <span className="text-slate-300">{new Date(run.createdAt).toLocaleString('ru-RU')}</span>
                <span className="ml-3 text-xs text-slate-500">{run.findings.length} находок</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Прогонов ещё не было.</p>
        )}
      </div>
    </div>
  );
}
