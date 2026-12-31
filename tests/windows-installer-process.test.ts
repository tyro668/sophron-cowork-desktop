import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('windows installer process handling', () => {
  it('only targets the current sophron app names', () => {
    const builderConfig = fs.readFileSync(
      path.resolve(process.cwd(), 'electron-builder.yml'),
      'utf8'
    );
    const installerInclude = fs.readFileSync(
      path.resolve(process.cwd(), 'resources/installer.nsh'),
      'utf8'
    );

    expect(builderConfig).toContain('include: installer.nsh');
    const targets = Array.from(
      installerInclude.matchAll(/\/IM\s+"([^"]+)"/gi),
      (match) => match[1]
    );
    expect(targets.sort()).toEqual(['sophron cowork.exe', '九思助理.exe']);
    expect(installerInclude).not.toContain('customUnInstallCheck');
  });

  it('closes long-lived resources during quit cleanup', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/main/app/lifecycle.ts'),
      'utf8'
    );

    expect(source).toContain('stopNavServer();');
    expect(source).toContain('await stopCore();');
    const core = fs.readFileSync(path.resolve(process.cwd(), 'src/main/core/stop.ts'), 'utf8');
    expect(core).toContain('closeDatabase();');
    expect(core).toContain('closeLogFile();');
    expect(core).toContain(
      "await withTimeout(remoteManager.stop(), 5000, 'Remote control shutdown');"
    );
    expect(core).toContain("await withTimeout(mcpManager.shutdown(), 5000, 'MCP shutdown');");
  });
});
