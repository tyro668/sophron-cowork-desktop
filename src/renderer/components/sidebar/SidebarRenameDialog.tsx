import { useTranslation } from 'react-i18next';
import { Button, Dialog, DialogFooter, DialogHeader, DialogTitle, Input } from '../ui';

interface SidebarRenameDialogProps {
  open: boolean;
  title: string;
  onTitleChange: (title: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export function SidebarRenameDialog({
  open,
  title,
  onTitleChange,
  onClose,
  onSubmit,
}: SidebarRenameDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      ariaLabel={t('sidebar.renameTaskTitle')}
      className="max-w-sm gap-4 rounded-[20px] p-6"
    >
      <DialogHeader>
        <DialogTitle className="text-[16px] font-semibold">
          {t('sidebar.renameTaskTitle')}
        </DialogTitle>
      </DialogHeader>
      <div className="space-y-1.5">
        <label className="block text-[12.5px] font-medium text-text-secondary">
          {t('sidebar.taskNameLabel')}
        </label>
        <Input
          data-autofocus
          aria-label={t('sidebar.taskNameLabel')}
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onSubmit();
            }
          }}
        />
      </div>
      <DialogFooter>
        <Button variant="secondary" size="lg" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" size="lg" disabled={!title.trim()} onClick={onSubmit}>
          {t('common.confirm')}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
