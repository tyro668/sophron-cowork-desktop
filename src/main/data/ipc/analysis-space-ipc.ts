import { dialog } from 'electron';
import { appContext } from '../../app/context';
import { cloudSaveOptions, saveNewCloudDownload } from '../cloud-download';
import type {
  SaveCloudResourceInput,
  SaveCloudResourceResult,
  CreateCloudResourceInput,
  ImportCloudTableInput,
  ListCloudDriveFilesInput,
  ListCloudProjectsInput,
  ListCloudSpacesInput,
  ListCloudTablesInput,
  PreviewCloudDriveFileInput,
  PreviewCloudTableInput,
  RefreshCloudRawTableInput,
  SearchCloudTablesInput,
  UploadDataTableToCloudInput,
} from '../../../shared/contracts';
import type { DataIpcContext } from './types';
import { handleIpc } from '../../ipc-handle';

export function registerAnalysisSpaceIpc({
  requireDataCommandService,
  logError,
}: DataIpcContext): void {
  handleIpc('data.listCloudSpaces', async (_event, payload?: ListCloudSpacesInput) => {
    try {
      return await requireDataCommandService().listCloudSpaces(payload ?? {});
    } catch (error) {
      logError('[Data] Error listing cloud spaces:', error);
      throw error;
    }
  });

  handleIpc('data.listCloudProjects', async (_event, payload: ListCloudProjectsInput) => {
    try {
      return await requireDataCommandService().listCloudProjects(payload);
    } catch (error) {
      logError('[Data] Error listing cloud projects:', error);
      throw error;
    }
  });

  handleIpc('data.listCloudTables', async (_event, payload: ListCloudTablesInput) => {
    try {
      return await requireDataCommandService().listCloudTables(payload);
    } catch (error) {
      logError('[Data] Error listing cloud tables:', error);
      throw error;
    }
  });

  handleIpc('data.searchCloudTables', async (_event, payload: SearchCloudTablesInput) => {
    try {
      return await requireDataCommandService().searchCloudTables(payload);
    } catch (error) {
      logError('[Data] Error searching cloud tables:', error);
      throw error;
    }
  });

  handleIpc('data.previewCloudTable', async (_event, payload: PreviewCloudTableInput) => {
    try {
      return await requireDataCommandService().previewCloudTable(payload);
    } catch (error) {
      logError('[Data] Error previewing cloud table:', error);
      throw error;
    }
  });

  handleIpc('data.importCloudRawTable', async (_event, payload: ImportCloudTableInput) => {
    try {
      return await requireDataCommandService().importCloudRawTable(payload);
    } catch (error) {
      logError('[Data] Error importing cloud table:', error);
      throw error;
    }
  });

  handleIpc('data.refreshCloudRawTable', async (_event, payload: RefreshCloudRawTableInput) => {
    try {
      return await requireDataCommandService().refreshCloudRawTable(payload);
    } catch (error) {
      logError('[Data] Error refreshing cloud input table:', error);
      throw error;
    }
  });

  handleIpc('data.uploadDataTableToCloud', async (_event, payload: UploadDataTableToCloudInput) => {
    try {
      return await requireDataCommandService().uploadDataTableToCloud(payload);
    } catch (error) {
      logError('[Data] Error uploading data table to cloud:', error);
      throw error;
    }
  });

  handleIpc('data.listCloudDriveFiles', async (_event, payload: ListCloudDriveFilesInput) => {
    try {
      return await requireDataCommandService().listCloudDriveFiles(payload);
    } catch (error) {
      logError('[Data] Error listing cloud drive files:', error);
      throw error;
    }
  });

  handleIpc(
    'data.saveCloudResource',
    async (_event, payload: SaveCloudResourceInput): Promise<SaveCloudResourceResult> => {
      const parent = appContext.mainWindow;
      if (!parent) throw new Error('Main window is not available');
      const options = cloudSaveOptions(payload);
      const choice = await dialog.showSaveDialog(parent, options);
      if (choice.canceled || !choice.filePath) return { canceled: true };
      return saveNewCloudDownload(choice.filePath, options.filters[0].extensions[0], () =>
        requireDataCommandService().downloadCloudResource(payload)
      );
    }
  );

  handleIpc('data.createCloudResource', (_event, payload: CreateCloudResourceInput) =>
    requireDataCommandService().createCloudResource(payload)
  );

  handleIpc('data.previewCloudDriveFile', async (_event, payload: PreviewCloudDriveFileInput) => {
    try {
      return await requireDataCommandService().previewCloudDriveFile(payload);
    } catch (error) {
      logError('[Data] Error previewing cloud drive file:', error);
      throw error;
    }
  });
}
