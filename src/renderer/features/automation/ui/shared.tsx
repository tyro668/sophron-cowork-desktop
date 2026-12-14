import { Search, X } from 'lucide-react';
import i18n from '../../../i18n/config';
import en from './en.json';
import zh from './zh.json';

for (const [language, copy] of Object.entries({ en, zh })) {
  i18n.addResourceBundle(language, 'translation', { automationUI: copy }, true, true);
}

export function SearchBox({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="au-search">
      <Search size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" aria-label={i18n.t('common.clear')} onClick={() => onChange('')}>
          <X size={15} />
        </button>
      )}
    </label>
  );
}

export function stamp(value: number | null, year = false) {
  if (!value) return '—';
  const date = new Date(value);
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${year ? date.getFullYear() + '-' : ''}${pad(date.getMonth() + 1)}-${pad(date.getDate())}  ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
