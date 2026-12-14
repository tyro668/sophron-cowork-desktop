import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { cn } from '../ui/cn';

interface SettingsSectionProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: string;
  icon?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * 圆角卡片设置分组：纯白表面与浅灰画布形成清晰层次，无逐行横线割裂感。
 */
export function SettingsSection({
  title,
  icon,
  action,
  footer,
  children,
  className = '',
  ...rest
}: SettingsSectionProps) {
  return (
    <section
      className={cn(
        'ps-card ui-group ui-form-flush mb-4 overflow-hidden rounded-2xl border border-border-muted bg-surface shadow-soft last:mb-0',
        className
      )}
      {...rest}
    >
      {(title || action) && (
        <div className="ps-heading flex min-h-11 items-center justify-between gap-3 px-4 pt-3 pb-1">
          {title ? (
            <h3 className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-text-primary">
              {icon}
              {title}
            </h3>
          ) : (
            <div className="flex-1" />
          )}
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      <div className="ps-body py-1">{children}</div>
      {footer}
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
 * 圆角卡片内属性行：左标签右控件，无竖线切分或逐行横线。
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
    <div className={cn('ui-form-row !grid-cols-[164px_minmax(0,1fr)] !px-4 !py-2', className)}>
      {htmlFor ? (
        <label
          htmlFor={htmlFor}
          className={cn(
            'ui-form-label min-w-0 truncate text-[13px] font-medium text-text-secondary',
            align === 'start' ? 'items-start pt-2' : 'items-center'
          )}
        >
          <span className="truncate">{label}</span>
        </label>
      ) : (
        <div
          className={cn(
            'ui-form-label min-w-0 truncate text-[13px] font-medium text-text-secondary',
            align === 'start' ? 'items-start pt-2' : 'items-center'
          )}
        >
          <span className="truncate">{label}</span>
        </div>
      )}
      <div
        className={cn(
          'ui-form-value !flex-row gap-2',
          align === 'start' ? 'items-start' : 'items-center',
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

/** 设置卡片底栏：左侧状态提示，右侧右对齐胶囊按钮组。 */
export function SettingsCardFooter({ hint, children }: SettingsCardFooterProps) {
  return (
    <div className="ps-footer flex min-h-12 items-center justify-between gap-3 border-t border-border-subtle bg-surface-muted/40 px-4 py-2.5">
      <div className="flex min-w-0 flex-1 items-center truncate text-[12px] text-text-secondary">
        {hint}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

type SettingsFlushButtonVariant = 'default' | 'accent' | 'primary' | 'danger';

interface SettingsFlushButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: SettingsFlushButtonVariant;
}

const PILL_BUTTON_VARIANTS: Record<SettingsFlushButtonVariant, string> = {
  default: 'border border-border bg-surface text-text-primary shadow-soft hover:bg-surface-hover',
  accent: 'bg-accent-muted text-accent hover:bg-accent/15',
  primary:
    'bg-cta font-medium text-cta-foreground shadow-soft hover:bg-cta-hover disabled:opacity-45',
  danger: 'border border-error/35 bg-surface text-error hover:bg-error/10',
};

/** 胶囊操作按钮，用于设置页卡片顶栏、行尾与底栏。 */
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
        'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        'ps-button',
        PILL_BUTTON_VARIANTS[variant],
        className
      )}
      {...rest}
    />
  );
}
