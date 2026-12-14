import { AutomationWorkspace } from '../features/automation/ui/AutomationWorkspace';

export function AutomationView({ isActive }: { isActive: boolean }) {
  return <AutomationWorkspace isActive={isActive} />;
}
