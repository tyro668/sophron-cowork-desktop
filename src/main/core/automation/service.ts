import { coreContext } from '../context';
import { AutomationService } from '../../automation/automation-service';

export function requireAutomationService(): AutomationService {
  if (!coreContext.automationService) {
    throw new Error('Automation service not initialized');
  }
  return coreContext.automationService;
}

export function rescheduleAutomations(): void {
  coreContext.automationScheduler?.reschedule();
}
