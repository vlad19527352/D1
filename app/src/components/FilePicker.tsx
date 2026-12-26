import { useRef } from 'react';
import { IMPORT_ACCEPT } from '../lib/importFile';
import { Button } from './ui';

interface FilePickerProps {
  onPick: (file: File) => void;
  disabled?: boolean;
  label?: string;
  title?: string;
  /** Список расширений; по умолчанию — форматы текстовых файлов. */
  accept?: string;
}

/** Кнопка выбора файла со скрытым input; сбрасывает значение после выбора. */
export function FilePicker({
  onPick,
  disabled,
  label = 'Загрузить текст',
  title,
  accept = IMPORT_ACCEPT,
}: FilePickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPick(file);
        }}
      />
      <Button onClick={() => inputRef.current?.click()} disabled={disabled} title={title}>
        {label}
      </Button>
    </>
  );
}
