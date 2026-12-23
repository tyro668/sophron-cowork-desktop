import { useTranslation } from 'react-i18next';
import { Kbd } from '../ui';
import { useState } from 'react';
import { Keyboard, Search } from 'lucide-react';
import { SettingsSection } from './SettingsSectionPrimitives';

const MOD_KEY =
  typeof window !== 'undefined' && window.electronAPI?.platform === 'darwin' ? '⌘' : 'Ctrl';

const SHORTCUTS: Array<{
  keys: string[][];
  scope: 'global' | 'input' | 'canvas';
  labelKey: string;
}> = [
  { keys: [[MOD_KEY, 'N']], scope: 'global', labelKey: 'settings.shortcutList.newTask' },
  { keys: [[MOD_KEY, 'K']], scope: 'global', labelKey: 'settings.shortcutList.searchTasks' },
  { keys: [[MOD_KEY, ',']], scope: 'global', labelKey: 'settings.shortcutList.openSettings' },
  { keys: [['F2']], scope: 'global', labelKey: 'settings.shortcutList.renameTask' },
  { keys: [['Enter']], scope: 'input', labelKey: 'settings.shortcutList.send' },
  {
    keys: [
      [MOD_KEY, 'Enter'],
      [MOD_KEY === '⌘' ? '⇧' : 'Shift', 'Enter'],
    ],
    scope: 'input',
    labelKey: 'settings.shortcutList.newline',
  },
  { keys: [[MOD_KEY, 'Z']], scope: 'canvas', labelKey: 'settings.shortcutList.undo' },
  {
    keys: [
      [MOD_KEY, 'Y'],
      [MOD_KEY, MOD_KEY === '⌘' ? '⇧' : 'Shift', 'Z'],
    ],
    scope: 'canvas',
    labelKey: 'settings.shortcutList.redo',
  },
  { keys: [['Delete']], scope: 'canvas', labelKey: 'settings.shortcutList.deleteNode' },
  { keys: [['Esc']], scope: 'global', labelKey: 'settings.shortcutList.escape' },
];

/** Read-only keyboard shortcut reference (settings › 快捷键). */
export function SettingsShortcuts() {
  const { t, i18n } = useTranslation();
  const zh = i18n?.language?.startsWith('zh');
  const [query, setQuery] = useState('');
  const scopeLabels = zh
    ? { global: '全局', input: '输入', canvas: '加工画布' }
    : { global: 'Global', input: 'Input', canvas: 'Canvas' };
  const placeholder = zh ? '搜索快捷键' : 'Search shortcuts';
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/command|cmd/g, '⌘')
      .replace(/⇧/g, 'shift')
      .replace(/[+\s]/g, '');
  const term = normalize(query);
  const filtered = SHORTCUTS.filter((item) =>
    [t(item.labelKey), scopeLabels[item.scope], ...item.keys.map((combo) => combo.join(''))].some(
      (part) => normalize(part).includes(term)
    )
  );
  return (
    <SettingsSection
      className="ps-keys"
      title={zh ? '操作与组合键' : 'Actions and shortcuts'}
      icon={<Keyboard />}
      action={
        <label className="ps-key-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      }
    >
      {filtered.map((item) => (
        <div className="ps-key-row" key={item.labelKey}>
          <span className="ps-tag" data-scope={item.scope}>
            {scopeLabels[item.scope]}
          </span>
          <span>{t(item.labelKey).replace('（加工画布）', '')}</span>
          <div className="flex flex-wrap justify-end gap-2">
            {item.keys.map((combo, index) => (
              <span className="inline-flex items-center gap-1.5" key={combo.join('+')}>
                {index > 0 && <span className="mr-2">/</span>}
                {combo.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </span>
            ))}
          </div>
        </div>
      ))}
      {!filtered.length && (
        <p className="py-8 text-center text-text-muted">
          {zh ? '未找到匹配的快捷键' : 'No matching shortcuts'}
        </p>
      )}
    </SettingsSection>
  );
}
