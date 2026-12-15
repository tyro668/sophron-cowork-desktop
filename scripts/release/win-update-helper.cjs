#!/usr/bin/env node

/**
 * Standalone Windows delta-update helper, launched with the bundled Node runtime.
 * It waits for the running app to quit, backs up the business files it replaces,
 * applies the staged files in place, rolls back on failure and relaunches the app.
 * Only Node built-ins are allowed here; it runs outside the packaged app.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

function safeJoin(root, relative) {
  if (
    typeof relative !== 'string' ||
    !relative ||
    relative.startsWith('/') ||
    relative.includes('\\') ||
    relative.includes('\0') ||
    /^[A-Za-z]:/.test(relative)
  ) {
    throw new Error('Invalid update path');
  }
  const base = path.resolve(root);
  const target = path.resolve(base, ...relative.split('/'));
  if (target === base || !target.startsWith(base + path.sep)) {
    throw new Error('Update path escapes its directory');
  }
  return target;
}

function digest(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForExit(pid, timeoutMs = 120000) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('Invalid parent process id');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') return;
      if (error.code !== 'EPERM') throw error;
    }
    await sleep(250);
  }
  throw new Error('Timed out waiting for the application to quit');
}

async function applyDeltaPlan(plan, log = () => undefined) {
  const targetRoot = path.resolve(plan.targetDir);
  const stagedRoot = path.resolve(plan.stagedDir);
  const backupRoot = path.resolve(plan.backupDir);
  await fsp.rm(backupRoot, { recursive: true, force: true });
  await fsp.mkdir(backupRoot, { recursive: true });
  const backups = [];
  try {
    // Verify every staged file and back up every target before replacing anything.
    for (const file of plan.files) {
      const staged = safeJoin(stagedRoot, file.path);
      const target = safeJoin(targetRoot, file.path);
      const data = await fsp.readFile(staged);
      if (data.length !== file.size || digest(data) !== file.sha256) {
        throw new Error(`Staged file checksum mismatch: ${file.path}`);
      }
      let existed = true;
      try {
        const info = await fsp.lstat(target);
        if (!info.isFile()) throw new Error(`Target is not a file: ${file.path}`);
        const backup = safeJoin(backupRoot, file.path);
        await fsp.mkdir(path.dirname(backup), { recursive: true });
        await fsp.copyFile(target, backup);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        existed = false;
      }
      backups.push({ target, backup: existed ? safeJoin(backupRoot, file.path) : null, existed });
    }
    for (const file of plan.files) {
      const staged = safeJoin(stagedRoot, file.path);
      const target = safeJoin(targetRoot, file.path);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.copyFile(staged, target);
      log(`replaced ${file.path}`);
    }
    return backups;
  } catch (error) {
    log(`apply failed: ${error.message}`);
    for (const item of backups.reverse()) {
      try {
        if (item.existed) await fsp.copyFile(item.backup, item.target);
        else await fsp.rm(item.target, { force: true });
      } catch (rollbackError) {
        log(`rollback failed: ${rollbackError.message}`);
      }
    }
    throw error;
  }
}

function relaunch(executable) {
  if (!executable || !fs.existsSync(executable)) throw new Error('Missing application executable');
  const child = spawn(executable, [], { detached: true, stdio: 'ignore' });
  child.unref();
}

async function main() {
  const planPath = process.argv[2];
  if (!planPath) throw new Error('Missing update plan');
  const plan = JSON.parse(await fsp.readFile(planPath, 'utf8'));
  const log = (message) => {
    try {
      fs.appendFileSync(plan.logPath, `[helper] ${new Date().toISOString()} ${message}\n`);
    } catch {
      // The log is diagnostic only; update errors are also handled by exit codes.
    }
  };
  try {
    await waitForExit(plan.parentPid);
    await applyDeltaPlan(plan, log);
    log(`applied ${plan.files.length} files`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    relaunch(plan.relaunch);
    log('relaunched');
    await fsp.rm(plan.backupDir, { recursive: true, force: true }).catch(() => undefined);
    await fsp.rm(plan.stagedDir, { recursive: true, force: true }).catch(() => undefined);
    process.exit(0);
  } catch (error) {
    log(`failed: ${error && error.stack ? error.stack : error}`);
    try {
      relaunch(plan.relaunch);
    } catch (relaunchError) {
      log(`relaunch failed: ${relaunchError.message}`);
    }
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { applyDeltaPlan, safeJoin, waitForExit };
