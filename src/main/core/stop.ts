import { host } from '#sophorn-host';
import { abortAllAiRuns } from '../agent/ai-runs';
import { closeDatabase } from '../db/database';
import { stopLmbpGateway } from '../config/lmbp-gateway';
import { stopCloudDatasource } from './cloud-datasource/runtime';
import { closeSystemProxyDispatcher } from '../network/system-proxy';
import { remoteManager } from '../remote/remote-manager';
import { shutdownSandbox } from '../sandbox/sandbox-adapter';
import { SandboxSync } from '../sandbox/sandbox-sync';
import { log, logError, closeLogFile } from '../utils/logger';
import { coreContext } from './context';
import { backgroundRepairs } from '../automation/script-packages/background-repairs';

export function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
      timeoutMs
    );
  });

  return Promise.race([operation, timeoutPromise]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  }) as Promise<T>;
}

export async function stopCore(): Promise<void> {
  coreContext.automationScheduler?.stop();
  backgroundRepairs.stop();
  const aborted = abortAllAiRuns();
  if (aborted > 0) log(`[App] Aborted ${aborted} running AI generation(s)`);
  coreContext.skillsManager?.stopStorageMonitoring();

  if (host.interactive) await stopBackgroundServices();

  // Shutdown MCP servers
  try {
    const mcpManager = coreContext.sessionManager?.getMCPManager();
    if (mcpManager) {
      log('[App] Shutting down MCP servers...');
      await withTimeout(mcpManager.shutdown(), 5000, 'MCP shutdown');
      log('[App] MCP servers shutdown complete');
    }
  } catch (error) {
    logError('[App] Error shutting down MCP servers:', error);
  }

  // Drain queued memory ingestion so its job state stays consistent —
  // anything still pending after the deadline is replayed on next launch.
  try {
    await withTimeout(
      coreContext.memoryService?.drain() ?? Promise.resolve(),
      5000,
      'Memory drain'
    );
  } catch (error) {
    logError('[App] Error draining memory ingestion:', error);
  }

  closeCoreStorage();

  try {
    await withTimeout(closeSystemProxyDispatcher(), 3000, 'HTTP dispatcher shutdown');
  } catch (error) {
    logError('[App] Error closing HTTP dispatcher:', error);
  }

  closeLogFile();
}

function closeCoreStorage() {
  try {
    coreContext.dataPipelineStore?.close();
  } catch (error) {
    logError('[App] Error closing DuckDB data store:', error);
  } finally {
    coreContext.dataPipelineStore = null;
    coreContext.dataCommandService = null;
    coreContext.automationService = null;
    coreContext.sessionManager = null;
  }

  try {
    closeDatabase();
  } catch (error) {
    logError('[App] Error closing database:', error);
  } finally {
    coreContext.appDatabase = null;
  }
}

// The installer and dev host have distinct shutdown constraints. Neither should
// need to reach into a DB handle or know the order in which storage closes.
export async function stopForInstall() {
  coreContext.automationScheduler?.stop();
  await stopLmbpGateway().catch((error) => logError('[LMBP] Shutdown failed:', error));
  closeCoreStorage();
}

export function stopForDevRestart() {
  coreContext.automationScheduler?.stop();
  closeCoreStorage();
  void closeSystemProxyDispatcher().catch(() => {});
  closeLogFile();
}

async function stopBackgroundServices() {
  // 断开云数据源（本地宝）
  try {
    stopCloudDatasource();
  } catch (error) {
    logError('[App] Error stopping cloud connection:', error);
  }

  // 停止远程控制
  try {
    log('[App] Stopping remote control...');
    await withTimeout(remoteManager.stop(), 5000, 'Remote control shutdown');
    log('[App] Remote control stopped');
  } catch (error) {
    logError('[App] Error stopping remote control:', error);
  }
  await stopLmbpGateway().catch((error) => logError('[LMBP] Shutdown failed:', error));

  // Cleanup all sandbox sessions (sync changes back to host OS first)
  try {
    log('[App] Cleaning up all sandbox sessions...');

    // Cleanup WSL sessions
    await withTimeout(SandboxSync.cleanupAllSessions(), 30000, 'WSL session cleanup');

    // Cleanup Lima sessions
    const { LimaSync } = await import('../sandbox/lima-sync');
    await withTimeout(LimaSync.cleanupAllSessions(), 30000, 'Lima session cleanup');

    log('[App] Sandbox sessions cleanup complete');
  } catch (error) {
    logError('[App] Error cleaning up sandbox sessions:', error);
  }

  // Shutdown sandbox adapter
  try {
    await withTimeout(shutdownSandbox(), 8000, 'Sandbox shutdown');
    log('[App] Sandbox shutdown complete');
  } catch (error) {
    logError('[App] Error shutting down sandbox:', error);
  }
}
