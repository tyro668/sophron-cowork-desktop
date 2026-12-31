import { coreContext } from '../../core/context';
import { shell } from 'electron';
import { countSkillInvocationsSince } from '../../skills/skill-usage';
import { routeEvent } from '../../core/events';
import { configStore } from '../../config/config-store';
import { handleIpc } from '../../ipc-handle';
import { logError } from '../../utils/logger';

export function registerSkillsIpc(): void {
  // Skills API handlers
  handleIpc('skills.getAll', async () => {
    try {
      if (!coreContext.skillsManager) {
        throw new Error('Skills manager is still starting');
      }
      return await coreContext.skillsManager.listSkills();
    } catch (error) {
      logError('[Skills] Error getting skills:', error);
      throw error;
    }
  });

  handleIpc('skills.getUsageCounts', async (_event, days?: number) => {
    const windowDays = typeof days === 'number' && days > 0 ? Math.min(days, 365) : 7;
    return countSkillInvocationsSince(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  });

  handleIpc('skills.install', async (_event, skillPath: string) => {
    try {
      if (!coreContext.skillsManager) {
        throw new Error('SkillsManager not initialized');
      }
      const skill = await coreContext.skillsManager.installSkill(skillPath);
      coreContext.sessionManager?.invalidateSkillsSetup();
      return { success: true, skill };
    } catch (error) {
      logError('[Skills] Error installing skill:', error);
      throw error;
    }
  });

  handleIpc('skills.installFromSkillHub', async (_event, slug: string) => {
    try {
      if (!coreContext.skillsManager) {
        throw new Error('SkillsManager not initialized');
      }
      const skill = await coreContext.skillsManager.installSkillHubSkill(slug);
      coreContext.sessionManager?.invalidateSkillsSetup();
      return { success: true, skill };
    } catch (error) {
      logError('[Skills] Error installing SkillHub skill:', error);
      throw error;
    }
  });

  handleIpc('skills.delete', async (_event, skillId: string) => {
    try {
      if (!coreContext.skillsManager) {
        throw new Error('SkillsManager not initialized');
      }
      await coreContext.skillsManager.uninstallSkill(skillId);
      coreContext.sessionManager?.invalidateSkillsSetup();
      return { success: true };
    } catch (error) {
      logError('[Skills] Error deleting skill:', error);
      throw error;
    }
  });

  handleIpc('skills.setEnabled', async (_event, skillId: string, enabled: boolean) => {
    try {
      if (!coreContext.skillsManager) {
        throw new Error('SkillsManager not initialized');
      }
      coreContext.skillsManager.setSkillEnabled(skillId, enabled);
      coreContext.sessionManager?.invalidateSkillsSetup();
      return { success: true };
    } catch (error) {
      logError('[Skills] Error toggling skill:', error);
      throw error;
    }
  });

  handleIpc('skills.validate', async (_event, skillPath: string) => {
    try {
      if (!coreContext.skillsManager) {
        return { valid: false, errors: ['SkillsManager not initialized'] };
      }
      const result = await coreContext.skillsManager.validateSkillFolder(skillPath);
      return result;
    } catch (error) {
      logError('[Skills] Error validating skill:', error);
      return { valid: false, errors: ['Validation failed'] };
    }
  });

  handleIpc('skills.getStoragePath', async () => {
    try {
      if (!coreContext.skillsManager) {
        return null;
      }
      return coreContext.skillsManager.getGlobalSkillsPath();
    } catch (error) {
      logError('[Skills] Error getting storage path:', error);
      return null;
    }
  });

  handleIpc('skills.setStoragePath', async (_event, targetPath: string, migrate = true) => {
    if (!coreContext.skillsManager) {
      throw new Error('SkillsManager not initialized');
    }
    const result = await coreContext.skillsManager.setGlobalSkillsPath(
      targetPath,
      migrate !== false
    );
    routeEvent({
      type: 'config.status',
      payload: {
        isConfigured: configStore.isConfigured(),
        config: configStore.getAll(),
      },
    });
    return { success: true, ...result };
  });

  handleIpc('skills.openStoragePath', async () => {
    if (!coreContext.skillsManager) {
      throw new Error('SkillsManager not initialized');
    }
    const storagePath = coreContext.skillsManager.getGlobalSkillsPath();
    const openResult = await shell.openPath(storagePath);
    if (openResult) {
      return { success: false, path: storagePath, error: openResult };
    }
    return { success: true, path: storagePath };
  });

  handleIpc('skills.openSkillPath', async (_event, skillId: string) => {
    if (!coreContext.skillsManager) {
      throw new Error('SkillsManager not initialized');
    }
    await coreContext.skillsManager.listSkills();
    const skillPath = coreContext.skillsManager.getSkillPath(skillId);
    if (!skillPath) {
      return { success: false, path: '', error: 'Skill path unavailable' };
    }
    const openResult = await shell.openPath(skillPath);
    if (openResult) {
      return { success: false, path: skillPath, error: openResult };
    }
    return { success: true, path: skillPath };
  });
}
