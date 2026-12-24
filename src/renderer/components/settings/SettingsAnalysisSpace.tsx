/**
 * 设置 → 云空间 → 分析空间：配置服务地址与 API Key、测试连接、查看分析空间与断开连接。
 */
import { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Link, Cloud, KeyRound, Loader2, PlugZap, Unplug } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { configClient } from '../../features/config/api/config-client';
import { useAppStore } from '../../store';
import { showToast } from '../../utils/toast';
import type { PersonalAnalysisConfig } from '../../types';
import {
  EMPTY_PERSONAL_ANALYSIS_CONFIG,
  hasPersonalAnalysisConnection,
  getPersonalAnalysisErrorMessage,
  validatePersonalAnalysisConnection,
} from '../../../shared/personal-analysis';
import { Badge } from '../ui';
import {
  SettingsCardFooter,
  SettingsFlushButton,
  SettingsItemRow,
  SettingsSection,
} from './SettingsSectionPrimitives';

type PersonalAnalysisFormField = 'apiOrigin' | 'apiKey';

function maskKey(value: string) {
  if (!value) return '••••••••';
  if (value.length <= 6) return '••••••';
  return `${value.slice(0, 3)}••••${value.slice(-3)}`;
}

export function SettingsAnalysisSpace() {
  const { t } = useTranslation();
  const appConfig = useAppStore((s) => s.appConfig);
  const setAppConfig = useAppStore((s) => s.setAppConfig);
  const navigateToCloudSpace = useAppStore((s) => s.navigateToCloudSpace);
  const [form, setForm] = useState<PersonalAnalysisConfig>(EMPTY_PERSONAL_ANALYSIS_CONFIG);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const storedConnection = useMemo(
    () => appConfig?.personalAnalysis || EMPTY_PERSONAL_ANALYSIS_CONFIG,
    [appConfig?.personalAnalysis]
  );
  const isConnected = hasPersonalAnalysisConnection(storedConnection);
  const isBusy = isSaving || isTesting;

  useEffect(() => {
    setShowKey(false);
    setForm(storedConnection);
    setIsEditing(!hasPersonalAnalysisConnection(storedConnection));
  }, [storedConnection]);

  const updateField = (field: PersonalAnalysisFormField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const validateConnectionFields = (): Pick<
    PersonalAnalysisConfig,
    'apiOrigin' | 'apiKey'
  > | null => {
    const validation = validatePersonalAnalysisConnection(form, t);
    if (!validation.connection) {
      showToast('error', validation.error || t('analysisSpace.connectionFailed'));
      return null;
    }

    return validation.connection;
  };

  const handleTest = async () => {
    const connection = validateConnectionFields();
    if (!connection) return;
    setIsTesting(true);
    try {
      const result = await window.electronAPI.data.listCloudSpaces(connection);
      if (
        storedConnection.connectionStatus === 'disconnected' &&
        connection.apiOrigin === storedConnection.apiOrigin &&
        connection.apiKey === storedConnection.apiKey
      ) {
        const saved = await configClient.save({ personalAnalysis: connection });
        setAppConfig(saved.config);
      }
      showToast('success', t('analysisSpace.testSuccess', { count: result.spaces.length }));
    } catch (testError) {
      showToast('error', getPersonalAnalysisErrorMessage(testError, t));
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async () => {
    const connection = validateConnectionFields();
    if (!connection) return;
    setIsSaving(true);
    try {
      const result = await configClient.save({ personalAnalysis: connection });
      setAppConfig(result.config);
      setForm(result.config.personalAnalysis || connection);
      setIsEditing(false);
      showToast('success', t('personalAnalysis.saveSuccess'));
    } catch (saveError) {
      showToast('error', getPersonalAnalysisErrorMessage(saveError, t));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisconnect = async () => {
    setIsSaving(true);
    try {
      const result = await configClient.save({
        personalAnalysis: EMPTY_PERSONAL_ANALYSIS_CONFIG,
      });
      setAppConfig(result.config);
      setForm(EMPTY_PERSONAL_ANALYSIS_CONFIG);
      setIsEditing(true);
      showToast('success', t('analysisSpace.disconnected'));
    } catch (disconnectError) {
      showToast('error', getPersonalAnalysisErrorMessage(disconnectError, t));
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setShowKey(false);
    setForm(storedConnection);
    setIsEditing(false);
  };

  return (
    <SettingsSection
      data-testid="settings-analysis-space"
      icon={<Cloud />}
      title={t('settings.analysisSpace')}
      action={
        <Badge tone={isConnected ? 'success' : 'default'} data-testid="analysis-space-status">
          {isConnected ? t('analysisSpace.apiConnected') : t('analysisSpace.apiDisconnected')}
        </Badge>
      }
      footer={
        <SettingsCardFooter>
          {isEditing ? (
            <>
              {isConnected && (
                <SettingsFlushButton disabled={isBusy} onClick={handleCancelEdit}>
                  {t('common.cancel')}
                </SettingsFlushButton>
              )}
              <SettingsFlushButton disabled={isBusy} onClick={() => void handleTest()}>
                {isTesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlugZap className="h-3.5 w-3.5" />
                )}
                {t('analysisSpace.testConnection')}
              </SettingsFlushButton>
              <SettingsFlushButton
                variant="primary"
                disabled={isBusy}
                onClick={() => void handleSave()}
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                {t('analysisSpace.connect')}
              </SettingsFlushButton>
            </>
          ) : (
            <>
              <SettingsFlushButton disabled={isBusy} onClick={() => void handleTest()}>
                {isTesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlugZap className="h-3.5 w-3.5" />
                )}
                {t('analysisSpace.testConnection')}
              </SettingsFlushButton>
              <SettingsFlushButton disabled={isBusy} onClick={() => setIsEditing(true)}>
                <KeyRound className="h-3.5 w-3.5" />
                {t('analysisSpace.changeConnection')}
              </SettingsFlushButton>
              <SettingsFlushButton
                variant="accent"
                disabled={isBusy}
                onClick={() => navigateToCloudSpace('analysis_space')}
              >
                <Cloud className="h-3.5 w-3.5" />
                {t('analysisSpace.viewAnalysisSpace')}
              </SettingsFlushButton>
              <SettingsFlushButton
                variant="danger"
                disabled={isBusy}
                onClick={() => void handleDisconnect()}
              >
                <Unplug className="h-3.5 w-3.5" />
                {t('analysisSpace.disconnect')}
              </SettingsFlushButton>
            </>
          )}
        </SettingsCardFooter>
      }
    >
      <SettingsItemRow
        valueClassName="ps-suffix"
        label={t('personalAnalysis.apiOrigin')}
        htmlFor={isEditing ? 'analysis-space-api-origin' : undefined}
      >
        {isEditing && <Link size={16} />}
        {isEditing ? (
          <input
            id="analysis-space-api-origin"
            type="text"
            disabled={isBusy}
            value={form.apiOrigin}
            onChange={(event) => updateField('apiOrigin', event.target.value)}
            placeholder={t('personalAnalysis.apiOriginPlaceholder')}
            className="font-mono text-text-primary placeholder:font-sans placeholder:text-text-muted focus:bg-surface-hover/40 focus:outline-none"
          />
        ) : (
          <span className="ui-flush-text truncate font-mono text-text-primary">
            {storedConnection.apiOrigin}
          </span>
        )}
      </SettingsItemRow>

      <SettingsItemRow
        valueClassName="ps-suffix"
        label={t('personalAnalysis.apiKey')}
        htmlFor={isEditing ? 'analysis-space-api-key' : undefined}
      >
        {isEditing ? (
          <input
            id="analysis-space-api-key"
            type={showKey ? 'text' : 'password'}
            disabled={isBusy}
            value={form.apiKey}
            onChange={(event) => updateField('apiKey', event.target.value)}
            placeholder={t('personalAnalysis.apiKeyPlaceholder')}
            className="font-mono text-text-primary placeholder:font-sans placeholder:text-text-muted focus:bg-surface-hover/40 focus:outline-none"
          />
        ) : (
          <span className="ui-flush-text font-mono text-text-primary">
            {maskKey(storedConnection.apiKey)}
          </span>
        )}
        {isEditing && (
          <button
            className="grid h-9 w-9 place-items-center"
            type="button"
            onClick={() => setShowKey(!showKey)}
            aria-label={showKey ? t('api.hideApiKey') : t('api.showApiKey')}
          >
            {showKey ? <Eye size={16} /> : <EyeOff size={16} />}
          </button>
        )}
      </SettingsItemRow>
    </SettingsSection>
  );
}
