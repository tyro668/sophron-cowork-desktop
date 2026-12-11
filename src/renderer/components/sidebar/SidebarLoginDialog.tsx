import { useTranslation } from 'react-i18next';
import { Button, Dialog, DialogFooter, DialogTitle } from '../ui';

interface SidebarLoginDialogProps {
  open: boolean;
  apiOrigin?: string;
  onHide: () => void;
  onCancelLogin: () => void;
}

export function SidebarLoginDialog({
  open,
  apiOrigin,
  onHide,
  onCancelLogin,
}: SidebarLoginDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onHide();
      }}
      closeOnOverlayClick
      ariaLabelledBy="login-waiting-title"
      className="max-w-[420px] gap-4 rounded-[20px] p-6"
    >
      <DialogTitle id="login-waiting-title" className="text-[16px] font-semibold">
        {t('sidebar.login')}
      </DialogTitle>
      <section className="rounded-2xl border border-border-muted bg-background-secondary/70 overflow-hidden">
        <div className="ui-form-row">
          <div className="ui-form-label items-center">{t('sidebar.loginMethodLabel')}</div>
          <div className="ui-form-value text-[13px] font-medium text-text-primary">
            {t('sidebar.loginMethodBrowser')}
          </div>
        </div>
        {apiOrigin && (
          <div className="ui-form-row">
            <div className="ui-form-label items-center">{t('sidebar.loginAddressLabel')}</div>
            <div
              className="ui-form-value truncate font-mono text-[12px] text-text-secondary"
              title={apiOrigin}
            >
              <span className="truncate">{apiOrigin}</span>
            </div>
          </div>
        )}
        <div className="ui-form-row">
          <div className="ui-form-label items-center">{t('sidebar.loginStatusLabel')}</div>
          <div className="ui-form-value">
            <span className="flex items-center gap-2 text-[13px] text-text-secondary">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
              {t('sidebar.loginWaitingBrowser')}
            </span>
          </div>
        </div>
      </section>
      <DialogFooter>
        <Button variant="secondary" size="lg" onClick={onHide}>
          {t('sidebar.loginHideDialog')}
        </Button>
        <Button variant="danger" size="lg" onClick={onCancelLogin}>
          {t('sidebar.cancelLogin')}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
