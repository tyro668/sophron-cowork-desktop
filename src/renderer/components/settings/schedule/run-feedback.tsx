import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AutomationRun } from '../../../types';
import { useIPC } from '../../../hooks/useIPC';
import { useAppStore } from '../../../store';
import { showToast } from '../../../utils/toast';
import { automationClient } from '../../../features/automation/api/automation-client';
import { pillSecondaryClass } from '../../ui/pill-styles';

export { checkSummary } from '../../../utils/check-summary';
export function missingSource(error?: string | null) {
  const path = error?.match(
    /ENOENT:.*?\b(?:stat|open|lstat|scandir|access|realpath)\s+['"](.+)['"]/i
  )?.[1];
  if (!path) return null;
  const name = path.split(/[\\/]/).pop() || path;
  return {
    path,
    summary: (tr: (key: string) => string) =>
      tr('schedule.missingFile').replace('{{name}}', () => name),
  };
}

export function SourceFailure({
  run,
  path,
  onRefresh,
}: {
  run: AutomationRun;
  path: string;
  onRefresh: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try {
      const result = await automationClient.runNow(run.automationId);
      if (!result) throw new Error();
      showToast(
        result.status === 'succeeded' ? 'success' : result.status === 'failed' ? 'error' : 'info',
        t('schedule.runStatus.' + result.status)
      );
      onRefresh();
    } catch {
      showToast('error', t('schedule.runNowFailed'));
    } finally {
      setBusy(false);
    }
  };
  async function copyPath() {
    try {
      await navigator.clipboard.writeText(path);
      showToast('info', t('schedule.copied'));
    } catch {
      showToast('error', t('schedule.copyError'));
    }
  }
  return (
    <>
      <div>
        {missingSource(run.error)?.summary(t)} · {t('schedule.restoreFile')}
      </div>
      <div className="my-2 flex items-center gap-2 text-text-primary">
        <code className="min-w-0 select-text break-all">{path}</code>
        <button className={pillSecondaryClass} onClick={() => void copyPath()}>
          {t('schedule.copyPath')}
        </button>
        <button disabled={busy} className={pillSecondaryClass} onClick={() => void retry()}>
          {t('schedule.retryRun')}
        </button>
      </div>
      <details className="select-text text-text-secondary">
        <summary className="cursor-pointer">{t('schedule.technical')}</summary>
        {run.error}
      </details>
    </>
  );
}

export function SessionReceipt({ id }: { id: string }) {
  const session = useAppStore((s) => s.sessions.find((item) => item.id === id));
  const messages = useAppStore((s) => s.sessionStates[id]?.messages);
  const { getSessionMessages, getSessionTraceSteps } = useIPC();
  const { t } = useTranslation();
  useEffect(() => {
    if (!session || messages?.length) return;
    let active = true;
    void getSessionMessages(id)
      .then((rows) => {
        const store = useAppStore.getState();
        if (active && rows?.length && !store.sessionStates[id]?.messages.length)
          store.setMessages(id, rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id, session, messages, getSessionMessages]);
  if (!session) return <span>{t('schedule.goneReceipt')}</span>;
  const answer = messages
    ?.slice()
    .reverse()
    .find((m) => m.role === 'assistant' && m.content.some((b) => b.type === 'text'))
    ?.content.find((b) => b.type === 'text');
  const open = () => {
    const store = useAppStore.getState();
    store.setShowSettings(false);
    store.setMainView('chat');
    store.setActiveSession(id);
    if (!store.sessionStates[id]?.traceSteps?.length)
      void getSessionTraceSteps(id)
        .then((rows) => store.setTraceSteps(id, rows || []))
        .catch(() => {});
  };
  return (
    <div className="flex flex-col items-start gap-1 whitespace-normal break-words py-1">
      <strong>{session.title}</strong>
      {answer?.type === 'text' && <span className="line-clamp-2">{answer.text.slice(0, 160)}</span>}
      <button onClick={open} className={pillSecondaryClass}>
        {t('schedule.openReceipt')}
      </button>
    </div>
  );
}
