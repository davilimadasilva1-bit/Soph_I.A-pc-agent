import { execFile, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import type {
  LocalLlmBackend,
  LocalLlmConfig,
  LocalLlmDiscoveredEngine,
  LocalLlmDiscoveredModel,
  LocalLlmPhase,
  LocalLlmStatus,
} from '../src/types.ts';
import { CONFIG_DIR, DEFAULT_WORKSPACE_ROOT } from './storage.ts';
import { loadVault, saveVault, type ApiKeyEntry } from './vaultStorage.ts';

const LOCAL_LLM_DIR = path.join(CONFIG_DIR, 'local-llm');
const ENGINE_DIR = path.join(LOCAL_LLM_DIR, 'engine');
const CONFIG_FILE = path.join(LOCAL_LLM_DIR, 'config.json');
const ENGINE_META_FILE = path.join(LOCAL_LLM_DIR, 'engine-meta.json');
const VAULT_ENTRY_ID = 'local-embedded-llm';
const MAX_LOGS = 40;

export const DEFAULT_LOCAL_LLM_CONFIG: LocalLlmConfig = {
  modelPath: '',
  enginePath: '',
  hfRepo: 'nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF:Q4_K_M',
  useHfFallback: false,
  modelAlias: 'nvidia/nemotron-3-nano-4b',
  port: 39281,
  ctxSize: 8192,
  gpuLayers: 99,
  backend: process.platform === 'win32' ? 'vulkan' : 'cpu',
  autoStart: false,
  activateInVault: true,
};

interface EngineMeta {
  version: string;
  backend: string;
  assetName: string;
  installedAt: string;
}

let phase: LocalLlmPhase = 'stopped';
let childProc: ChildProcess | null = null;
let runningPort: number | undefined;
let statusMessage: string | undefined;
let statusError: string | undefined;
let downloadBytes = 0;
let downloadTotalBytes: number | null = null;
let installPromise: Promise<LocalLlmStatus> | null = null;
let logRing: string[] = [];
let shuttingDownManually = false;

function pushLog(line: string): void {
  const clean = line.replace(/\r/g, '').trim();
  if (!clean) return;
  for (const part of clean.split('\n')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    logRing.push(trimmed.slice(0, 300));
    if (logRing.length > MAX_LOGS) {
      logRing = logRing.slice(logRing.length - MAX_LOGS);
    }
  }
}

function ensureDirs(): void {
  fs.mkdirSync(LOCAL_LLM_DIR, { recursive: true });
  fs.mkdirSync(ENGINE_DIR, { recursive: true });
}

export function loadLocalLlmConfig(): LocalLlmConfig {
  ensureDirs();
  try {
    if (!fs.existsSync(CONFIG_FILE)) {
      return { ...DEFAULT_LOCAL_LLM_CONFIG };
    }
    const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')) as Partial<LocalLlmConfig>;
    return normalizeConfig({ ...DEFAULT_LOCAL_LLM_CONFIG, ...parsed });
  } catch {
    return { ...DEFAULT_LOCAL_LLM_CONFIG };
  }
}

function normalizeConfig(input: Partial<LocalLlmConfig>): LocalLlmConfig {
  const backend: LocalLlmBackend =
    input.backend === 'cpu' || input.backend === 'vulkan'
      ? input.backend
      : DEFAULT_LOCAL_LLM_CONFIG.backend;
  const portRaw = Number(input.port);
  const port =
    Number.isFinite(portRaw) && portRaw >= 1024 && portRaw <= 65535
      ? Math.round(portRaw)
      : DEFAULT_LOCAL_LLM_CONFIG.port;
  const ctxRaw = Number(input.ctxSize);
  const ctxSize = Number.isFinite(ctxRaw)
    ? Math.max(512, Math.min(262144, Math.round(ctxRaw)))
    : DEFAULT_LOCAL_LLM_CONFIG.ctxSize;
  const nglRaw = Number(input.gpuLayers);
  const gpuLayers = Number.isFinite(nglRaw)
    ? Math.max(0, Math.min(999, Math.round(nglRaw)))
    : backend === 'cpu'
      ? 0
      : DEFAULT_LOCAL_LLM_CONFIG.gpuLayers;

  return {
    modelPath: String(input.modelPath ?? '').trim(),
    enginePath: String(input.enginePath ?? '').trim(),
    hfRepo: String(input.hfRepo || DEFAULT_LOCAL_LLM_CONFIG.hfRepo).trim(),
    useHfFallback: Boolean(input.useHfFallback),
    modelAlias: String(input.modelAlias || DEFAULT_LOCAL_LLM_CONFIG.modelAlias).trim(),
    port,
    ctxSize,
    gpuLayers,
    backend,
    autoStart: Boolean(input.autoStart),
    activateInVault: input.activateInVault !== false,
  };
}

export function saveLocalLlmConfig(patch: Partial<LocalLlmConfig>): LocalLlmConfig {
  ensureDirs();
  const current = loadLocalLlmConfig();
  const next = normalizeConfig({ ...current, ...patch });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function readEngineMeta(): EngineMeta | null {
  try {
    if (!fs.existsSync(ENGINE_META_FILE)) return null;
    return JSON.parse(fs.readFileSync(ENGINE_META_FILE, 'utf-8')) as EngineMeta;
  } catch {
    return null;
  }
}

function findFileRecursive(dir: string, targetNames: string[], maxDepth = 4): string | null {
  if (maxDepth < 0 || !fs.existsSync(dir)) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const lowerTargets = new Set(targetNames.map((n) => n.toLowerCase()));
  for (const entry of entries) {
    if (entry.isFile() && lowerTargets.has(entry.name.toLowerCase())) {
      return path.join(dir, entry.name);
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = findFileRecursive(path.join(dir, entry.name), targetNames, maxDepth - 1);
      if (found) return found;
    }
  }
  return null;
}

function findInSystemPath(binaryName: string): string | null {
  const pathEnv = process.env.PATH || '';
  const parts = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of parts) {
    const candidate = path.join(dir, binaryName);
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // skip inaccessible directory
    }
  }
  return null;
}

function getEngineBinaryNames(): string[] {
  return process.platform === 'win32' ? ['llama-server.exe'] : ['llama-server'];
}

export function findEngineBinary(): string | null {
  const cfg = loadLocalLlmConfig();
  if (cfg.enginePath) {
    try {
      if (fs.existsSync(cfg.enginePath) && fs.statSync(cfg.enginePath).isFile()) {
        return cfg.enginePath;
      }
    } catch {
      // fall through to embedded/PATH lookup
    }
  }
  const names = getEngineBinaryNames();
  const embedded = findFileRecursive(ENGINE_DIR, names, 4);
  if (embedded) return embedded;
  return findInSystemPath(names[0]);
}

function supportsCurrentPlatformDownload(): boolean {
  const p = process.platform;
  const a = process.arch;
  if (p === 'win32' && (a === 'x64' || a === 'arm64')) return true;
  if (p === 'linux' && a === 'x64') return true;
  if (p === 'darwin' && (a === 'arm64' || a === 'x64')) return true;
  return false;
}

export function getLocalLlmStatus(): LocalLlmStatus {
  const config = loadLocalLlmConfig();
  const binaryPath = findEngineBinary();
  const meta = readEngineMeta();
  const usingCustomEngine = Boolean(config.enginePath && binaryPath === config.enginePath);
  const downloadPercent =
    downloadTotalBytes && downloadTotalBytes > 0
      ? Math.min(100, Math.round((downloadBytes / downloadTotalBytes) * 100))
      : null;

  return {
    phase,
    config,
    engineInstalled: Boolean(binaryPath),
    engineBinaryPath: binaryPath || undefined,
    engineVersion: usingCustomEngine ? path.basename(binaryPath!) : meta?.version,
    engineBackend: usingCustomEngine
      ? 'arquivo local'
      : meta?.backend || (binaryPath && !meta ? 'sistema (PATH)' : undefined),
    runningPort,
    endpointUrl:
      runningPort && phase === 'running'
        ? `http://127.0.0.1:${runningPort}/v1/chat/completions`
        : undefined,
    pid: childProc?.pid,
    downloadBytes,
    downloadTotalBytes,
    downloadPercent,
    message: statusMessage,
    error: statusError,
    logs: [...logRing],
    platform: process.platform,
    arch: process.arch,
    supportsEngineDownload: supportsCurrentPlatformDownload(),
  };
}

function getCommonScanRoots(): Array<{ dir: string; source: string; depth: number }> {
  const home = os.homedir();
  return [
    { dir: DEFAULT_WORKSPACE_ROOT, source: 'Workspace', depth: 4 },
    { dir: path.join(home, 'Downloads'), source: 'Downloads', depth: 3 },
    { dir: path.join(home, 'Documents'), source: 'Documentos', depth: 4 },
    { dir: path.join(home, 'Documentos'), source: 'Documentos', depth: 4 },
    { dir: path.join(home, 'OneDrive', 'Documents'), source: 'Documentos', depth: 4 },
    { dir: path.join(home, 'OneDrive', 'Documentos'), source: 'Documentos', depth: 4 },
    { dir: path.join(home, 'Desktop'), source: 'Área de Trabalho', depth: 3 },
    { dir: path.join(home, 'OneDrive', 'Desktop'), source: 'Área de Trabalho', depth: 3 },
    { dir: path.join(home, 'Área de Trabalho'), source: 'Área de Trabalho', depth: 3 },
  ];
}

export function discoverLocalGgufModels(): LocalLlmDiscoveredModel[] {
  const home = os.homedir();
  const roots: Array<{ dir: string; source: string; depth: number }> = [
    ...getCommonScanRoots(),
    { dir: path.join(home, '.lmstudio', 'models'), source: 'LM Studio', depth: 5 },
    { dir: path.join(home, '.cache', 'lm-studio', 'models'), source: 'LM Studio', depth: 5 },
  ];

  const seen = new Set<string>();
  const found: LocalLlmDiscoveredModel[] = [];

  const scan = (dir: string, source: string, depth: number) => {
    if (depth < 0 || !fs.existsSync(dir)) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scan(full, source, depth - 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.gguf')) {
        const key = full.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        let sizeBytes = 0;
        try {
          sizeBytes = fs.statSync(full).size;
        } catch {
          // ignore
        }
        found.push({
          name: entry.name,
          path: full,
          sizeBytes,
          source,
          isNemotron: /nemotron/i.test(full),
        });
      }
    }
  };

  for (const r of roots) {
    scan(r.dir, r.source, r.depth);
  }

  found.sort((a, b) => {
    if (a.isNemotron !== b.isNemotron) return a.isNemotron ? -1 : 1;
    return b.sizeBytes - a.sizeBytes;
  });

  return found.slice(0, 60);
}

export function discoverLocalEngines(): LocalLlmDiscoveredEngine[] {
  const roots: Array<{ dir: string; source: string; depth: number }> = [
    ...getCommonScanRoots(),
    { dir: path.join(CONFIG_DIR, 'downloads'), source: 'soph_I.A', depth: 3 },
  ];

  const engineDirLower = path.resolve(ENGINE_DIR).toLowerCase();
  const seen = new Set<string>();
  const found: LocalLlmDiscoveredEngine[] = [];

  const scan = (dir: string, source: string, depth: number) => {
    if (depth < 0 || !fs.existsSync(dir)) return;
    if (path.resolve(dir).toLowerCase() === engineDirLower) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scan(full, source, depth - 1);
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        const isBinary =
          lower === 'llama-server.exe' || lower === 'llama-server';
        const isArchive =
          /llama.*\.(zip|tar\.gz|tgz)$/i.test(entry.name) &&
          !/^cudart-/i.test(entry.name);
        if (!isBinary && !isArchive) continue;

        const key = full.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        let sizeBytes = 0;
        try {
          sizeBytes = fs.statSync(full).size;
        } catch {
          // ignore
        }
        found.push({
          name: entry.name,
          path: full,
          kind: isBinary ? 'binary' : 'archive',
          sizeBytes,
          source,
        });
      }
    }
  };

  for (const r of roots) {
    scan(r.dir, r.source, r.depth);
  }

  found.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'binary' ? -1 : 1;
    return b.sizeBytes - a.sizeBytes;
  });

  return found.slice(0, 40);
}

export async function importLocalEngine(rawFilePath: string): Promise<LocalLlmStatus> {
  if (phase === 'installing_engine') {
    throw new Error('Aguarde a instalação atual do motor terminar.');
  }
  const trimmed = String(rawFilePath || '').trim();
  if (!trimmed) {
    throw new Error('Informe o caminho do arquivo do motor local.');
  }
  const resolved = path.resolve(trimmed);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`Arquivo não encontrado: ${resolved}`);
  }

  const baseName = path.basename(resolved);
  const lower = baseName.toLowerCase();
  const isArchive = /\.(zip|tar\.gz|tgz)$/i.test(lower);
  const isBinary = lower.endsWith('.exe') || lower === 'llama-server';

  if (!isArchive && !isBinary) {
    throw new Error(
      'Selecione o executável llama-server.exe (ou llama-server) ou um pacote .zip / .tar.gz / .tgz.'
    );
  }

  ensureDirs();
  if (childProc) {
    await stopLocalLlm();
  }

  if (isArchive) {
    phase = 'installing_engine';
    statusError = undefined;
    statusMessage = `Extraindo ${baseName}...`;
    downloadBytes = 0;
    downloadTotalBytes = null;
    logRing = [];
    pushLog(`Importando pacote local: ${resolved}`);

    try {
      await extractArchive(resolved, ENGINE_DIR);
      const foundBin = findFileRecursive(ENGINE_DIR, getEngineBinaryNames(), 4);
      if (!foundBin) {
        throw new Error(
          'O executável llama-server não foi encontrado dentro deste pacote.'
        );
      }
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(foundBin, 0o755);
        } catch {
          // ignore
        }
      }
      saveLocalLlmConfig({ enginePath: '' });
      const meta: EngineMeta = {
        version: baseName,
        backend: 'arquivo local',
        assetName: baseName,
        installedAt: new Date().toISOString(),
      };
      fs.writeFileSync(ENGINE_META_FILE, JSON.stringify(meta, null, 2), 'utf-8');

      phase = 'stopped';
      statusError = undefined;
      statusMessage = `Motor local importado (${baseName}).`;
      pushLog(statusMessage);
      return getLocalLlmStatus();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao extrair motor local.';
      phase = 'error';
      statusError = msg;
      statusMessage = undefined;
      pushLog(`Erro: ${msg}`);
      return getLocalLlmStatus();
    }
  }

  // Direct binary selection (llama-server.exe / llama-server)
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(resolved, 0o755);
    } catch {
      // ignore read-only permission error
    }
  }
  saveLocalLlmConfig({ enginePath: resolved });
  phase = 'stopped';
  statusError = undefined;
  statusMessage = `Motor local selecionado: ${baseName}`;
  pushLog(statusMessage);
  return getLocalLlmStatus();
}

interface GitHubAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

interface GitHubRelease {
  tag_name?: string;
  assets?: GitHubAsset[];
}

const FALLBACK_LLAMA_TAG = 'b13710';

function pickLlamaCppAsset(
  assets: GitHubAsset[],
  backend: LocalLlmBackend
): { asset: GitHubAsset; resolvedBackend: string } | null {
  const archives = assets.filter(
    (a) =>
      /\.(zip|tar\.gz|tgz)$/i.test(a.name) &&
      !/^cudart-/i.test(a.name) &&
      !/xcframework/i.test(a.name) &&
      !/-ui\./i.test(a.name)
  );
  const match = (re: RegExp) => archives.find((a) => re.test(a.name));

  if (process.platform === 'win32') {
    if (process.arch === 'arm64') {
      const a = match(/win-cpu-arm64\.zip$/i) || match(/win-.*arm64.*\.zip$/i);
      return a ? { asset: a, resolvedBackend: 'cpu' } : null;
    }
    if (backend === 'vulkan') {
      const vulkan = match(/win-vulkan-x64\.zip$/i);
      if (vulkan) return { asset: vulkan, resolvedBackend: 'vulkan' };
    }
    const cpu = match(/win-cpu-x64\.zip$/i);
    if (cpu) return { asset: cpu, resolvedBackend: 'cpu' };
    const fallbackWin = match(/win-.*x64.*\.zip$/i);
    return fallbackWin ? { asset: fallbackWin, resolvedBackend: 'auto' } : null;
  }

  if (process.platform === 'darwin') {
    const arm = process.arch === 'arm64';
    const a = arm
      ? match(/macos-arm64\.(zip|tar\.gz)$/i)
      : match(/macos-x64\.(zip|tar\.gz)$/i);
    return a ? { asset: a, resolvedBackend: arm ? 'metal' : 'cpu' } : null;
  }

  if (process.platform === 'linux') {
    if (backend === 'vulkan') {
      const vulkan = match(/ubuntu-vulkan-x64\.(zip|tar\.gz)$/i);
      if (vulkan) return { asset: vulkan, resolvedBackend: 'vulkan' };
    }
    const cpu =
      match(/ubuntu-x64\.(zip|tar\.gz)$/i) ||
      match(/linux-.*x64.*\.(zip|tar\.gz)$/i);
    return cpu ? { asset: cpu, resolvedBackend: 'cpu' } : null;
  }

  return null;
}

function buildDirectFallbackAsset(
  tag: string,
  backend: LocalLlmBackend
): { asset: GitHubAsset; resolvedBackend: string } | null {
  const base = `https://github.com/ggml-org/llama.cpp/releases/download/${tag}`;
  if (process.platform === 'win32') {
    if (process.arch === 'arm64') {
      const name = `llama-${tag}-bin-win-cpu-arm64.zip`;
      return { asset: { name, browser_download_url: `${base}/${name}` }, resolvedBackend: 'cpu' };
    }
    const resolvedBackend = backend === 'vulkan' ? 'vulkan' : 'cpu';
    const name = `llama-${tag}-bin-win-${resolvedBackend}-x64.zip`;
    return { asset: { name, browser_download_url: `${base}/${name}` }, resolvedBackend };
  }
  if (process.platform === 'darwin') {
    const archName = process.arch === 'arm64' ? 'arm64' : 'x64';
    const name = `llama-${tag}-bin-macos-${archName}.tar.gz`;
    return {
      asset: { name, browser_download_url: `${base}/${name}` },
      resolvedBackend: process.arch === 'arm64' ? 'metal' : 'cpu',
    };
  }
  if (process.platform === 'linux') {
    const isVulkan = backend === 'vulkan';
    const name = isVulkan
      ? `llama-${tag}-bin-ubuntu-vulkan-x64.tar.gz`
      : `llama-${tag}-bin-ubuntu-x64.tar.gz`;
    return {
      asset: { name, browser_download_url: `${base}/${name}` },
      resolvedBackend: isVulkan ? 'vulkan' : 'cpu',
    };
  }
  return null;
}

async function fetchTextWithTimeout(url: string, timeoutMs = 15000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 soph_I.A-local-llm',
        Accept: 'text/html,text/plain,*/*',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function resolveAssetsFromExpandedHtml(tag: string): Promise<GitHubAsset[]> {
  const html = await fetchTextWithTimeout(
    `https://github.com/ggml-org/llama.cpp/releases/expanded_assets/${encodeURIComponent(tag)}`,
    15000
  );
  const assets: GitHubAsset[] = [];
  const seen = new Set<string>();
  const re = /\/ggml-org\/llama\.cpp\/releases\/download\/([^"'\s<>]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const relPath = m[1];
    const url = `https://github.com/ggml-org/llama.cpp/releases/download/${relPath}`;
    if (seen.has(url)) continue;
    seen.add(url);
    const name = decodeURIComponent(relPath.split('/').pop() || '');
    if (name) {
      assets.push({ name, browser_download_url: url });
    }
  }
  return assets;
}

async function resolveLlamaCppRelease(
  backend: LocalLlmBackend
): Promise<{ tag: string; picked: { asset: GitHubAsset; resolvedBackend: string } }> {
  const candidateTags: string[] = [];

  // 1) Parse github.com/ggml-org/llama.cpp/releases HTML (bypasses api.github.com 403 rate limits)
  try {
    const html = await fetchTextWithTimeout(
      'https://github.com/ggml-org/llama.cpp/releases',
      15000
    );
    const tagSet = new Set<number>();
    const re = /\/ggml-org\/llama\.cpp\/releases\/tag\/b(\d+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) tagSet.add(n);
    }
    const sorted = Array.from(tagSet).sort((a, b) => b - a);
    for (const n of sorted.slice(0, 3)) {
      candidateTags.push(`b${n}`);
    }
  } catch (err) {
    pushLog(
      `Aviso: falha ao listar releases HTML (${err instanceof Error ? err.message : String(err)}).`
    );
  }

  // 2) Fallback: check pinned latest nightly-tag.txt pointer if available
  if (candidateTags.length === 0) {
    try {
      const latestHtml = await fetchTextWithTimeout(
        'https://github.com/ggml-org/llama.cpp/releases/latest',
        12000
      );
      const tagMatch = latestHtml.match(/\/releases\/download\/([^/]+)\/nightly-tag\.txt/);
      if (tagMatch?.[1]) {
        const ptr = (
          await fetchTextWithTimeout(
            `https://github.com/ggml-org/llama.cpp/releases/download/${tagMatch[1]}/nightly-tag.txt`,
            10000
          )
        ).trim();
        if (/^b\d+$/.test(ptr)) {
          candidateTags.push(ptr);
        }
      }
    } catch {
      // continue to verified fallback tag
    }
  }

  // 3) Guaranteed fallback to last verified build tag
  if (!candidateTags.includes(FALLBACK_LLAMA_TAG)) {
    candidateTags.push(FALLBACK_LLAMA_TAG);
  }

  // Inspect expanded_assets HTML for each candidate tag (no API quota!)
  for (const tag of candidateTags) {
    try {
      const assets = await resolveAssetsFromExpandedHtml(tag);
      const picked = pickLlamaCppAsset(assets, backend);
      if (picked) {
        return { tag, picked };
      }
    } catch {
      // try direct URL or next tag
    }
    const direct = buildDirectFallbackAsset(tag, backend);
    if (direct) {
      return { tag, picked: direct };
    }
  }

  throw new Error(
    `Nenhum binário pré-compilado encontrado para ${process.platform}/${process.arch}.`
  );
}

function execFileAsync(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => {
      if (stdout) pushLog(stdout);
      if (stderr) pushLog(stderr);
      if (err) {
        reject(new Error(stderr?.trim() || err.message));
        return;
      }
      resolve();
    });
  });
}

async function extractArchive(archivePath: string, destDir: string): Promise<void> {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });

  if (archivePath.toLowerCase().endsWith('.zip')) {
    if (process.platform === 'win32') {
      const psEsc = (s: string) => s.replace(/'/g, "''");
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -LiteralPath '${psEsc(archivePath)}' -DestinationPath '${psEsc(destDir)}' -Force`,
      ]);
      return;
    }
    await execFileAsync('unzip', ['-o', '-q', archivePath, '-d', destDir]);
    return;
  }

  await execFileAsync('tar', ['-xzf', archivePath, '-C', destDir]);
}

export async function installEmbeddedEngine(
  requestedBackend?: LocalLlmBackend
): Promise<LocalLlmStatus> {
  if (installPromise) return installPromise;

  installPromise = (async () => {
    ensureDirs();
    const cfg = loadLocalLlmConfig();
    const backend: LocalLlmBackend = requestedBackend || cfg.backend;
    if (requestedBackend) {
      saveLocalLlmConfig({
        backend: requestedBackend,
        ...(requestedBackend === 'cpu' ? { gpuLayers: 0 } : {}),
      });
    }

    phase = 'installing_engine';
    statusError = undefined;
    statusMessage = 'Localizando versão mais recente do llama-server...';
    downloadBytes = 0;
    downloadTotalBytes = null;
    logRing = [];

    const tmpArchive = path.join(LOCAL_LLM_DIR, 'engine-download.tmp');

    try {
      const { tag, picked } = await resolveLlamaCppRelease(backend);

      const ext = picked.asset.name.toLowerCase().endsWith('.zip') ? '.zip' : '.tar.gz';
      const archivePath = path.join(LOCAL_LLM_DIR, `llama-engine${ext}`);

      statusMessage = `Baixando ${picked.asset.name}...`;
      pushLog(`Baixando motor ${tag}: ${picked.asset.name}`);

      const dlRes = await fetch(picked.asset.browser_download_url, {
        headers: { 'User-Agent': 'Mozilla/5.0 soph_I.A-local-llm' },
        redirect: 'follow',
      });
      if (!dlRes.ok || !dlRes.body) {
        throw new Error(`Falha ao baixar motor (HTTP ${dlRes.status}).`);
      }

      const totalHeader = Number(dlRes.headers.get('content-length') || 0);
      downloadTotalBytes = totalHeader > 0 ? totalHeader : picked.asset.size || null;
      downloadBytes = 0;

      await new Promise<void>((resolve, reject) => {
        const out = fs.createWriteStream(tmpArchive);
        const nodeStream = Readable.fromWeb(
          dlRes.body as unknown as import('stream/web').ReadableStream<Uint8Array>
        );
        nodeStream.on('data', (chunk: Buffer) => {
          downloadBytes += chunk.length;
        });
        nodeStream.on('error', (err) => {
          out.destroy();
          reject(err);
        });
        out.on('error', reject);
        out.on('finish', () => resolve());
        nodeStream.pipe(out);
      });

      fs.renameSync(tmpArchive, archivePath);
      statusMessage = 'Extraindo motor embutido...';
      pushLog('Extraindo arquivos do motor...');

      if (childProc) {
        await stopLocalLlm();
      }

      await extractArchive(archivePath, ENGINE_DIR);
      try {
        fs.unlinkSync(archivePath);
      } catch {
        // ignore cleanup error
      }

      const foundBin = findFileRecursive(ENGINE_DIR, getEngineBinaryNames(), 4);
      if (!foundBin) {
        throw new Error('O executável llama-server não foi encontrado após a extração.');
      }

      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(foundBin, 0o755);
        } catch {
          // ignore
        }
      }

      saveLocalLlmConfig({ enginePath: '' });
      const meta: EngineMeta = {
        version: tag,
        backend: picked.resolvedBackend,
        assetName: picked.asset.name,
        installedAt: new Date().toISOString(),
      };
      fs.writeFileSync(ENGINE_META_FILE, JSON.stringify(meta, null, 2), 'utf-8');

      phase = 'stopped';
      statusMessage = `Motor instalado (${meta.version} · ${meta.backend}).`;
      statusError = undefined;
      pushLog(statusMessage);
      return getLocalLlmStatus();
    } catch (err: unknown) {
      try {
        if (fs.existsSync(tmpArchive)) fs.unlinkSync(tmpArchive);
      } catch {
        // ignore
      }
      const msg = err instanceof Error ? err.message : 'Erro ao instalar motor embutido.';
      phase = 'error';
      statusError = msg;
      statusMessage = undefined;
      pushLog(`Erro: ${msg}`);
      return getLocalLlmStatus();
    } finally {
      installPromise = null;
    }
  })();

  return installPromise;
}

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => {
      srv.close(() => resolve(true));
    });
  });
}

async function pickFreePort(preferred: number): Promise<number> {
  if (await isPortAvailable(preferred)) return preferred;
  for (let offset = 1; offset <= 20; offset += 1) {
    if (await isPortAvailable(preferred + offset)) return preferred + offset;
  }
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const chosen = typeof addr === 'object' && addr ? addr.port : preferred;
      srv.close(() => resolve(chosen));
    });
  });
}

async function waitForHealth(port: number, timeoutMs = 120000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!childProc || childProc.exitCode !== null) {
      throw new Error(
        logRing[logRing.length - 1] ||
          'O processo do modelo local encerrou antes de ficar pronto.'
      );
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) {
        return;
      }
    } catch {
      // still loading model weights
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  throw new Error('Tempo limite aguardando carregamento do modelo na memória.');
}

function ensureLocalVaultEntryActive(port: number, modelAlias: string): void {
  const endpointUrl = `http://127.0.0.1:${port}/v1/chat/completions`;
  const existing = loadVault();
  const prev = existing.find((e) => e.id === VAULT_ENTRY_ID);

  const entry: ApiKeyEntry = {
    id: VAULT_ENTRY_ID,
    keyName: 'Nemotron 3 Nano 4B (Local)',
    provider: 'custom',
    providerLabel: 'Motor Local (soph_I.A)',
    apiFormat: 'openai_compatible',
    endpointUrl,
    modelName: modelAlias || 'nvidia/nemotron-3-nano-4b',
    encryptedKey: '',
    maxOutputChars: prev?.maxOutputChars || 4000,
    maxContextMessages: prev?.maxContextMessages || 6,
    extraHeaders: '',
    isPrimary: true,
    updatedAt: new Date().toISOString(),
  };

  const withoutPrev = existing.filter((e) => e.id !== VAULT_ENTRY_ID);
  const updated = [
    entry,
    ...withoutPrev.map((e) => ({ ...e, isPrimary: false })),
  ];
  saveVault(updated);
}

export async function startLocalLlm(
  overridePatch?: Partial<LocalLlmConfig>
): Promise<LocalLlmStatus> {
  if (phase === 'installing_engine') {
    throw new Error('Aguarde a instalação do motor terminar antes de iniciar.');
  }
  if (phase === 'running' && childProc && childProc.exitCode === null) {
    return getLocalLlmStatus();
  }
  if (childProc) {
    await stopLocalLlm();
  }

  const config = overridePatch ? saveLocalLlmConfig(overridePatch) : loadLocalLlmConfig();
  const binPath = findEngineBinary();
  if (!binPath) {
    phase = 'error';
    statusError =
      'Motor embutido não instalado. Clique em "Baixar motor embutido" primeiro.';
    throw new Error(statusError);
  }

  if (!config.useHfFallback) {
    if (!config.modelPath) {
      phase = 'error';
      statusError =
        'Selecione o arquivo .gguf do Nemotron 3 Nano 4B ou ative o modo direto do Hugging Face.';
      throw new Error(statusError);
    }
    if (!fs.existsSync(config.modelPath)) {
      phase = 'error';
      statusError = `Arquivo do modelo não encontrado: ${config.modelPath}`;
      throw new Error(statusError);
    }
  } else if (!config.hfRepo) {
    phase = 'error';
    statusError = 'Informe o repositório GGUF do Hugging Face.';
    throw new Error(statusError);
  }

  const port = await pickFreePort(config.port);
  const gpuLayers = config.backend === 'cpu' ? 0 : config.gpuLayers;

  const cpuCount = Math.max(1, os.cpus().length);
  const optimalThreads =
    cpuCount <= 4 ? cpuCount : Math.min(8, Math.max(4, Math.ceil(cpuCount * 0.6)));

  const args: string[] = [];
  if (config.useHfFallback) {
    args.push('-hf', config.hfRepo);
  } else {
    args.push('-m', config.modelPath);
  }
  args.push(
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--alias',
    config.modelAlias || 'nvidia/nemotron-3-nano-4b',
    '-c',
    String(config.ctxSize),
    '-np',
    '1',
    '-t',
    String(optimalThreads),
    '-ngl',
    String(gpuLayers),
    '--jinja'
  );

  logRing = [];
  shuttingDownManually = false;
  phase = 'starting';
  statusError = undefined;
  statusMessage = config.useHfFallback
    ? `Carregando ${config.hfRepo} (pode baixar na primeira vez)...`
    : 'Carregando modelo local na memória...';
  runningPort = port;

  pushLog(`Iniciando motor local em 127.0.0.1:${port}`);

  try {
    const proc = spawn(binPath, args, {
      cwd: path.dirname(binPath),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
    });
    childProc = proc;

    proc.stdout?.on('data', (chunk: Buffer) => pushLog(chunk.toString('utf-8')));
    proc.stderr?.on('data', (chunk: Buffer) => pushLog(chunk.toString('utf-8')));

    proc.on('exit', (code, signal) => {
      const wasManual = shuttingDownManually;
      childProc = null;
      if (phase === 'running' || phase === 'starting') {
        if (wasManual) {
          phase = 'stopped';
          statusMessage = 'Motor local parado.';
          statusError = undefined;
        } else {
          phase = 'error';
          statusError = `Motor encerrado inesperadamente (código ${code ?? signal ?? 'desconhecido'}).`;
          statusMessage = undefined;
        }
        runningPort = undefined;
      }
    });

    proc.on('error', (err) => {
      childProc = null;
      phase = 'error';
      runningPort = undefined;
      statusError = `Falha ao executar motor local: ${err.message}`;
      statusMessage = undefined;
      pushLog(statusError);
    });

    await waitForHealth(port, config.useHfFallback ? 300000 : 120000);

    phase = 'running';
    statusError = undefined;
    statusMessage = `Rodando em 127.0.0.1:${port}`;
    pushLog(statusMessage);

    if (config.activateInVault) {
      ensureLocalVaultEntryActive(port, config.modelAlias);
    }

    return getLocalLlmStatus();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao iniciar motor local.';
    await stopLocalLlm();
    phase = 'error';
    statusError = msg;
    statusMessage = undefined;
    pushLog(`Erro: ${msg}`);
    return getLocalLlmStatus();
  }
}

export async function stopLocalLlm(): Promise<LocalLlmStatus> {
  shuttingDownManually = true;
  const proc = childProc;
  childProc = null;
  runningPort = undefined;

  if (proc && proc.exitCode === null) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
        done();
      }, 2500);
      proc.once('exit', () => {
        clearTimeout(timer);
        done();
      });
      try {
        proc.kill('SIGTERM');
      } catch {
        clearTimeout(timer);
        done();
      }
    });
  }

  if (phase !== 'installing_engine') {
    phase = 'stopped';
    statusMessage = 'Motor local parado.';
    statusError = undefined;
  }
  return getLocalLlmStatus();
}

export async function maybeAutoStartLocalLlm(): Promise<void> {
  try {
    const cfg = loadLocalLlmConfig();
    if (!cfg.autoStart) return;
    if (!findEngineBinary()) return;
    if (!cfg.useHfFallback && (!cfg.modelPath || !fs.existsSync(cfg.modelPath))) return;
    await startLocalLlm();
  } catch (err) {
    pushLog(
      `Auto-início ignorado: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
