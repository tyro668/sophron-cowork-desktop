import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const appPath = path.resolve(process.cwd(), 'src/renderer/App.tsx');
const sidebarPath = path.resolve(process.cwd(), 'src/renderer/components/Sidebar.tsx');
const activityRailPath = path.resolve(
  process.cwd(),
  'src/renderer/components/sidebar/SidebarActivityRail.tsx'
);
const settingsPanelPath = path.resolve(process.cwd(), 'src/renderer/components/SettingsPanel.tsx');
const storeTypesPath = path.resolve(process.cwd(), 'src/renderer/store/types.ts');
const storeNavBridgePath = path.resolve(process.cwd(), 'src/renderer/store/nav-bridge.ts');
const dataViewPagePath = path.resolve(
  process.cwd(),
  'src/renderer/features/data/pages/DataViewPage.tsx'
);
const dataDashboardHookPath = path.resolve(
  process.cwd(),
  'src/renderer/features/data/hooks/use-data-dashboard.ts'
);
const tasksPanelPath = path.resolve(
  process.cwd(),
  'src/renderer/components/data-view/data-pipelines/PipelinesPanel.tsx'
);
const skillsViewPath = path.resolve(process.cwd(), 'src/renderer/components/SkillsView.tsx');
const zhPath = path.resolve(process.cwd(), 'src/shared/i18n/locales/zh.json');

describe('main workspace navigation', () => {
  it('routes main pages cleanly and hides the underlying workspace in settings', () => {
    const app = fs.readFileSync(appPath, 'utf8');

    expect(app).toContain('const mainView = useMainView();');
    expect(app).toContain("id: 'skills' as MainPanelRouteId");
    expect(app).toContain("id: 'data' as MainPanelRouteId");
    expect(app).toContain("id: 'automation' as MainPanelRouteId");
    expect(app).toContain('<SkillsView />');
    expect(app).toContain('<DataView />');
    expect(app).toContain("activeMainRouteId === 'chat'");
    expect(app).not.toContain("id: 'settings' as MainPanelRouteId");
    expect(app).toContain('hidden={showSettings}');
    expect(app).toContain('<SettingsPanel onClose={() => setShowSettings(false)} />');
  });

  it('keeps the source route mounted without its drag region under the script editor', () => {
    const app = fs.readFileSync(appPath, 'utf8');
    expect(app).toContain('!scriptEditor && activeMainRouteId === route.id');
    expect(app).toContain('app-main-panel titlebar-no-drag');
    expect(app).toContain('onClose={closeScriptEditor}');
  });

  it('shows a dedicated data placeholder instead of the new chat surface', () => {
    const source = fs.readFileSync(dataViewPagePath, 'utf8');
    const dashboardHook = fs.readFileSync(dataDashboardHookPath, 'utf8');
    const tasksPanel = fs.readFileSync(tasksPanelPath, 'utf8');

    expect(dashboardHook).toContain('dataClient.getDashboard');
    expect(tasksPanel).toContain("t('data.newPipeline')");
    expect(source).toContain("'data.tabs.pipelines'");
    expect(source).not.toContain('WelcomeView');
  });

  it('uses the reusable skills manager in both SkillsView and SettingsPanel', () => {
    const source = fs.readFileSync(skillsViewPath, 'utf8');
    const settingsPanelSource = fs.readFileSync(settingsPanelPath, 'utf8');

    expect(source).toContain("import { SettingsSkills } from './settings/SettingsSkills';");
    expect(source).toContain('<SettingsSkills isActive={true} />');
    expect(settingsPanelSource).toContain("id: 'skills', label: 'settings.skills'");
    expect(settingsPanelSource).toContain("<SettingsSkills isActive={activeTab === 'skills'} />");
  });

  it('exposes tasks, automation, and data in the narrow activity rail with personal settings at bottom', () => {
    const sidebarSource = fs.readFileSync(sidebarPath, 'utf8');
    const railSource = fs.readFileSync(activityRailPath, 'utf8');

    expect(railSource).toContain("t('mainNav.tasks')");
    expect(railSource).toContain("t('mainNav.automation')");
    expect(railSource).toContain("t('mainNav.data')");
    expect(railSource).toContain("t('sidebar.personalSettings')");
    expect(railSource).not.toContain("t('mainNav.skills')");
    expect(sidebarSource).toContain("setMainView('chat')");
    expect(sidebarSource).toContain("setMainView('automation')");
    expect(sidebarSource).toContain("setMainView('data')");
    expect(sidebarSource).toContain(
      'const isTaskPanelOpen = isTasksPageActive && !sidebarCollapsed;'
    );
  });

  it('stores the selected top-level view and supports nav-server page aliases', () => {
    const typesSource = fs.readFileSync(storeTypesPath, 'utf8');
    const navBridgeSource = fs.readFileSync(storeNavBridgePath, 'utf8');

    expect(typesSource).toContain(
      "export type MainView = 'chat' | 'data' | 'cloud-space' | 'skills' | 'automation';"
    );
    expect(navBridgeSource).toContain('__navigate');
  });

  it('defines localized main nav labels', () => {
    const zh = JSON.parse(fs.readFileSync(zhPath, 'utf8'));

    expect(zh.mainNav.tasks).toBe('任务');
    expect(zh.mainNav.data).toBe('数据');
    expect(zh.mainNav.skills).toBe('技能');
    expect(zh.mainNav.automation).toBe('自动化');
    expect(zh.sidebar.personalSettings).toBe('个人设置');
    expect(zh.data.newPipeline).toBe('新建数据加工');
    expect(zh.data.tabs.pipelines).toBe('数据加工');
  });
});
