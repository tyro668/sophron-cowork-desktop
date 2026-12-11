import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../ui/cn';

interface SettingsSectionProps {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * 扁平贴边设置分组：在 `.ui-config-flush` 内自动去圆角去外边距，
 * 顶部标题栏固定 36px（`h-9`），内部以 1px 细线分隔各 36px 属性行。
 */
export function SettingsSection({
  title,
  action,
  children,
  className = '',
}: SettingsSectionProps) {
  return (
    <section className={cn('ui-group ui-form-flush bg-surface', className)}>
      {(title || action) && (
        <div className="flex h-9 items-stretch justify-between border-b border-border-subtle bg-surface-muted">
          {title ? (
            <h3 className="flex min-w-0 flex-1 items-center truncate px-3 text-[12px] font-semibold text-text-primary">
              {title}
            </h3>
          ) : (
            <div className="flex-1" />
          )}
          {action && <div className="flex shrink-0 items-stretch">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

interface SettingsItemRowProps {
  label: string;
  htmlFor?: string;
  children: ReactNode;
  align?: 'center' | 'start';
  className?: string;
  valueClassName?: string;
}

/**
 * 标准 36px 贴边属性行：左侧固定宽标签列（`bg-surface-muted` + 1px 竖线），
 * 右侧值单元格直接承载贴边控件或状态值，不堆砌冗余说明文字。
 */
export function SettingsItemRow({
  label,
  htmlFor,
  children,
  align = 'center',
  className = '',
  valueClassName = '',
}: SettingsItemRowProps) {
  return (
    <div
      className={cn(
        'ui-form-row !grid-cols-[164px_minmax(0,1fr)] !pr-0',
        className
      )}
    >
      {htmlFor ? (
        <label
          htmlFor={htmlFor}
          className={cn(
            'ui-form-label min-w-0 truncate',
            align === 'start' ? 'items-start pt-2.5' : 'items-center'
          )}
        >
          <span className="truncate">{label}</span>
        </label>
      ) : (
        <div
          className={cn(
            'ui-form-label min-w-0 truncate',
            align === 'start' ? 'items-start pt-2.5' : 'items-center'
          )}
        >
          <span className="truncate">{label}</span>
        </div>
      )}
      <div
        className={cn(
          'ui-form-value !flex-row',
          align === 'start' ? 'items-start' : 'items-stretch',
          valueClassName
        )}
      >
        {children}
      </div>
    </div>
  );
}

interface SettingsCardFooterProps {
  hint?: ReactNode;
  children: ReactNode;
}

/** 36px 扁平贴边分组底栏：左侧可选状态提示，右侧贴边全高操作单元。 */
export function SettingsCardFooter({ hint, children }: SettingsCardFooterProps) {
  return (
    <div className="flex h-9 items-stretch justify-between border-t border-border-subtle bg-surface-muted/40">
      <div className="flex min-w-0 flex-1 items-center truncate px-3 text-[12px] text-text-muted">
        {hint}
      </div>
      <div className="flex shrink-0 items-stretch">{children}</div>
    </div>
  );
}

type SettingsFlushButtonVariant = 'default' | 'accent' | 'primary' | 'danger';

interface SettingsFlushButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: SettingsFlushButtonVariant;
}

const FLUSH_BUTTON_VARIANTS: Record<SettingsFlushButtonVariant, string> = {
  default:
    'text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:hover:bg-transparent',
  accent:
    'text-accent hover:bg-accent-muted/60 disabled:hover:bg-transparent',
  primary:
    'bg-accent font-semibold text-accent-foreground hover:bg-accent-hover disabled:bg-surface-muted disabled:text-text-muted',
  danger:
    'text-error hover:bg-error/10 disabled:hover:bg-transparent',
};

/** 贴边全高直角操作单元（无圆角、左侧 1px 分隔线），用于设置页标题栏、行尾与底栏。 */
export function SettingsFlushButton({
  variant = 'default',
  className,
  type = 'button',
  ...rest
}: SettingsFlushButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex h-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-none border-l border-border-subtle px-3 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        FLUSH_BUTTON_VARIANTS[variant],
        className
      )}
      {...rest}
    />
  );
}
