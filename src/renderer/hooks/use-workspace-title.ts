import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from 'react';

// The inactive workspaces stay mounted. A background render must never replace
// the title of the foreground page.
export const WorkspaceRoute = createContext('');
const labels = new Map<string, string>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function useWorkspaceTitle(title: string) {
  const route = useContext(WorkspaceRoute);
  useLayoutEffect(() => {
    if (!route) return;
    labels.set(route, title);
    listeners.forEach((fn) => fn());
    return () => {
      labels.delete(route);
      listeners.forEach((fn) => fn());
    };
  }, [route, title]);
}
export function useActiveWorkspaceTitle(route: string) {
  return useSyncExternalStore(subscribe, () => labels.get(route) ?? '');
}
