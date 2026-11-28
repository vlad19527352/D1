import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { useUi, type TabKey } from '../store/ui';
import { Badge } from './ui';

const TABS: { key: TabKey; label: string; hint: string }[] = [
  { key: 'texts', label: 'Тексты', hint: 'Разделы, варианты, diff' },
  { key: 'sources', label: 'Литература', hint: 'Источники, DOI, BibTeX' },
  { key: 'search', label: 'Поиск', hint: 'OpenAlex, Crossref' },
  { key: 'quotes', label: 'Цитаты', hint: 'Выдержки и привязка' },
  { key: 'logic', label: 'Логика', hint: 'Сквозная проверка' },
];

export function Sidebar({ projectId }: { projectId: string }) {
  const tab = useUi((s) => s.tab);
  const setTab = useUi((s) => s.setTab);

  const counts = useLiveQuery(async () => {
    const [sections, variants, sources, quotes, claims] = await Promise.all([
      db.sections.where('projectId').equals(projectId).count(),
      db.variants.where('projectId').equals(projectId).count(),
      db.sources.where('projectId').equals(projectId).count(),
      db.quotes.where('projectId').equals(projectId).count(),
      db.claims.where('projectId').equals(projectId).count(),
    ]);
    return { sections, variants, sources, quotes, claims };
  }, [projectId]);

  const numbers: Record<TabKey, number | undefined> = {
    texts: counts?.sections,
    sources: counts?.sources,
    search: undefined,
    quotes: counts?.quotes,
    logic: counts?.claims,
  };

  return (
    <aside className="flex w-44 shrink-0 flex-col border-r border-ink-800 bg-ink-900/60">
      <div className="border-b border-ink-800 px-3 py-3">
        <p className="text-[10px] uppercase tracking-widest text-slate-500">Рабочее место</p>
        <p className="mt-0.5 text-sm font-semibold text-slate-100">Научный текст</p>
      </div>

      <nav className="flex-1 space-y-0.5 p-1.5">
        {TABS.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              title={item.hint}
              className={`w-full rounded-md px-2.5 py-1.5 text-left transition-colors ${
                active ? 'bg-ink-800 text-slate-100' : 'text-slate-400 hover:bg-ink-800/60'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium">{item.label}</span>
                {numbers[item.key] !== undefined && (
                  <span className="text-xs text-slate-500">{numbers[item.key]}</span>
                )}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-ink-800 px-2.5 py-2">
        <Badge tone="ok">IndexedDB</Badge>
      </div>
    </aside>
  );
}
