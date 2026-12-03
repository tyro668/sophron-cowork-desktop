/**
 * 设置 → 云空间 → 分析空间：配置服务地址与 API Key、测试连接、查看分析空间与断开连接。
 */
import { useEffect, useMemo, useState } from 'react';
import { Cloud, KeyRound, Loader2, PlugZap, Unplug } from 'lucide-react';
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
import { Badge, Button, Input } from '../ui';
import {
  SettingsCardFooter,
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
  const [isEditing, setIsEditing] = useState(false);

  const storedConnection = useMemo(
    () => appConfig?.personalAnalysis || EMPTY_PERSONAL_ANALYSIS_CONFIG,
    [appConfig?.personalAnalysis]
  );
  const isConnected = hasPersonalAnalysisConnection(storedConnection);
  const isBusy = isSaving || isTesting;

  useEffect(() => {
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
    setForm(storedConnection);
    setIsEditing(false);
  };

  return (
    <div data-testid="settings-analysis-space">
      <SettingsSection
        title={t('settings.analysisSpace')}
        action={
          <Badge tone={isConnected ? 'success' : 'default'} data-testid="analysis-space-status">
            {isConnected ? t('analysisSpace.connected') : t('analysisSpace.notConnected')}
          </Badge>
        }
      >
        <SettingsItemRow
          label={t('personalAnalysis.apiOrigin')}
          htmlFor={isEditing ? 'analysis-space-api-origin' : undefined}
        >
          {isEditing ? (
            <Input
              id="analysis-space-api-origin"
              type="text"
              value={form.apiOrigin}
              onChange={(event) => updateField('apiOrigin', event.target.value)}
              placeholder={t('personalAnalysis.apiOriginPlaceholder')}
              className="w-full font-mono text-[12.5px] sm:w-80"
            />
          ) : (
            <span className="max-w-[320px] truncate font-mono text-[12.5px] text-text-primary">
              {storedConnection.apiOrigin}
            </span>
          )}
        </SettingsItemRow>

        <SettingsItemRow
          label={t('personalAnalysis.apiKey')}
          htmlFor={isEditing ? 'analysis-space-api-key' : undefined}
        >
          {isEditing ? (
            <Input
              id="analysis-space-api-key"
              type="password"
              value={form.apiKey}
              onChange={(event) => updateField('apiKey', event.target.value)}
              placeholder={t('personalAnalysis.apiKeyPlaceholder')}
              className="w-full font-mono text-[12.5px] sm:w-80"
            />
          ) : (
            <span className="font-mono text-[12.5px] text-text-primary">
              {maskKey(storedConnection.apiKey)}
            </span>
          )}
        </SettingsItemRow>

        <SettingsCardFooter>
          {isEditing ? (
            <>
              {isConnected && (
                <Button variant="ghost" size="sm" disabled={isBusy} onClick={handleCancelEdit}>
                  {t('common.cancel')}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => void handleTest()}
              >
                {isTesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlugZap className="h-3.5 w-3.5" />
                )}
                {t('analysisSpace.testConnection')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={isBusy}
                onClick={() => void handleSave()}
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                {t('analysisSpace.connect')}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => void handleTest()}
              >
                {isTesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlugZap className="h-3.5 w-3.5" />
                )}
                {t('analysisSpace.testConnection')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => setIsEditing(true)}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {t('analysisSpace.changeConnection')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => navigateToCloudSpace('analysis_space')}
              >
                <Cloud className="h-3.5 w-3.5" />
                {t('analysisSpace.viewAnalysisSpace')}
              </Button>
              <Button
                variant="danger-outline"
                size="sm"
                disabled={isBusy}
                onClick={() => void handleDisconnect()}
              >
                <Unplug className="h-3.5 w-3.5" />
                {t('analysisSpace.disconnect')}
              </Button>
            </>
          )}
        </SettingsCardFooter>
      </SettingsSection>
    </div>
  );
}
