import { appContext } from '../app/context';
import {
  notifyAutomationRunFinished,
  notifyConversationCompleted,
  notifyDataPipelineCompleted,
} from '../app/notifications';
import { subscribe } from '../core/outputs';

export function attachDesktopOutputs() {
  return subscribe((event) => {
    switch (event.type) {
      case 'session.completed':
        return notifyConversationCompleted(event.payload);
      case 'automation.completed':
        return notifyAutomationRunFinished(event.payload.automation, event.payload.run);
      case 'pipeline.completed':
        return notifyDataPipelineCompleted(event.payload);
      case 'server-event':
      case 'cloudDatasource.state': {
        const window = appContext.mainWindow;
        if (window && !window.isDestroyed()) window.webContents.send(event.type, event.payload);
      }
    }
  });
}
