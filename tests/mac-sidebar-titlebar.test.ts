import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (f: string) => fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');

describe('macOS and Windows/Linux sidebar titlebar integration', () => {
  const sidebar = read('src/renderer/components/Sidebar.tsx');
  const activityRail = read('src/renderer/components/sidebar/SidebarActivityRail.tsx');

  it('renders a unified 48px macOS top bar with equal visual spacing and portaled no-drag controls', () => {
    expect(activityRail).toContain("isMac ? 'w-[5rem]' : 'w-14'");
    expect(activityRail).toContain('border-r border-border-muted');
    expect(sidebar).toContain('data-testid="mac-sidebar-titlebar-row"');
    expect(sidebar).not.toContain('absolute left-0 right-0 top-0 z-20 flex h-12');
    expect(sidebar).toContain('data-testid="mac-task-toolbar-controls"');
    expect(sidebar).toContain('data-testid="mac-task-sidebar-toggle"');
    expect(sidebar).toContain('data-testid="mac-task-search-toggle"');
    expect(sidebar).toContain(
      'titlebar-no-drag fixed left-[90px] top-[10px] z-30 flex items-center gap-2'
    );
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

  it('portals brand + Windows/Linux pane toggle + search button into the titlebar slot on non-macOS', () => {
    expect(sidebar).toContain('data-testid="win-task-sidebar-toggle"');
    expect(sidebar).toContain('data-testid="win-task-search-toggle"');
    expect(sidebar).toContain('createPortal(renderNonMacTitlebarContent(), titlebarBrandSlot)');
  });
});
