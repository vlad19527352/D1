import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db/db';
import { ensureSeed } from './db/seed';
import { useUi } from './store/ui';
import { Sidebar } from './components/Sidebar';
import { AssistantPanel } from './components/AssistantPanel';
import { InlineEdit } from './components/InlineEdit';
import { TextsPage } from './pages/TextsPage';
import { SourcesPage } from './pages/SourcesPage';
import { SearchPage } from './pages/SearchPage';
import { QuotesPage } from './pages/QuotesPage';
import { MapPage } from './pages/MapPage';
import { LogicPage } from './pages/LogicPage';
import { CheckPage } from './pages/CheckPage';
import { AssistantPage } from './pages/AssistantPage';
import { errorMessage } from './lib/format';

export default function App() {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const tab = useUi((s) => s.tab);
  const assistantOpen = useUi((s) => s.assistantOpen);
  const toggleAssistant = useUi((s) => s.toggleAssistant);

  useEffect(() => {
    ensureSeed()
      .then(setProjectId)
      .catch((e: unknown) => setError(errorMessage(e)));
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
    return (
      <div className="flex h-full items-center justify-center text-sm text-slate-500">Загрузка…</div>
    );
  }

  const saveProjectTitle = (value: string) => {
    const title = value || project.title;
    if (title !== project.title) {
      void db.projects.update(project.id, { title, updatedAt: Date.now() });
    }
  };

  return (
    <div className="flex h-full">
      <Sidebar projectId={projectId} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-ink-800 px-6 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs uppercase tracking-widest text-slate-500">Тема диссертации</p>
            <InlineEdit
              key={project.id}
              value={project.title}
              onCommit={saveProjectTitle}
              multiline
              className="w-full text-base font-semibold text-slate-100"
            />
          </div>
        </header>

        <main className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1 overflow-auto p-6">
            {tab === 'texts' && <TextsPage projectId={projectId} />}
            {tab === 'sources' && <SourcesPage projectId={projectId} />}
            {tab === 'search' && <SearchPage />}
            {tab === 'quotes' && <QuotesPage projectId={projectId} />}
            {tab === 'map' && <MapPage projectId={projectId} />}
            {tab === 'logic' && <LogicPage projectId={projectId} />}
            {tab === 'checks' && <CheckPage projectId={projectId} />}
            {tab === 'assistant' && <AssistantPage projectId={projectId} />}
          </div>
          {/* На странице «Ассистент» панель и кнопка-сворачиватель не нужны:
              работа и настройки уже там, страница занимает всю ширину. */}
          {assistantOpen && tab !== 'assistant' && <AssistantPanel projectId={projectId} />}
          {tab !== 'assistant' && (
            <button
              type="button"
              onClick={toggleAssistant}
              aria-label={assistantOpen ? 'Скрыть панель ассистента' : 'Открыть панель ассистента'}
              aria-expanded={assistantOpen}
              title={assistantOpen ? 'Скрыть панель ассистента' : 'Открыть панель ассистента'}
              className={`relative flex w-7 shrink-0 items-center justify-center border-l border-ink-800 transition-colors ${
                assistantOpen
                  ? 'bg-ink-900 text-slate-100 hover:bg-ink-800'
                  : 'bg-ink-900/50 text-slate-500 hover:bg-ink-900 hover:text-slate-200'
              }`}
            >
              {assistantOpen && (
                <span className="absolute left-0 top-0 h-full w-0.5 bg-accent" aria-hidden />
              )}
              <span className="rotate-180 text-[11px] font-semibold uppercase tracking-widest [writing-mode:vertical-rl]">
                Ассистент
              </span>
            </button>
          )}
        </main>
      </div>
    </div>
  );
}
