import { useEffect, useState } from 'react';

interface InlineEditProps {
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  className?: string;
  mode?: 'change' | 'blur';
  /** Многострочное поле (для длинных заголовков с переносом). */
  multiline?: boolean;
}

/** Инпут «на месте»: сохраняет при вводе или по потере фокуса. */
export function InlineEdit({
  value,
  onCommit,
  placeholder,
  className = '',
  mode = 'blur',
  multiline = false,
}: InlineEditProps) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const baseClass = `rounded border border-transparent bg-transparent px-1 outline-none placeholder:text-slate-600 hover:border-ink-700 focus:border-accent/50 ${className}`;

  if (multiline) {
    return (
      <textarea
        value={draft}
        rows={2}
        placeholder={placeholder}
        onChange={(e) => {
          setDraft(e.target.value);
          if (mode === 'change') onCommit(e.target.value);
        }}
        onBlur={() => {
          if (mode === 'blur') onCommit(draft.trim());
        }}
        className={`${baseClass} resize-none leading-snug`}
      />
    );
  }

  return (
    <input
      value={draft}
      placeholder={placeholder}
      onChange={(e) => {
        setDraft(e.target.value);
        if (mode === 'change') onCommit(e.target.value);
      }}
      onBlur={() => {
        if (mode === 'blur') onCommit(draft.trim());
      }}
      className={baseClass}
    />
  );
}
