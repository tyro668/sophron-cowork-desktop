import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassDropdownMenu, GlassMenuItem } from '../../GlassDropdownMenu';
import { formatSkillDate, getSkillVisualIcon, type SkillTableItem } from './skill-helpers';

export function SkillFilterCell({
  value,
  options,
  onChange,
  className = '',
}: {
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
  className?: string;
}) {
  const label = options.find(([key]) => key === value)?.[1] ?? '';
  return (
    <GlassDropdownMenu
      align="end"
      trigger={
        <button
          type="button"
          className={`inline-flex h-8 min-w-[96px] flex-shrink-0 items-center justify-between gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover ${className}`}
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted" />
        </button>
      }
    >
      {options.map(([key, text]) => (
        <GlassMenuItem key={key} selected={value === key} onSelect={() => onChange(key)}>
          {text}
        </GlassMenuItem>
      ))}
    </GlassDropdownMenu>
  );
}

export function SkillTableRow({
  item,
  selected,
  onSelect,
}: {
  item: SkillTableItem;
  selected: boolean;
  onSelect: () => void;
}) {
  const Icon = getSkillVisualIcon(item.name, item.type);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect();
        }
      }}
      aria-pressed={selected}
      className={`ps-skill-row ${selected ? 'bg-accent-muted' : 'hover:bg-surface-hover'}`}
    >
      <Icon className="ps-icon" data-skill={item.name.toLowerCase()} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-text-primary">{item.name}</span>
        {item.description && (
          <span
            className="mt-1 block truncate text-sm text-text-secondary"
            title={item.description}
          >
            {item.description}
          </span>
        )}
      </span>
      <span title={`${item.typeLabel} · ${formatSkillDate(item.updatedAt)}`}>
        <SkillStatusBadge item={item} />
      </span>
    </div>
  );
}

export function SkillTypeBadge({ item }: { item: SkillTableItem }) {
  return (
    <span
      className={`inline-flex h-6 max-w-full items-center rounded-full px-2 text-xs font-medium ${
        item.type === 'plugin'
          ? 'bg-mcp/10 text-mcp'
          : item.type === 'builtin'
            ? 'bg-accent-muted text-accent'
            : item.type === 'mcp'
              ? 'bg-mcp/10 text-mcp'
              : 'bg-success/10 text-success'
      }`}
    >
      <span className="truncate">{item.typeLabel}</span>
    </span>
  );
}

export function SkillStatusBadge({ item }: { item: SkillTableItem }) {
  const { t } = useTranslation();
  const installable = item.kind === 'plugin' && !item.installed;
  const installedPlugin = item.kind === 'plugin' && item.installed;

  return (
    <span
      className={`inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-xs font-medium ${
        installable
          ? 'bg-warning/10 text-warning'
          : item.enabled
            ? 'bg-success/10 text-success'
            : 'bg-text-muted/10 text-text-muted'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${
          installable ? 'bg-warning' : item.enabled ? 'bg-success' : 'bg-text-muted'
        }`}
      />
      <span className="truncate">
        {installable
          ? t('skills.workspace.installable')
          : installedPlugin
            ? t('skills.pluginInstalled')
            : item.enabled
              ? t('skills.workspace.enabled')
              : t('skills.workspace.disabled')}
      </span>
    </span>
  );
}
