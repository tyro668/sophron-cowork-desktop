import { resolveDesktopAuthOrigin, resolveAnalysisOrigin } from '../config/desktop-auth-config';
import { DesktopAuthService } from '../auth/desktop-auth-service';
import type { DatabaseInstance } from '../db/database';
import type { DataPipelineStore } from '../data/data-pipeline-store';
import type { DataCommandService } from '../data/data-command-service';
import type { DataPipelineLlmUsageRecorder } from '../data/data-pipeline-llm-usage-recorder';
import type { SessionManager } from '../session/session-manager';
import type { SkillsManager } from '../skills/skills-manager';
import type { PluginRuntimeService } from '../skills/plugin-runtime-service';
import type { MemoryService } from '../memory/memory-service';
import type { AutomationStore } from '../automation/automation-store';
import type { AutomationService } from '../automation/automation-service';
import type { AutomationScheduler } from '../automation/automation-scheduler';
import type { ScriptPackageService } from '../automation/script-packages/service';

export interface CoreContext {
  sessionManager: SessionManager | null;
  appDatabase: DatabaseInstance | null;
  skillsManager: SkillsManager | null;
  pluginRuntimeService: PluginRuntimeService | null;
  memoryService: MemoryService | null;
  automationStore: AutomationStore | null;
  automationService: AutomationService | null;
  automationScheduler: AutomationScheduler | null;
  scriptPackages: ScriptPackageService | null;
  dataPipelineStore: DataPipelineStore | null;
  dataCommandService: DataCommandService | null;
  recordDataPipelineLlmUsage: DataPipelineLlmUsageRecorder | undefined;
  currentWorkingDir: string | null;
}

export const coreContext: CoreContext = {
  sessionManager: null,
  appDatabase: null,
  skillsManager: null,
  pluginRuntimeService: null,
  memoryService: null,
  automationStore: null,
  automationService: null,
  automationScheduler: null,
  scriptPackages: null,
  dataPipelineStore: null,
  dataCommandService: null,
  recordDataPipelineLlmUsage: undefined,
  currentWorkingDir: null,
};

export const desktopAuthService = new DesktopAuthService(
  resolveDesktopAuthOrigin,
  resolveAnalysisOrigin
);
