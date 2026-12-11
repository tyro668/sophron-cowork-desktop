import { ArrowRight, Database, SlidersHorizontal, UploadCloud, Workflow } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../ui/button';

interface PipelineStarterOverlayProps {
  isBusy: boolean;
  onApplyStarterTemplate: () => void;
}

export function PipelineStarterOverlay({
  isBusy,
  onApplyStarterTemplate,
}: PipelineStarterOverlayProps) {
  const { t } = useTranslation();

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 top-11 flex items-center justify-center p-6">
      <div className="pointer-events-auto flex w-[23rem] max-w-full flex-col items-center rounded-[20px] border border-border-muted bg-surface px-7 py-7 text-center shadow-card">
        <div
          aria-hidden
          className="flex items-center justify-center gap-2 text-[12px] font-medium"
        >
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-border-muted bg-background-secondary/70 px-2.5 py-1.5 text-text-primary">
            <Database className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span>{t('data.workflow.operators.input')}</span>
          </span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-text-muted" />
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-accent/25 bg-accent-muted px-2.5 py-1.5 text-accent">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span>{t('data.workflow.starterStepProcess')}</span>
          </span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-text-muted" />
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-border-muted bg-background-secondary/70 px-2.5 py-1.5 text-text-primary">
            <UploadCloud className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span>{t('data.workflow.operators.output')}</span>
          </span>
        </div>

        <div className="mt-5 text-[15px] font-semibold tracking-tight text-text-primary">
          {t('data.workflow.starterTitle')}
        </div>
        <div className="mt-1.5 text-[12.5px] leading-5 text-text-secondary">
          {t('data.workflow.starterHint')}
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={onApplyStarterTemplate}
          disabled={isBusy}
          className="mt-5 px-5"
        >
          <Workflow className="h-3.5 w-3.5" />
          {t('data.workflow.starterTemplate')}
        </Button>
      </div>
    </div>
  );
}
