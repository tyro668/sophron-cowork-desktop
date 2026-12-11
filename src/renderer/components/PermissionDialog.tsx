import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Info,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useIPC } from '../hooks/useIPC';
import type { PermissionRequest } from '../types';
import { Badge } from './ui/badge';
import { Dialog, DialogTitle } from './ui/dialog';
import { getToolIcon } from './message/toolHelpers';
import { isReadOnlyShellCommand } from '../../shared/read-only-command';

interface PermissionDialogProps {
  permission: PermissionRequest;
}

const HIGH_RISK_TOOL_HINTS = ['bash', 'command', 'execute', 'write', 'edit', 'delete', 'remove'];

const COMMAND_INPUT_KEYS = ['command', 'cmd', 'script', 'shell_command'];

const TOOL_DESCRIPTION_KEY_MAP: Record<string, string> = {
  write: 'permission.toolDescriptions.write',
  edit: 'permission.toolDescriptions.edit',
  bash: 'permission.toolDescriptions.bash',
  webfetch: 'permission.toolDescriptions.webFetch',
  websearch: 'permission.toolDescriptions.webSearch',
  read_file: 'permission.toolDescriptions.read_file',
  read: 'permission.toolDescriptions.read_file',
  write_file: 'permission.toolDescriptions.write_file',
  edit_file: 'permission.toolDescriptions.edit_file',
  list_directory: 'permission.toolDescriptions.list_directory',
  execute_command: 'permission.toolDescriptions.execute_command',
  glob: 'permission.toolDescriptions.glob',
  grep: 'permission.toolDescriptions.grep',
};

const MAX_STRUCTURED_FIELDS = 6;
const LONG_PREVIEW_LINES = 6;
const LONG_PREVIEW_CHARS = 360;

function isHighRiskTool(toolName: string): boolean {
  const normalized = toolName.toLowerCase();
  return HIGH_RISK_TOOL_HINTS.some((hint) => normalized.includes(hint));
}

function getCommandInput(input: Record<string, unknown>): string | null {
  for (const key of COMMAND_INPUT_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }
  return null;
}

function formatFieldValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  return JSON.stringify(value, null, 2);
}

function getStructuredEntries(
  input: Record<string, unknown>
): Array<{ key: string; value: string; multiline: boolean }> | null {
  const entries = Object.entries(input).filter(([, value]) => value !== undefined);
  if (entries.length === 0 || entries.length > MAX_STRUCTURED_FIELDS) {
    return null;
  }
  return entries.map(([key, value]) => {
    const formatted = formatFieldValue(value);
    return {
      key,
      value: formatted,
      multiline: formatted.includes('\n') || formatted.length > 100,
    };
  });
}

function formatInputPreview(input: Record<string, unknown>): { text: string; isCommand: boolean } {
  const command = getCommandInput(input);
  if (command) {
    return { text: command, isCommand: true };
  }

  return {
    text: JSON.stringify(input, null, 2),
    isCommand: false,
  };
}

export function PermissionDialog({ permission }: PermissionDialogProps) {
  const { t } = useTranslation();
  const { respondToPermission } = useIPC();
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const preview = useMemo(() => formatInputPreview(permission.input), [permission.input]);
  const structuredEntries = useMemo(
    () => (preview.isCommand ? null : getStructuredEntries(permission.input)),
    [permission.input, preview.isCommand]
  );

  // Wording only: read-only commands still need the user's approval.
  const isReadOnlyCommand = preview.isCommand && isReadOnlyShellCommand(preview.text);
  const isHighRisk = !isReadOnlyCommand && isHighRiskTool(permission.toolName);
  const previewLabel = preview.isCommand
    ? t('permission.commandPreview')
    : t('permission.inputPreview');

  const isLongPreview =
    preview.text.split(/\r?\n/).length > LONG_PREVIEW_LINES ||
    preview.text.length > LONG_PREVIEW_CHARS;

  const toolDescriptionKey = TOOL_DESCRIPTION_KEY_MAP[permission.toolName.toLowerCase()];
  const toolSubtitle = toolDescriptionKey
    ? t(toolDescriptionKey)
    : t('permission.useTool', { toolName: permission.toolName });

  const deny = () => respondToPermission(permission.toolUseId, 'deny');
  const risk: 'read' | 'write' | 'normal' = isReadOnlyCommand
    ? 'read'
    : isHighRisk
      ? 'write'
      : 'normal';

  const riskTileClass =
    risk === 'write'
      ? 'border-warning/25 bg-warning/10 text-warning'
      : risk === 'read'
        ? 'border-success/20 bg-success/10 text-success'
        : 'border-accent/20 bg-accent-muted text-accent-text';
  const RiskIcon = risk === 'read' ? ShieldCheck : risk === 'write' ? ShieldAlert : Shield;
  const riskBadgeTone = risk === 'write' ? 'warning' : risk === 'read' ? 'success' : 'accent';

  const handleCopyPreview = async () => {
    try {
      await navigator.clipboard.writeText(preview.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Esc dismissal counts as a denial; Enter never auto-allows.
        if (!open) deny();
      }}
      closeOnOverlayClick={false}
      ariaLabelledBy="permission-dialog-title"
      overlayClassName="animate-fade-in bg-black/35 p-5"
      className="max-h-[calc(100vh-40px)] max-w-[560px] animate-slide-up gap-0 overflow-hidden rounded-[20px] border-border-muted p-0"
    >
      {/* Header */}
      <div className="flex flex-shrink-0 items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span
          className={`mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border ${riskTileClass}`}
        >
          <RiskIcon className="h-4 w-4" strokeWidth={1.9} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <DialogTitle
              id="permission-dialog-title"
              className="truncate text-[14.5px] font-semibold leading-snug text-text-primary"
            >
              {t('permission.permissionRequired')}
            </DialogTitle>
            <Badge tone={riskBadgeTone} className="flex-shrink-0">
              {t(
                risk === 'read'
                  ? 'permission.risk.read'
                  : risk === 'write'
                    ? 'permission.risk.write'
                    : 'permission.risk.normal'
              )}
            </Badge>
          </div>
          <p className="mt-0.5 text-[12.5px] leading-5 text-text-secondary">{toolSubtitle}</p>
        </div>
      </div>

      {/* Inspection body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
        <div className="overflow-hidden rounded-lg border border-border-subtle bg-[var(--code-preview-background)]">
          {/* Preview toolbar */}
          <div className="flex h-9 items-center justify-between gap-2 border-b border-border-subtle bg-[var(--code-preview-gutter-background)] px-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex-shrink-0 text-accent-text">
                {getToolIcon(permission.toolName)}
              </span>
              <span className="truncate font-mono text-[12px] font-medium text-text-primary">
                {permission.toolName}
              </span>
              <span className="text-border" aria-hidden="true">
                /
              </span>
              <span className="flex-shrink-0 text-[11.5px] text-text-muted">{previewLabel}</span>
            </div>

            <div className="flex flex-shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopyPreview()}
                className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30"
                aria-label={copied ? t('permission.copied') : t('permission.copyPreview')}
                title={copied ? t('permission.copied') : t('permission.copyPreview')}
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-success" />
                    <span className="text-success">{t('permission.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>{t('messageCard.copy')}</span>
                  </>
                )}
              </button>

              {isLongPreview && (
                <button
                  type="button"
                  onClick={() => setIsPreviewExpanded((expanded) => !expanded)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30"
                  aria-label={
                    isPreviewExpanded
                      ? t('permission.collapsePreview')
                      : t('permission.expandPreview')
                  }
                  title={
                    isPreviewExpanded
                      ? t('permission.collapsePreview')
                      : t('permission.expandPreview')
                  }
                >
                  {isPreviewExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" strokeWidth={2} />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Preview content */}
          <div className={`overflow-auto ${isPreviewExpanded ? 'max-h-[45vh]' : 'max-h-48'}`}>
            {preview.isCommand ? (
              <div className="flex items-start gap-2 px-3.5 py-3 font-mono text-[12.5px] leading-[1.6] text-[var(--code-preview-text)]">
                <span className="flex-shrink-0 select-none font-semibold text-accent-text">$</span>
                <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono">
                  {preview.text}
                </pre>
              </div>
            ) : structuredEntries ? (
              <dl className="divide-y divide-border-subtle">
                {structuredEntries.map(({ key, value, multiline }) => (
                  <div
                    key={key}
                    className={`px-3.5 py-2.5 ${
                      multiline ? 'space-y-1' : 'flex items-baseline gap-3'
                    }`}
                  >
                    <dt className="flex-shrink-0 font-mono text-[11px] font-medium text-text-muted">
                      {key}
                    </dt>
                    <dd className="min-w-0 flex-1 font-mono text-[12px] leading-5 text-[var(--code-preview-text)]">
                      {multiline ? (
                        <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-muted/70 p-2 font-mono text-[11.5px] leading-5">
                          {value}
                        </pre>
                      ) : (
                        <span className="break-all">{value}</span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <pre className="whitespace-pre-wrap break-all px-3.5 py-3 font-mono text-[12px] leading-5 text-[var(--code-preview-text)]">
                {preview.text}
              </pre>
            )}
          </div>
        </div>

        {isReadOnlyCommand && (
          <div className="flex items-start gap-2.5 rounded-lg border border-border-subtle bg-surface-muted px-3 py-2.5">
            <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-text-muted" strokeWidth={1.9} />
            <p className="text-[12px] leading-5 text-text-secondary">
              {t('permission.readOnlyNotice')}
            </p>
          </div>
        )}

        {isHighRisk && (
          <div className="flex items-start gap-2.5 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 flex-shrink-0 text-warning"
              strokeWidth={1.9}
            />
            <p className="text-[12px] leading-5 text-text-secondary">{t('permission.warning')}</p>
          </div>
        )}
      </div>

      {/* Action footer */}
      <div className="flex flex-shrink-0 items-center justify-between gap-2 border-t border-border-subtle bg-surface-muted/50 px-5 py-3">
        <button
          type="button"
          onClick={deny}
          className="inline-flex h-8 items-center gap-2 rounded-lg border border-border-muted bg-surface px-3 text-[12.5px] font-medium text-text-secondary transition-colors hover:border-error/30 hover:bg-error/10 hover:text-error focus:outline-none focus:ring-2 focus:ring-accent/30"
        >
          <span>{t('permission.deny')}</span>
          <kbd className="rounded border border-border-subtle bg-surface-muted px-1 py-px font-mono text-[10px] font-normal text-text-muted">
            Esc
          </kbd>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => respondToPermission(permission.toolUseId, 'allow')}
            className="inline-flex h-8 items-center rounded-lg border border-border-muted bg-surface px-3 text-[12.5px] font-medium text-text-primary transition-colors hover:bg-surface-hover focus:outline-none focus:ring-2 focus:ring-accent/30"
          >
            {t('permission.scopeOnce')}
          </button>
          <button
            type="button"
            onClick={() => respondToPermission(permission.toolUseId, 'allow_always')}
            className="inline-flex h-8 items-center rounded-lg bg-accent px-3.5 text-[12.5px] font-medium text-accent-foreground shadow-soft transition-colors hover:bg-accent-hover focus:outline-none focus:ring-2 focus:ring-accent/30"
          >
            {t('permission.allowForTask')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
