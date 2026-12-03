/**
 * 设置 → 云空间：并列展示「分析空间」与「云数据源」两组连接配置。
 */
import { SettingsAnalysisSpace } from './SettingsAnalysisSpace';
import { SettingsCloudDatasource } from './SettingsCloudDatasource';

export function SettingsCloudSpace() {
  return (
    <div className="space-y-6" data-testid="settings-cloud-space">
      <SettingsAnalysisSpace />
      <SettingsCloudDatasource />
    </div>
  );
}
