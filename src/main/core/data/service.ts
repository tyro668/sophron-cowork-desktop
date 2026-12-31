import { coreContext } from '../context';

export function requireDataPipelineStore() {
  if (!coreContext.dataPipelineStore) throw new Error('Data pipeline store not initialized');
  return coreContext.dataPipelineStore;
}

export function requireDataCommandService() {
  if (!coreContext.dataCommandService || !coreContext.dataPipelineStore)
    throw new Error('Data command service not initialized');
  return coreContext.dataCommandService;
}
