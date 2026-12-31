import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Copy, DatabaseBackup, FileInput, FileOutput } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  LibraryProfile,
  MigrationCounts,
  MigrationError,
  MigrationOverview,
  MigrationPreview,
  MigrationResult,
  MigrationService,
  SourceMapping,
} from '../../../shared/contracts/migration';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  pillFooterClass,
} from '../ui';
import { SettingsFlushButton, SettingsSection } from './SettingsSectionPrimitives';

type Action = 'import' | 'export' | 'switch';
type Step =
  | { type: Action }
  | { type: 'exported'; code: string; counts: MigrationCounts }
  | { type: 'preview'; preview: MigrationPreview }
  | { type: 'mapping'; mapping: SourceMapping }
  | { type: 'mapped' }
  | { type: 'activate'; service: MigrationService };

export function SettingsMigration() {
  const { t } = useTranslation();
  const [action, setAction] = useState<Action>();
  return (
    <SettingsSection
      icon={<DatabaseBackup />}
      title={t('migration.title')}
      action={
        <>
          <SettingsFlushButton aria-haspopup="dialog" onClick={() => setAction('import')}>
            <FileInput size={15} />
            {t('migration.import')}
          </SettingsFlushButton>
          <SettingsFlushButton aria-haspopup="dialog" onClick={() => setAction('export')}>
            <FileOutput size={15} />
            {t('migration.export')}
          </SettingsFlushButton>
          <SettingsFlushButton aria-haspopup="dialog" onClick={() => setAction('switch')}>
            <ArrowLeftRight size={15} />
            {t('migration.switch')}
          </SettingsFlushButton>
        </>
      }
    >
      {action && <MigrationDialog action={action} onClose={() => setAction(undefined)} />}
    </SettingsSection>
  );
}

function Counts({ counts }: { counts: MigrationCounts }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1 tabular-nums">
      <p className="text-text-primary">{t('migration.summary', { ...counts })}</p>
      <p>{t('migration.review', { ...counts })}</p>
    </div>
  );
}

function MigrationCode({ code }: { code: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <p>{t('migration.exported')}</p>
      <div className="flex items-center gap-2">
        <Input
          aria-label={t('migration.code')}
          className="min-w-0 flex-1 select-text font-mono"
          readOnly
          value={code}
          onFocus={(e) => e.target.select()}
        />
        <Button size="sm" onClick={() => void copyCode()}>
          <Copy size={14} />
          {t(copied ? 'migration.copied' : 'migration.copy')}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="text-error">
          {t('migration.copyFailed')}
        </p>
      )}
      <p>{t('migration.separate')}</p>
    </>
  );
}

function MigrationDialog({ action, onClose }: { action: Action; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const api = window.electronAPI.migration;
  const [overview, setOverview] = useState<MigrationOverview>();
  const [step, setStep] = useState<Step>({ type: action });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MigrationError>();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [destination, setDestination] = useState('');
  const ticket = useRef<string | undefined>(undefined);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    void api
      .overview()
      .then((result) => {
        if (disposed) return;
        if (result.ok) setOverview(result.value);
        else if (result.error !== 'cancelled') setError(result.error);
      })
      .catch(() => {
        if (!disposed) setError('failed');
      });
    return () => {
      mounted.current = false;
      disposed = true;
      if (ticket.current) void api.cancel(ticket.current).catch(() => undefined);
    };
  }, [api]);

  async function perform<T>(
    request: () => Promise<MigrationResult<T>>,
    success?: (value: T) => void
  ) {
    setBusy(true);
    setError(undefined);
    try {
      const result = await request();
      if (result.ok) success?.(result.value);
      else if (result.error !== 'cancelled') {
        if (step.type === 'preview' || step.type === 'mapping') setStep({ type: action });
        setError(result.error);
      }
    } catch {
      setError('failed');
    } finally {
      setBusy(false);
    }
  }

  function showPreview(preview: MigrationPreview) {
    if (!mounted.current) {
      void api.cancel(preview.ticket).catch(() => undefined);
      return;
    }
    ticket.current = preview.ticket;
    const base = t('migration.suggestion', {
      date: new Date(preview.created).toLocaleDateString(i18n.language),
    });
    let suggestion = base;
    for (let suffix = 2; overview?.libraries.some((item) => item.name === suggestion); suffix++)
      suggestion = base + ' (' + suffix + ')';
    setName(suggestion);
    setCode('');
    setStep({ type: 'preview', preview });
  }

  const displayName = (item: LibraryProfile) => item.name || t('migration.local');
  const current = overview?.libraries.find((item) => item.id === overview.current);
  const others = overview?.libraries.filter((item) => item !== current) ?? [];
  const preview = step.type === 'preview' ? step.preview : undefined;
  const existing =
    preview?.existingId && overview?.libraries.find((item) => item.id === preview.existingId);
  const switchId =
    step.type === 'switch'
      ? destination || others[0]?.id
      : existing && existing !== current
        ? existing.id
        : undefined;
  const done = step.type === 'exported' || step.type === 'mapped';
  const title = t('migration.' + action + 'Title');

  function primaryAction() {
    if (!overview) return null;
    if (switchId)
      return (
        <Button
          variant="primary"
          loading={busy}
          onClick={() => void perform(() => api.switchLibrary(switchId))}
        >
          {t('migration.restart')}
        </Button>
      );
    switch (step.type) {
      case 'export':
        return (
          <Button
            variant="primary"
            loading={busy}
            onClick={() =>
              void perform(api.exportLibrary, (result) => setStep({ type: 'exported', ...result }))
            }
          >
            {t('migration.save')}
          </Button>
        );
      case 'import':
        return (
          <Button
            variant="primary"
            loading={busy}
            disabled={!/^[A-Za-z0-9_-]{43}$/.test(code)}
            onClick={() => void perform(() => api.preview(code), showPreview)}
          >
            {t('migration.preview')}
          </Button>
        );
      case 'preview':
        return (
          !existing && (
            <Button
              variant="primary"
              loading={busy}
              disabled={
                !name.trim() || overview.libraries.some((item) => displayName(item) === name.trim())
              }
              onClick={() => void perform(() => api.restore(step.preview.ticket, name.trim()))}
            >
              {t('migration.restore')}
            </Button>
          )
        );
      case 'mapping':
        return (
          <Button
            variant="primary"
            loading={busy}
            disabled={!step.mapping.matches.some((item) => item.status === 'matched')}
            onClick={() =>
              void perform(
                () => api.remapSources(step.mapping.ticket),
                () => setStep({ type: 'mapped' })
              )
            }
          >
            {t('migration.applyMapping')}
          </Button>
        );
      case 'activate':
        return (
          <Button
            variant="primary"
            loading={busy}
            onClick={() => void perform(() => api.activate(step.service))}
          >
            {t('migration.activate')}
          </Button>
        );
      default:
        return null;
    }
  }

  return (
    <Dialog
      open
      busy={busy}
      ariaLabel={title}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className="max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <fieldset
          disabled={busy}
          className="min-w-0 space-y-3 break-words text-ui-body leading-relaxed text-text-secondary"
          aria-busy={busy}
        >
          {current &&
            (step.type === 'switch' || step.type === 'export' || step.type === 'preview') && (
              <p className="font-medium text-text-primary">
                {t('migration.current', { name: displayName(current) })}
              </p>
            )}
          {step.type === 'switch' && current && (
            <>
              {others.length ? (
                <Select value={switchId} onValueChange={setDestination}>
                  <SelectTrigger aria-label={t('migration.destination')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {others.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {displayName(item)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p>{t('migration.noOther')}</p>
              )}
              {!!current.paused.length && (
                <>
                  <p>{t('migration.paused')}</p>
                  <div className="flex flex-wrap gap-2">
                    {current.paused.map((service) => (
                      <Button
                        size="sm"
                        key={service}
                        onClick={() => setStep({ type: 'activate', service })}
                      >
                        {t('migration.' + service)}
                      </Button>
                    ))}
                    {current.paused.includes('automation') && !!overview?.counts.sources && (
                      <Button
                        size="sm"
                        onClick={() =>
                          void perform(api.matchSources, (mapping) =>
                            setStep({ type: 'mapping', mapping })
                          )
                        }
                      >
                        {t('migration.mapSources')}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
          {step.type === 'activate' && <p>{t('migration.confirm_' + step.service)}</p>}
          {step.type === 'mapping' && (
            <>
              <p>{t('migration.directory', { directory: step.mapping.directory })}</p>
              <ul className="max-h-48 space-y-2 overflow-y-auto">
                {step.mapping.matches.map((match) => (
                  <li key={match.id} className="break-all">
                    <strong className="text-text-primary">
                      {t('migration.match_' + match.status)}
                    </strong>{' '}
                    · {match.from}
                    {match.to && ' → ' + match.to}
                  </li>
                ))}
              </ul>
              {!step.mapping.matches.length && <p>{t('migration.noSources')}</p>}
              <p>{t('migration.mapHint')}</p>
            </>
          )}
          {step.type === 'mapped' && <p role="status">{t('migration.mapped')}</p>}
          {step.type === 'export' && (
            <>
              <p>{t('migration.scope')}</p>
              {overview && <Counts counts={overview.counts} />}
              <p>{t('migration.separate')}</p>
            </>
          )}
          {step.type === 'exported' && <MigrationCode code={step.code} />}
          {step.type === 'import' && (
            <>
              <p>{t('migration.trust')}</p>
              <Input
                type="password"
                data-autofocus
                autoComplete="off"
                aria-label={t('migration.code')}
                placeholder={t('migration.code')}
                value={code}
                onChange={(e) => setCode(e.target.value.trim())}
              />
            </>
          )}
          {preview && (
            <>
              <p>
                {t('migration.source', {
                  date: new Date(preview.created).toLocaleString(i18n.language),
                  platform:
                    (
                      { darwin: 'macOS', win32: 'Windows', linux: 'Linux' } as Record<
                        string,
                        string
                      >
                    )[preview.platform] ?? preview.platform,
                  version: preview.version,
                  size: (preview.bytes / 1048576).toFixed(2),
                })}
              </p>
              <Counts counts={preview.counts} />
              {preview.unresolved > 0 && (
                <p className="text-warning">
                  {t('migration.unresolved', { count: preview.unresolved })}
                </p>
              )}
              {existing ? (
                <p>{t('migration.duplicate', { name: displayName(existing) })}</p>
              ) : (
                <>
                  <p>{t('migration.independent')}</p>
                  <p>{t('migration.after')}</p>
                  <label className="block space-y-1">
                    <span>{t('migration.name')}</span>
                    <Input maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
                  </label>
                </>
              )}
            </>
          )}
          {switchId && <p>{t('migration.switchWarning')}</p>}
          {busy && <p role="status">{t('migration.working')}</p>}
          {error && (
            <p role="alert" className="text-error">
              {t('migration.' + error)}
            </p>
          )}
        </fieldset>
      </DialogBody>
      <DialogFooter className={pillFooterClass}>
        <Button variant={done ? 'primary' : 'ghost'} disabled={busy} onClick={onClose}>
          {t(
            done
              ? 'migration.done'
              : step.type === 'switch' && !switchId
                ? 'common.close'
                : 'migration.cancel'
          )}
        </Button>
        {primaryAction()}
      </DialogFooter>
    </Dialog>
  );
}
