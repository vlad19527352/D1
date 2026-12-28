import { useState } from 'react';
import { useContracts, useSections } from '../db/queries';
import type { Section, SectionContract, SupervisorStatus } from '../db/types';
import { ensureContract, saveContract, setSupervisorStatus } from '../db/ops';
import { needsRecheck, supervisorOutdated } from '../lib/logic';
import { Badge, Button, EmptyState, SELECT_CLASS } from '../components/ui';
import { InlineEdit } from '../components/InlineEdit';
import { errorMessage } from '../lib/format';
import { SUPERVISOR_STATUS_LABEL, SUPERVISOR_STATUS_TONE } from '../lib/labels';

/**
 * Карта документа: контракт каждого раздела (цель, тезис, обещания, термины,
 * зависимости) — источник истины для проверки логической целостности.
 */
export function MapPage({ projectId }: { projectId: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const sections = useSections(projectId);
  const contracts = useContracts(projectId);

  const runBusy = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!sections || !contracts) return <div className="p-6 text-sm text-slate-500">Загрузка…</div>;

  if (sections.length === 0) {
    return (
      <EmptyState title="Карта документа пуста">
        Создайте разделы на вкладке «Тексты» — для каждого раздела здесь появится контракт:
        цель, главный тезис, обещания, термины и логические связи.
      </EmptyState>
    );
  }

  const contractBySection = new Map(contracts.map((contract) => [contract.sectionId, contract]));
  const withContract = sections.filter((section) => contractBySection.has(section.id)).length;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-500">Карта документа</p>
            <p className="text-sm text-slate-300">
              Контракты разделов: {withContract} из {sections.length}
            </p>
          </div>
          <p className="ml-auto max-w-lg text-xs leading-5 text-slate-500">
            Контракт — источник истины: проверка логики сверяет с ним текст и утверждения.
            После любого изменения текста раздел помечается как требующий повторной проверки.
          </p>
        </div>
        {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-auto pr-1">
        {sections.map((section) => (
          <ContractCard
            key={section.id}
            section={section}
            sections={sections}
            contract={contractBySection.get(section.id) ?? null}
            busy={busy}
            onEnsure={() =>
              void runBusy(async () => {
                await ensureContract(projectId, section.id);
              })
            }
          />
        ))}
      </div>
    </div>
  );
}

/** Бейдж статуса согласования раздела научным руководителем. */
function SupervisorBadge({ status, outdated }: { status: SupervisorStatus; outdated?: boolean }) {
  if (status === 'none') return null;
  return (
    <Badge tone={status === 'approved' && outdated ? 'warn' : SUPERVISOR_STATUS_TONE[status]}>
      научрук: {SUPERVISOR_STATUS_LABEL[status]}
      {status === 'approved' && outdated ? ' · текст изменён' : ''}
    </Badge>
  );
}

/** Управление статусом согласования: выбор статуса и примечание руководителя. */
function SupervisorControls({ section }: { section: Section }) {
  const status = section.supervisorStatus ?? 'none';
  return (
    <div className="mt-3 rounded-md border border-ink-800 bg-ink-900/30 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-wide text-slate-500">
          Согласование научным руководителем
        </span>
        <select
          value={status}
          onChange={(e) =>
            void setSupervisorStatus(section.id, e.target.value as SupervisorStatus)
          }
          className={`${SELECT_CLASS} ml-auto`}
          title="Статус согласования раздела научным руководителем"
        >
          {Object.entries(SUPERVISOR_STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <label className="mt-2 block">
        <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
          Примечание руководителя
        </span>
        <InlineEdit
          key={`${section.id}-supervisor-note`}
          value={section.supervisorNote ?? ''}
          multiline
          onCommit={(note) => void setSupervisorStatus(section.id, status, note.trim())}
          placeholder="Замечания и правки научного руководителя…"
          className="w-full py-1 text-sm text-slate-300"
        />
      </label>
      {section.supervisorAt && (
        <p className="mt-1 text-[11px] text-slate-500">
          Статус обновлён: {new Date(section.supervisorAt).toLocaleString('ru-RU')}
        </p>
      )}
    </div>
  );
}

function ContractCard({
  section,
  sections,
  contract,
  busy,
  onEnsure,
}: {
  section: Section;
  sections: Section[];
  contract: SectionContract | null;
  busy: boolean;
  onEnsure: () => void;
}) {
  const title = section.title || 'Без названия';

  if (!contract) {
    return (
      <div className="rounded-lg border border-dashed border-ink-700 bg-ink-900/20 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-slate-200">{title}</span>
          <SupervisorBadge status={section.supervisorStatus ?? 'none'} outdated={supervisorOutdated(section)} />
          {needsRecheck(section) && <Badge tone="warn">требует проверки</Badge>}
          <Button className="ml-auto" disabled={busy} onClick={onEnsure}>
            Создать контракт
          </Button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Контракта пока нет: проверка логики отметит раздел как неподготовленный.
        </p>
        <SupervisorControls section={section} />
      </div>
    );
  }

  const patch = (value: Partial<SectionContract>) => {
    void saveContract(contract.id, value);
  };

  const setPromise = (index: number, value: string) => {
    const next = [...contract.promises];
    next[index] = value;
    patch({ promises: next });
  };

  const removePromise = (index: number) => {
    patch({ promises: contract.promises.filter((_, i) => i !== index) });
  };

  const addPromise = () => {
    patch({ promises: [...contract.promises, ''] });
  };

  const toggleDependsOn = (id: string) => {
    const next = contract.dependsOn.includes(id)
      ? contract.dependsOn.filter((dep) => dep !== id)
      : [...contract.dependsOn, id];
    patch({ dependsOn: next });
  };

  const others = sections.filter((item) => item.id !== section.id);

  return (
    <div className="rounded-lg border border-ink-700 bg-ink-900/50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-slate-200">{title}</span>
        {contract.approved ? (
          <Badge tone="ok">утверждён</Badge>
        ) : (
          <Badge tone="neutral">черновик контракта</Badge>
        )}
        <SupervisorBadge status={section.supervisorStatus ?? 'none'} outdated={supervisorOutdated(section)} />
        {needsRecheck(section) && <Badge tone="warn">требует проверки</Badge>}
        <Button
          className="ml-auto"
          disabled={busy}
          onClick={() => patch({ approved: !contract.approved })}
        >
          {contract.approved ? 'Снять утверждение' : 'Утвердить раздел'}
        </Button>
      </div>

      <div className="mt-3 grid gap-3">
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">Цель раздела</span>
          <InlineEdit
            key={`${contract.id}-goal`}
            value={contract.goal}
            multiline
            onCommit={(goal) => patch({ goal })}
            placeholder="Что раздел доказывает и зачем он в главе…"
            className="w-full py-1 text-sm text-slate-200"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
            Главный тезис
          </span>
          <InlineEdit
            key={`${contract.id}-thesis`}
            value={contract.thesis}
            multiline
            onCommit={(thesis) => patch({ thesis })}
            placeholder="Одно утверждение, которое должен принять читатель…"
            className="w-full py-1 text-sm text-slate-200"
          />
        </label>

        <div>
          <p className="mb-1 text-xs uppercase tracking-wide text-slate-500">Обещания раздела</p>
          <div className="space-y-1">
            {contract.promises.map((promise, index) => (
              <div key={index} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-right text-xs text-slate-600">{index + 1}.</span>
                <InlineEdit
                  key={`${contract.id}-promise-${index}`}
                  value={promise}
                  onCommit={(value) => setPromise(index, value)}
                  placeholder="Что раздел обязуется раскрыть…"
                  className="min-w-0 flex-1 py-1 text-sm text-slate-300"
                />
                <button
                  onClick={() => removePromise(index)}
                  aria-label="Удалить обещание"
                  title="Удалить обещание"
                  className="shrink-0 rounded px-1.5 py-1 text-xs text-slate-600 hover:bg-rose-500/10 hover:text-rose-400"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
          <Button className="mt-2" onClick={addPromise} disabled={busy}>
            + обещание
          </Button>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
            Термины (через запятую)
          </span>
          <InlineEdit
            key={`${contract.id}-terms`}
            value={contract.terms.join(', ')}
            onCommit={(value) =>
              patch({
                terms: value
                  .split(',')
                  .map((term) => term.trim())
                  .filter(Boolean),
              })
            }
            placeholder="туристская политика, инструмент, типология…"
            className="w-full py-1 text-sm text-slate-300"
          />
        </label>

        <SupervisorControls section={section} />

        <div>
          <p className="mb-1 text-xs uppercase tracking-wide text-slate-500">Опирается на разделы</p>
          {others.length === 0 ? (
            <p className="text-xs text-slate-600">Других разделов пока нет.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {others.map((item) => {
                const active = contract.dependsOn.includes(item.id);
                return (
                  <button
                    key={item.id}
                    onClick={() => toggleDependsOn(item.id)}
                    className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                      active
                        ? 'bg-accent/20 text-accent-soft'
                        : 'bg-ink-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.title || 'Без названия'}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
