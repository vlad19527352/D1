import type { AssistantAction, InstructionScope } from '../db/types';
import { ASSISTANT_ACTION_LABEL } from '../lib/labels';
import { SELECT_CLASS } from './ui';

/**
 * Поля области действия инструкции ассистента.
 * Используются в двух местах страницы «Ассистент» — при редактировании
 * существующей инструкции и при добавлении новой, поэтому вынесены сюда,
 * чтобы разметка трёх селектов не дублировалась.
 */

/** Действия ассистента, для которых можно задать отдельную инструкцию. */
export const ASSISTANT_ACTIONS: AssistantAction[] = [
  'generate_section',
  'rewrite_paragraph',
  'pick_quotes',
  'critique',
  'extract_claims',
];

/** Область действия инструкции: всегда / для действия / для раздела. */
export function ScopeSelect({
  value,
  onChange,
}: {
  value: InstructionScope;
  onChange: (value: InstructionScope) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as InstructionScope)}
      className={`w-full ${SELECT_CLASS}`}
    >
      <option value="global">Всегда</option>
      <option value="action">Действие</option>
      <option value="section">Раздел</option>
    </select>
  );
}

/** Выбор действия ассистента (показывается при области «Действие»). */
export function ActionSelect({
  value,
  onChange,
}: {
  value: AssistantAction;
  onChange: (value: AssistantAction) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as AssistantAction)}
      className={`w-full ${SELECT_CLASS}`}
    >
      {ASSISTANT_ACTIONS.map((action) => (
        <option key={action} value={action}>
          {ASSISTANT_ACTION_LABEL[action]}
        </option>
      ))}
    </select>
  );
}

/** Выбор раздела проекта (показывается при области «Раздел»). */
export function SectionSelect({
  value,
  onChange,
  sections,
}: {
  value: string;
  onChange: (value: string) => void;
  sections: { id: string; title: string }[] | undefined;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`w-full ${SELECT_CLASS}`}
    >
      <option value="">— выберите раздел —</option>
      {(sections ?? []).map((section) => (
        <option key={section.id} value={section.id}>
          {section.title || 'Без названия'}
        </option>
      ))}
    </select>
  );
}
