import { useEffect, useState } from 'react';

interface InlineEditProps {
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  className?: string;
  mode?: 'change' | 'blur';
}

/** Инпут «на месте»: сохраняет при вводе или по потере фокуса. */
export function InlineEdit({
  value,
  onCommit,
  placeholder,
  className = '',
  mode = 'blur',
}: InlineEditProps) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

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
      className={`rounded border border-transparent bg-transparent px-1 outline-none placeholder:text-slate-600 hover:border-ink-700 focus:border-accent/50 ${className}`}
    />
  );
}
