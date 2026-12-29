import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const sidebarPath = path.resolve(process.cwd(), 'src/renderer/components/Sidebar.tsx');
const sidebarStoragePath = path.resolve(
  process.cwd(),
  'src/renderer/components/sidebar/sidebar-storage.ts'
);
const activityRailPath = path.resolve(
  process.cwd(),
  'src/renderer/components/sidebar/SidebarActivityRail.tsx'
);

describe('Sidebar project UI hierarchy', () => {
  it('renders projects as collapsible rows with indented tasks', () => {
    const source = fs.readFileSync(sidebarPath, 'utf8');
    const storageSource = fs.readFileSync(sidebarStoragePath, 'utf8');

    expect(storageSource).toContain('SIDEBAR_PROJECT_EXPANSION_STORAGE_KEY');
    expect(source).toContain('aria-expanded={isProjectExpanded}');
    expect(source).toContain('expandedProjectKeys.has(group.key)');
    expect(source).not.toContain('ml-6 space-y-0.5 pl-2');
    expect(source).not.toContain('border-l border-border-subtle/70');
  });

  it('renders the project section title as static text with inline batch-manage action', () => {
    const source = fs.readFileSync(sidebarPath, 'utf8');

    expect(source).toContain("t('sidebar.projectsTitle')");
    expect(source).toContain('text-sm font-semibold leading-5 text-text-muted');
    expect(source).toContain('flex h-7 mt-2 items-center justify-between pl-3.5 pr-2.5');
    expect(source).not.toContain("isMac ? 'mb-2 px-3'");
    expect(source).not.toContain(
      '<ListChecks className="h-4 w-4 flex-shrink-0" />\n          <span>{t(\'mainNav.tasks\')}</span>'
    );
  });

  it('keeps project rows compact', () => {
    const source = fs.readFileSync(sidebarPath, 'utf8');

    expect(source).not.toContain("isMac ? 'space-y-1'");
    expect(source).not.toContain('<div className="space-y-3">');
  });

  it('uses one project icon slot for expanded and collapsed states', () => {
    const source = fs.readFileSync(sidebarPath, 'utf8');

    expect(source).toContain(
      '<FolderOpen className="size-[18px] flex-shrink-0 text-text-secondary" />'
    );
    expect(source).toContain(
      '<Folder className="size-[18px] flex-shrink-0 text-text-secondary" />'
    );
    expect(source).not.toContain(
      '<ChevronDown className="h-3.5 w-3.5 flex-shrink-0 text-text-muted" />'
    );
  });

  it('does not render the actual workspace path in the project header', () => {
    const source = fs.readFileSync(sidebarPath, 'utf8');

    expect(source).not.toContain('group.path ||');
    expect(source).not.toContain("t('sidebar.noWorkspacePath')");
    expect(source).not.toContain("t('sidebar.projectTaskCount'");
  });

  it('keeps the project list blank without an inline empty-state card when empty', () => {
    const source = fs.readFileSync(sidebarPath, 'utf8');

    expect(source).not.toContain("t('jade.none')");
    expect(source).not.toContain("t('jade.organize')");
    expect(source).not.toContain('jiusi:create-project');
  });
});

describe('Sidebar Codex activity rail + task panel (no horizontal dividers)', () => {
  const src = fs.readFileSync(sidebarPath, 'utf8');
  const railSrc = fs.readFileSync(activityRailPath, 'utf8');

  it('separates narrow vertical rail and task panel cleanly without horizontal row dividers', () => {
    expect(src).toContain('className="mx-3.5 mt-1.5 flex h-11 items-center"');
    expect(src).not.toContain("className={'border-b border-border-subtle bg-surface'}");
    expect(src).not.toContain("'flex h-12 items-stretch border-b border-border-subtle'");
    expect(railSrc).toContain('jade-rail flex w-20');
    expect(src).toContain('w-[18rem] shrink-0 flex-col border-r border-border-muted');
    expect(railSrc).not.toMatch(/(?:^|\s)border-b(?:\s|$)/);
  });
});
