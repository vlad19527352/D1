import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db/db';
import { ensureSeed } from './db/seed';
import { useUi } from './store/ui';
import { Sidebar } from './components/Sidebar';
import { AssistantPanel } from './components/AssistantPanel';
import { TextsPage } from './pages/TextsPage';
import { SourcesPage } from './pages/SourcesPage';
import { SearchPage } from './pages/SearchPage';
import { QuotesPage } from './pages/QuotesPage';
import { LogicPage } from './pages/LogicPage';
import { Button } from './components/ui';

export default function App() {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const tab = useUi((s) => s.tab);
  const assistantOpen = useUi((s) => s.assistantOpen);
  const toggleAssistant = useUi((s) => s.toggleAssistant);

  useEffect(() => {
    ensureSeed()
      .then(setProjectId)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const project = useLiveQuery(async () => {
    if (!projectId) return undefined;
    return db.projects.get(projectId);
  }, [projectId]);

  if (error) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <p className="max-w-lg text-sm text-rose-400">
          Не удалось открыть локальную базу: {error}
        </p>
      </div>
    );
  }

  if (!projectId || !project) {
    return <div className="flex h-full items-center justify-center text-sm text-slate-500">Загрузка…</div>;
  }

  return (
    <div className="flex h-full">
      <Sidebar projectId={projectId} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-ink-800 px-6 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs uppercase tracking-widest text-slate-500">Тема проекта</p>
            <input
              key={project.id}
              defaultValue={project.title}
              onBlur={async (e) => {
                const title = e.target.value.trim() || project.title;
                if (title !== project.title) {
                  await db.projects.update(project.id, { title, updatedAt: Date.now() });
                }
              }}
              className="w-full truncate rounded border border-transparent bg-transparent px-1 text-base font-semibold text-slate-100 outline-none hover:border-ink-700 focus:border-accent/50"
            />
          </div>
          <Button onClick={toggleAssistant}>{assistantOpen ? 'Скрыть ассистента' : 'Ассистент'}</Button>
        </header>

        <main className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1 overflow-auto p-6">
            {tab === 'texts' && <TextsPage projectId={projectId} />}
            {tab === 'sources' && <SourcesPage projectId={projectId} />}
            {tab === 'search' && <SearchPage />}
            {tab === 'quotes' && <QuotesPage projectId={projectId} />}
            {tab === 'logic' && <LogicPage projectId={projectId} />}
          </div>
          {assistantOpen && <AssistantPanel />}
        </main>
      </div>
    </div>
  );
}
