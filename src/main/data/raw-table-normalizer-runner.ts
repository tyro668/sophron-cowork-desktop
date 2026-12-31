import { host } from '#sophorn-host';
import * as fs from 'fs';
import * as os from 'os';
import { runProcess } from '../automation/script-packages/process';
import { buildExecEnv } from '../exec-guard/env';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'path';
import type {
  DataRawTableNormalizerArtifactVersion,
  DataNormalizerDependencyPrepareConfig,
  DataNormalizerRuntime,
} from '../../shared/contracts';
import {
  parseRawTableNormalizerManifest,
  type RawTableNormalizerManifest,
} from '../../shared/raw-table-normalizer/manifest';

export interface RunRawTableNormalizerProjectInput {
  version: DataRawTableNormalizerArtifactVersion;
  context: Record<string, unknown>;
  prepareDependencies?: boolean;
  timeoutMs?: number;
  projectRoot?: string;
  workspaceRoot?: string;
  /** Strategy secrets, injected as environment variables (redacted from output). */
  secrets?: Record<string, string>;
}

export interface RunRawTableNormalizerProjectResult {
  workDir: string;
  projectDir: string;
  cleanupWorkDir: boolean;
  outputDir: string;
  manifestPath: string;
  manifest: RawTableNormalizerManifest;
  stdout: string;
  stderr: string;
  steps: RawTableNormalizerRunStep[];
  durationMs: number;
}

export interface RawTableNormalizerRunStep {
  command: string[];
  cwd: string;
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
}

export async function runRawTableNormalizerProject(
  input: RunRawTableNormalizerProjectInput
): Promise<RunRawTableNormalizerProjectResult> {
  const workDirState = createNormalizerWorkDir(input);
  const projectDir = workDirState.projectDir;
  const workDir = workDirState.runDir;
  const outputDir = join(workDir, 'output');
  const contextPath = join(workDir, 'context.json');
  const manifestPath = join(workDir, 'manifest.json');
  const startedAt = Date.now();
  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  try {
    writeProjectFiles(projectDir, input.version.files);
    fs.writeFileSync(contextPath, JSON.stringify(input.context, null, 2), 'utf8');

    const shouldPrepareDependencies = shouldPrepareNormalizerDependencies(input.version, input);
    const variables = createCommandVariables({
      projectDir,
      workDir: projectDir,
      runDir: workDir,
      outputDir,
      contextPath,
      manifestPath,
      runtime: input.version.runtime,
      dependencyPrepare: input.version.dependencyPrepare,
      usePreparedRuntime: shouldPrepareDependencies,
    });
    let stdout = '';
    let stderr = '';
    const steps: RawTableNormalizerRunStep[] = [];
    // Sandbox: the project / run / output folders read-write, the input source read-only.
    const exec = {
      timeoutMs: input.timeoutMs,
      secrets: input.secrets ?? {},
      sandbox: {
        writable: [projectDir, workDir, outputDir],
        readable: contextPaths(input.context),
      },
    };
    if (shouldPrepareDependencies && input.version.dependencyPrepare) {
      for (const step of input.version.dependencyPrepare.steps) {
        const command = interpolateCommand(step.command, variables);
        const cwd = resolveProjectCwd(projectDir, step.cwd);
        const result = await runCommand(command, cwd, exec);
        steps.push({ command, cwd, ...result });
        stdout += result.stdout;
        stderr += result.stderr;
      }
    }

    const entrypointCommand = interpolateCommand(input.version.entrypoint.command, variables);
    const entrypointCwd = resolveProjectCwd(projectDir, input.version.entrypoint.cwd);
    const entrypointResult = await runCommand(entrypointCommand, entrypointCwd, exec);
    steps.push({ command: entrypointCommand, cwd: entrypointCwd, ...entrypointResult });
    stdout += entrypointResult.stdout;
    stderr += entrypointResult.stderr;

    if (!fs.existsSync(manifestPath)) {
      throw new Error('Normalizer did not write a manifest file');
    }
    const manifest = parseRawTableNormalizerManifest(
      JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    );
    const outputPath = resolveManifestOutputPath(outputDir, manifest.output);
    if (!fs.existsSync(outputPath)) {
      throw new Error(`Normalizer output file does not exist: ${basename(outputPath)}`);
    }

    return {
      workDir,
      projectDir,
      cleanupWorkDir: workDirState.cleanupWorkDir,
      outputDir,
      manifestPath,
      manifest: {
        ...manifest,
        output: outputPath,
      },
      stdout,
      stderr,
      steps,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    cleanupNormalizerWorkDir(workDirState);
    throw error;
  }
}

function shouldPrepareNormalizerDependencies(
  version: DataRawTableNormalizerArtifactVersion,
  input: RunRawTableNormalizerProjectInput
): boolean {
  if (input.prepareDependencies !== true || !version.dependencyPrepare) return false;
  if (version.runtime.language !== 'python') return true;
  return hasInstallablePythonRequirements(version);
}

function hasInstallablePythonRequirements(version: DataRawTableNormalizerArtifactVersion): boolean {
  const requirementFiles = new Set(version.dependencyPrepare?.lockFiles ?? ['requirements.lock']);
  const files = version.files.filter((file) => requirementFiles.has(file.path));
  if (files.length === 0) return false;
  return files.some((file) =>
    file.content.split(/\r?\n/).some((line) => {
      const trimmed = line.trim();
      return trimmed.length > 0 && !trimmed.startsWith('#');
    })
  );
}

function cleanupNormalizerWorkDir(workDirState: NormalizerWorkDirState): void {
  if (workDirState.cleanupProjectDir) {
    fs.rmSync(workDirState.projectDir, { recursive: true, force: true });
  } else if (workDirState.cleanupWorkDir) {
    fs.rmSync(workDirState.runDir, { recursive: true, force: true });
  }
}

interface NormalizerWorkDirState {
  projectDir: string;
  runDir: string;
  cleanupProjectDir: boolean;
  cleanupWorkDir: boolean;
}

function createNormalizerWorkDir(input: RunRawTableNormalizerProjectInput): NormalizerWorkDirState {
  if (input.projectRoot) {
    const projectDir = input.projectRoot;
    const runDir = input.workspaceRoot
      ? createVersionRunDir(input.workspaceRoot, input.version)
      : fs.mkdtempSync(join(os.tmpdir(), 'sophron-normalizer-run-'));
    return {
      projectDir,
      runDir,
      cleanupProjectDir: false,
      cleanupWorkDir: !input.workspaceRoot,
    };
  }

  if (!input.workspaceRoot) {
    const projectDir = fs.mkdtempSync(join(os.tmpdir(), 'sophron-normalizer-'));
    return {
      projectDir,
      runDir: projectDir,
      cleanupProjectDir: true,
      cleanupWorkDir: true,
    };
  }

  const projectDir = createVersionRunDir(input.workspaceRoot, input.version);
  return {
    projectDir,
    runDir: projectDir,
    cleanupProjectDir: false,
    cleanupWorkDir: false,
  };
}

function createVersionRunDir(
  workspaceRoot: string,
  version: DataRawTableNormalizerArtifactVersion
): string {
  const versionRoot = join(
    workspaceRoot,
    sanitizePathSegment(version.artifactId),
    sanitizePathSegment(version.id)
  );
  fs.mkdirSync(versionRoot, { recursive: true });
  return fs.mkdtempSync(join(versionRoot, `${Date.now()}-`));
}

function writeProjectFiles(workDir: string, files: DataRawTableNormalizerArtifactVersion['files']) {
  for (const file of files) {
    const targetPath = resolveSafeProjectPath(workDir, file.path);
    fs.mkdirSync(dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, file.content, 'utf8');
  }
}

function resolveSafeProjectPath(workDir: string, filePath: string): string {
  if (isAbsolute(filePath)) {
    throw new Error(`Normalizer project file path must be relative: ${filePath}`);
  }
  const resolved = resolve(workDir, filePath);
  if (
    !resolved.startsWith(`${resolve(workDir)}${pathSeparator()}`) &&
    resolved !== resolve(workDir)
  ) {
    throw new Error(`Normalizer project file escapes project root: ${filePath}`);
  }
  return resolved;
}

function resolveProjectCwd(workDir: string, cwd: string | undefined): string {
  return cwd ? resolveSafeProjectPath(workDir, cwd) : workDir;
}

function resolveManifestOutputPath(outputDir: string, output: string): string {
  const resolved = isAbsolute(output) ? resolve(output) : resolve(outputDir, output);
  const root = resolve(outputDir);
  if (!resolved.startsWith(`${root}${pathSeparator()}`) && resolved !== root) {
    throw new Error('Normalizer manifest output must stay inside the output directory');
  }
  return resolved;
}

function createCommandVariables(input: {
  projectDir: string;
  workDir: string;
  runDir: string;
  outputDir: string;
  contextPath: string;
  manifestPath: string;
  runtime: DataNormalizerRuntime;
  dependencyPrepare?: DataNormalizerDependencyPrepareConfig;
  usePreparedRuntime: boolean;
}): Record<string, string> {
  const runtime = input.runtime.executable ?? input.runtime.language;
  const envDir = join(input.projectDir, '.normalizer-env');
  const envPython =
    process.platform === 'win32'
      ? join(envDir, 'Scripts', 'python.exe')
      : join(envDir, 'bin', 'python');
  const preparedRuntime = input.usePreparedRuntime
    ? (normalizePreparedRuntime(input.dependencyPrepare?.preparedRuntime, envPython) ?? runtime)
    : runtime;
  return {
    runtime,
    preparedRuntime,
    projectDir: input.projectDir,
    runDir: input.runDir,
    envDir,
    envPython,
    context: input.contextPath,
    manifest: input.manifestPath,
    outputDir: input.outputDir,
  };
}

function normalizePreparedRuntime(
  value: string | undefined,
  envPython: string
): string | undefined {
  if (!value) return undefined;
  return value.replace(/\$\{envPython\}/g, envPython);
}

function interpolateCommand(command: string[], variables: Record<string, string>): string[] {
  return command.map((part) =>
    part.replace(/\$\{([A-Za-z0-9_]+)\}/g, (_match, name: string) => variables[name] ?? '')
  );
}

interface ExecOptions {
  timeoutMs?: number;
  secrets: Record<string, string>;
  sandbox: { writable: string[]; readable: string[] };
}

async function runCommand(
  command: string[],
  cwd: string,
  exec: ExecOptions
): Promise<{ stdout: string; stderr: string; exitCode: number; durationMs: number }> {
  if (command.length === 0 || !command[0]) {
    throw new Error('Normalizer command is empty');
  }
  const timeoutMs = exec.timeoutMs ?? 120_000;
  const startedAt = Date.now();
  // Shared executor: allowlisted env, OS sandbox, process-tree kill, capped + redacted output.
  const result = await runProcess(command[0], command.slice(1), {
    cwd,
    timeoutMs,
    env: createNormalizerCommandEnv(exec.secrets),
    sandbox: exec.sandbox,
    redact: Object.values(exec.secrets),
  });
  if (result.timedOut) throw new Error(`Normalizer command timed out after ${timeoutMs}ms`);
  if (result.code !== 0) {
    throw new Error(
      `Normalizer command failed with exit code ${result.code ?? 1}: ${result.stderr || command.join(' ')}`
    );
  }
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: 0,
    durationMs: Date.now() - startedAt,
  };
}

/** Absolute paths in the run context (the input source, prepared copies) the code may read. */
export function contextPaths(context: unknown, out: Set<string> = new Set(), depth = 0): string[] {
  if (depth > 6 || out.size > 64) return [...out];
  if (typeof context === 'string') {
    if (isAbsolute(context) && context.length > 1 && fs.existsSync(context)) {
      const resolved = resolve(context);
      if (resolved !== resolve(os.homedir()) && resolved !== '/') out.add(resolved);
    }
  } else if (Array.isArray(context)) {
    for (const item of context) contextPaths(item, out, depth + 1);
  } else if (context && typeof context === 'object') {
    for (const value of Object.values(context)) contextPaths(value, out, depth + 1);
  }
  return [...out];
}

function createNormalizerCommandEnv(secrets: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = buildExecEnv({ ...secrets, PYTHONIOENCODING: 'utf-8' });
  const bundledBinDirs = resolveBundledRuntimeBinDirs();
  if (bundledBinDirs.length === 0) return env;

  const currentPath = env.PATH || '';
  const existingPaths = currentPath.split(delimiter).filter((part) => part.trim().length > 0);
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const entry of [...bundledBinDirs, ...existingPaths]) {
    const key = process.platform === 'win32' ? entry.toLowerCase() : entry;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
  }
  env.PATH = merged.join(delimiter);
  return env;
}

export function resolveNormalizerPythonExecutable(): string {
  const configured = process.env.SOPHRON_PYTHON_PATH?.trim();
  if (configured && fs.existsSync(configured)) return configured;
  for (const binDir of resolveBundledRuntimeBinDirs()) {
    const candidate = join(binDir, process.platform === 'win32' ? 'python.exe' : 'python3');
    if (fs.existsSync(candidate)) return candidate;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

function resolveBundledRuntimeBinDirs(): string[] {
  const candidates: Array<string | null> = [];
  const resourcesPath = host.resources;
  if (resourcesPath) {
    candidates.push(resolveBundledNodeBinDir(join(resourcesPath, 'node')));
    candidates.push(resolveBundledPythonBinDir(join(resourcesPath, 'python')));
  }

  for (const projectRoot of resolveProjectRootCandidates()) {
    const platformArch = resolveBundledRuntimePlatformArch();
    candidates.push(resolveBundledNodeBinDir(join(projectRoot, 'resources', 'node', platformArch)));
    candidates.push(
      resolveBundledPythonBinDir(join(projectRoot, 'resources', 'python', platformArch))
    );
  }

  const seen = new Set<string>();
  return candidates.flatMap((candidate) => {
    if (!candidate || seen.has(candidate)) return [];
    seen.add(candidate);
    return [candidate];
  });
}

function resolveBundledNodeBinDir(nodeRoot: string): string | null {
  const binDir = process.platform === 'win32' ? nodeRoot : join(nodeRoot, 'bin');
  const nodePath = join(binDir, process.platform === 'win32' ? 'node.exe' : 'node');
  return fs.existsSync(nodePath) ? binDir : null;
}

function resolveBundledPythonBinDir(pythonRoot: string): string | null {
  const binDir = process.platform === 'win32' ? pythonRoot : join(pythonRoot, 'bin');
  const pythonPath = join(binDir, process.platform === 'win32' ? 'python.exe' : 'python3');
  return fs.existsSync(pythonPath) ? binDir : null;
}

function resolveBundledRuntimePlatformArch(): string {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  if (process.platform === 'win32') return `win32-${arch}`;
  if (process.platform === 'darwin') return `darwin-${arch}`;
  return `linux-${arch}`;
}

function resolveProjectRootCandidates(): string[] {
  const candidates = [
    process.cwd(),
    resolve(__dirname, '..', '..'),
    resolve(__dirname, '..', '..', '..'),
  ];
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (seen.has(candidate)) return false;
    seen.add(candidate);
    return true;
  });
}

function pathSeparator(): string {
  return process.platform === 'win32' ? '\\' : '/';
}

function sanitizePathSegment(value: string): string {
  const sanitized = value.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 96);
  return sanitized || 'unknown';
}
