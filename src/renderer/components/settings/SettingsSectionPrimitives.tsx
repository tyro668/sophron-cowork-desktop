import type { ReactNode } from 'react';

interface SettingsSectionProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** 分组设置区：标题位于卡片上方，内部以 1px 细线分隔各配置行。 */
export function SettingsSection({
  title,
  description,
  action,
  children,
  className = '',
}: SettingsSectionProps) {
  return (
    <section className={`min-w-0 space-y-2.5 ${className}`}>
      {(title || description || action) && (
        <div className="flex items-center justify-between gap-3 px-0.5">
          <div className="min-w-0">
            {title && (
              <h3 className="text-[13.5px] font-semibold leading-5 text-text-primary">{title}</h3>
            )}
            {description && (
              <p className="mt-0.5 text-[12px] leading-5 text-text-muted">{description}</p>
            )}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      <div className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle bg-surface">
        {children}
      </div>
    </section>
  );
}

interface SettingsItemRowProps {
  label: string;
  description?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  align?: 'center' | 'start';
  className?: string;
}

/** 标准横向设置行：左侧名称与可选说明，右侧对齐控件或状态值。 */
export function SettingsItemRow({
  label,
  description,
  htmlFor,
  children,
  align = 'center',
  className = '',
}: SettingsItemRowProps) {
  return (
    <div
      className={`flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:justify-between sm:gap-6 ${
        align === 'start' ? 'sm:items-start' : 'sm:items-center'
      } ${className}`}
    >
      <div className="min-w-0 flex-1">
        {htmlFor ? (
          <label
            htmlFor={htmlFor}
            className="block text-[13px] font-medium leading-5 text-text-primary"
          >
            {label}
          </label>
        ) : (
          <div className="text-[13px] font-medium leading-5 text-text-primary">{label}</div>
        )}
        {description && (
          <div className="mt-0.5 text-[12px] leading-[1.45] text-text-muted">{description}</div>
        )}
      </div>
      <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 sm:justify-end">
        {children}
      </div>
    </div>
  );
}

interface SettingsCardFooterProps {
  hint?: ReactNode;
  children: ReactNode;
}

/** 设置分组卡片底栏：左侧可选辅助说明，右侧操作按钮。 */
export function SettingsCardFooter({ hint, children }: SettingsCardFooterProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 bg-surface-muted/40 px-4 py-2.5">
      <div className="min-w-0 flex-1 text-[12px] text-text-muted">{hint}</div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
