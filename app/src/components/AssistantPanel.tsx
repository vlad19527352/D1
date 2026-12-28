import { useAssistantSettings } from '../db/queries';
import { useUi } from '../store/ui';
import { Badge, Button } from './ui';
import { providerDef } from '../lib/assistant';
import { AssistantWork } from './AssistantWork';

/**
 * Правая панель ассистента: быстрый доступ к работе с моделью.
 * Настройки провайдера, инструкции и профиль — на странице «Ассистент».
 */
export function AssistantPanel({ projectId }: { projectId: string }) {
  const toggleAssistant = useUi((s) => s.toggleAssistant);
  const setTab = useUi((s) => s.setTab);
  const settings = useAssistantSettings();
  const provider = settings ? providerDef(settings.provider) : null;

  return (
    <aside className="flex w-[360px] shrink-0 flex-col border-l border-ink-800 bg-ink-900/40">
      <div className="flex items-center justify-between border-b border-ink-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-200">Ассистент</span>
          <Badge tone="info">{settings?.model ?? 'gpt-4o-mini'}</Badge>
          {provider && <Badge tone="neutral">{provider.label}</Badge>}
        </div>
        <Button variant="danger" onClick={toggleAssistant} aria-label="Скрыть панель">
          ✕
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
        <button
          onClick={() => setTab('assistant')}
          className="w-full rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2 text-left text-xs text-slate-400 hover:border-ink-700 hover:text-slate-200"
        >
          Настройки, инструкции и профиль — страница «Ассистент» →
        </button>

        <AssistantWork projectId={projectId} />
      </div>
    </aside>
  );
}
