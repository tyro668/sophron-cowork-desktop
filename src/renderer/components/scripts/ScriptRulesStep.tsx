import { useRef, useState } from 'react';
import { CodeXml, GitBranch, Maximize2, Minimize2, Sparkles } from 'lucide-react';
import { roundIconButtonClass } from '../ui/pill-styles';
import { useTranslation } from 'react-i18next';
import type {
  ScriptPackageSummary,
  ScriptRuntime,
} from '../../../shared/automation/script-package';
import type { AppConfig } from '../../types';
import { AgentModelSelector } from '../AgentModelSelector';
import { GlassSelect } from '../GlassSelect';
interface ScriptRulesStepProps {
  rulePrompt: string;
  generating: boolean;
  packageId?: string;
  baseVersion: number | null;
  baseOptions: Array<{ value: string; label: string }>;
  runtime: ScriptRuntime;
  summary: ScriptPackageSummary | null;
  appConfig: AppConfig | null;
  modelMenuOpen: boolean;
  modelConfigSetId?: string | null;
  onRulePromptChange: (value: string) => void;
  onBaseVersionChange: (version: number | null) => void;
  onRuntimeChange: (runtime: ScriptRuntime) => void;
  onModelMenuOpenChange: (open: boolean) => void;
  onModelConfigSetSelect: (configSetId: string) => void;
}

export function ScriptRulesStep({
  rulePrompt,
  generating,
  packageId,
  baseVersion,
  baseOptions,
  runtime,
  summary,
  appConfig,
  modelMenuOpen,
  modelConfigSetId,
  onRulePromptChange,
  onBaseVersionChange,
  onRuntimeChange,
  onModelMenuOpenChange,
  onModelConfigSetSelect,
}: ScriptRulesStepProps) {
  const { t } = useTranslation();

  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const expandLabel = t(expanded ? 'scripts.editor.collapse' : 'scripts.editor.expand');
  return (
    <div
      className="se-rules"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          event.stopPropagation();
          setExpanded(false);
        }
      }}
    >
      <div className="flex items-center justify-between">
        <label className="se-heading" htmlFor="script-rules">
          {t('scripts.editor.ruleLabel')} <span className="text-error">*</span>
        </label>
        <button
          className={roundIconButtonClass}
          type="button"
          title={expandLabel}
          aria-label={expandLabel}
          aria-expanded={expanded}
          onClick={() => {
            setExpanded(!expanded);
            input.current?.focus();
          }}
        >
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>
      <div className="se-text se-prompt">
        <textarea
          ref={input}
          id="script-rules"
          required
          value={rulePrompt}
          onChange={(e) => onRulePromptChange(e.target.value)}
          maxLength={4000}
          placeholder={t('scripts.editor.rulePlaceholder')}
          disabled={generating}
          data-testid="script-rule-prompt"
        />
        <span>{rulePrompt.length} / 4000</span>
      </div>
      {!expanded && (
        <div className="se-options">
          <div>
            <span>{t('scripts.editor.base')}</span>
            <GlassSelect
              ariaLabel={t('scripts.editor.base')}
              triggerIcon={<GitBranch size={15} />}
              value={baseVersion != null && packageId ? String(baseVersion) : 'scratch'}
              onValueChange={(value) =>
                onBaseVersionChange(value === 'scratch' ? null : Number(value))
              }
              options={baseOptions}
              disabled={generating || !packageId}
              triggerClassName="w-full justify-between text-text-primary disabled:opacity-60"
              contentClassName="w-[var(--radix-select-trigger-width)]"
            />
          </div>
          <div>
            <span>{t('scripts.editor.language')}</span>
            <GlassSelect
              ariaLabel={t('scripts.editor.language')}
              triggerIcon={<CodeXml size={16} />}
              value={runtime}
              onValueChange={(value) => onRuntimeChange(value as ScriptRuntime)}
              options={[
                {
                  value: 'python',
                  label:
                    summary?.runtime === 'python' && summary.runtimeVersion
                      ? summary.runtimeVersion
                      : 'Python 3',
                },
                { value: 'node', label: 'Node.js' },
              ]}
              disabled={generating}
              triggerClassName="w-full justify-between text-text-primary disabled:opacity-60"
              contentClassName="w-[var(--radix-select-trigger-width)]"
            />
          </div>
          <div>
            <span>{t('scripts.editor.model')}</span>
            <div className="relative">
              <Sparkles
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-accent"
                size={16}
              />
              <AgentModelSelector
                open={modelMenuOpen}
                onOpenChange={onModelMenuOpenChange}
                appConfig={appConfig}
                selectedConfigSetId={modelConfigSetId ?? appConfig?.activeConfigSetId ?? ''}
                fallbackLabel={t('chat.noModel')}
                disabled={generating}
                align="start"
                triggerClassName="w-full rounded-xl border border-border bg-surface pl-10 pr-3 flex items-center justify-between gap-2 text-left text-text-primary"
                onSelect={onModelConfigSetSelect}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
