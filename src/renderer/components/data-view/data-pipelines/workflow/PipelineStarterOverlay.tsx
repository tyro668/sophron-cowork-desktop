import { ArrowUpRight, FileSpreadsheet, FileInput, Sigma } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface PipelineStarterOverlayProps {
  isBusy: boolean;
  onApplyStarterTemplate: () => void;
  onInput: () => void;
  onImport: () => void;
}
export function PipelineStarterOverlay({
  isBusy,
  onApplyStarterTemplate,
  onInput,
  onImport,
}: PipelineStarterOverlayProps) {
  const { t } = useTranslation();
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 top-11 flex items-center justify-center px-5 py-2">
      <section className="pointer-events-auto w-[780px] max-w-full max-h-full overflow-auto rounded-[18px] border border-border-muted bg-surface p-6 text-center shadow-soft">
        <h2 className="text-[22px] font-semibold">{t('jade.newFlow')}</h2>
        <p className="mt-2 mb-5 text-[15px] text-text-secondary">{t('jade.startHint')}</p>
        <div className="grid grid-cols-3 gap-4">
          {(
            [
              { key: 'source', Icon: FileSpreadsheet, click: onInput },
              { key: 'summary', Icon: Sigma, click: onApplyStarterTemplate },
              { key: 'dsl', Icon: FileInput, click: onImport },
            ] as const
          ).map(({ key, Icon, click }) => (
            <button
              key={key}
              disabled={isBusy}
              onClick={click}
              className={`flex flex-col items-start gap-3 rounded-xl border p-4 text-left hover:border-accent focus-visible:ring-accent ${key === 'summary' ? 'border-accent/40 bg-accent-muted/50' : 'border-border-muted'}`}
            >
              <span className="flex w-full items-center justify-between">
                <Icon className="size-10 rounded-xl bg-accent-muted p-2 text-accent" />
                {key === 'summary' ? (
                  <span className="rounded-full bg-accent-muted px-2 py-1 text-sm text-accent">
                    {t('jade.example')}
                  </span>
                ) : (
                  <ArrowUpRight className="text-text-muted" size={16} />
                )}
              </span>
              <strong className="text-[17px] font-semibold">{t(`jade.${key}`)}</strong>
              <span className="text-sm text-text-secondary">{t(`jade.${key}Hint`)}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
