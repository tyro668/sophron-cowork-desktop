import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (f: string) => fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');

describe('macOS and Windows/Linux sidebar titlebar integration', () => {
  const sidebar = read('src/renderer/components/Sidebar.tsx');
  const activityRail = read('src/renderer/components/sidebar/SidebarActivityRail.tsx');

  it('reserves the native traffic lights and places task controls above New task', () => {
    expect(activityRail).toContain('jade-rail flex w-20');
    expect(sidebar).toContain('mac-sidebar-titlebar-row');
    expect(sidebar).toContain('titlebar-no-drag jade-task-tools fixed left-[94px]');
    expect(sidebar).toContain('mac-task-toolbar-controls');
    expect(sidebar).toContain('mac-task-sidebar-toggle');
    expect(sidebar).toContain('mac-task-search-toggle');
    expect(sidebar).toContain('top-[15px]');
    expect(sidebar).toContain('<PanelLeftClose className="h-4 w-4" />');
    expect(sidebar).toContain('<PanelLeftOpen className="h-4 w-4" />');
  });

  it('keeps the activity rail free of internal bottom borders in its body', () => {
    expect(activityRail).toContain('data-testid="mac-sidebar-rail-drag-row"');
    expect(activityRail).toMatch(/titlebar-drag h-12 shrink-0 select-none/);
  });

  it('centers the traffic lights vertically in the 48px row', () => {
    expect(read('src/main/app/window.ts')).toContain('trafficLightPosition = { x: 16, y: 17 }');
  });

  it('portals the brand and keeps the Windows/Linux task controls below the titlebar', () => {
    expect(sidebar).toContain('win-task-sidebar-toggle');
    expect(sidebar).toContain('top-[79px]');
    expect(sidebar).toContain('win-task-search-toggle');
    expect(sidebar).toContain('createPortal(renderNonMacTitlebarContent(), titlebarBrandSlot)');
  });
});
