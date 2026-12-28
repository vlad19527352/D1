import { useState } from 'react';
import { useCheckCounts, useProjectCounts, useSections } from '../db/queries';
import { needsRecheck } from '../lib/logic';
import { exportProjectToFile, importProjectFromFile } from '../lib/backup';
import { JSON_ACCEPT } from '../lib/importFile';
import { errorMessage } from '../lib/format';
import { useUi, type TabKey } from '../store/ui';
import { Badge, Button } from './ui';
import { FilePicker } from './FilePicker';

const TABS: { key: TabKey; label: string; hint: string }[] = [
  { key: 'texts', label: 'Тексты', hint: 'Разделы, варианты, diff' },
  { key: 'sources', label: 'Литература', hint: 'Источники, DOI, BibTeX' },
  { key: 'search', label: 'Поиск', hint: 'OpenAlex, Crossref' },
  { key: 'quotes', label: 'Цитаты', hint: 'Выдержки и привязка' },
  { key: 'map', label: 'Карта', hint: 'Контракты разделов и связи документа' },
  { key: 'logic', label: 'Логика', hint: 'Сквозная проверка и шлюз' },
  { key: 'checks', label: 'Сверка', hint: 'Ссылки без источника и источники без ссылок' },
  { key: 'assistant', label: 'Ассистент', hint: 'Работа, инструкции, провайдер, профиль' },
];

export function Sidebar({ projectId }: { projectId: string }) {
  const tab = useUi((s) => s.tab);
  const setTab = useUi((s) => s.setTab);
  const counts = useProjectCounts(projectId);
  const checkCounts = useCheckCounts(projectId);
  const sections = useSections(projectId);

  const toRecheck = sections?.filter(needsRecheck).length ?? 0;
  const [busy, setBusy] = useState(false);
  const [backupNote, setBackupNote] = useState('');

  const handleExport = async () => {
    if (busy) return;
    setBusy(true);
    setBackupNote('');
    try {
      await exportProjectToFile(projectId);
      setBackupNote('Файл сохранён');
    } catch (e) {
      setBackupNote(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (file: File) => {
    if (busy) return;
    if (
      !window.confirm(
        'Загрузить резервную копию? Все текущие данные проекта (разделы, тексты, источники) будут заменены содержимым файла.',
      )
    ) {
      return;
    }
    setBusy(true);
    setBackupNote('');
    try {
      await importProjectFromFile(projectId, file);
      setBackupNote('Копия загружена');
    } catch (e) {
      setBackupNote(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const numbers: Record<TabKey, number | undefined> = {
    texts: counts?.sections,
    sources: counts?.sources,
    search: undefined,
    quotes: counts?.quotes,
    map: counts?.sections,
    logic: toRecheck || undefined,
    checks: checkCounts?.open || undefined,
    assistant: undefined,
  };

  return (
    <aside className="flex w-36 shrink-0 flex-col border-r border-ink-800 bg-ink-900/60">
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

      <div className="space-y-1.5 border-t border-ink-800 px-2 py-2">
        <div className="flex items-center justify-between gap-2">
          <Badge tone="ok">IndexedDB</Badge>
        </div>
        <Button
          className="w-full px-2 py-1 text-xs"
          disabled={busy}
          onClick={() => void handleExport()}
          title="Сохранить все данные проекта в JSON-файл"
        >
          Сохранить в файл
        </Button>
        <FilePicker
          label={busy ? 'Загрузка…' : 'Загрузить из файла'}
          title="Загрузить данные проекта из JSON-файла (заменит текущие данные)"
          accept={JSON_ACCEPT}
          disabled={busy}
          onPick={(file) => void handleImport(file)}
        />
        {backupNote && (
          <p className="text-[10px] leading-tight text-slate-500">{backupNote}</p>
        )}
      </div>
    </aside>
  );
}
