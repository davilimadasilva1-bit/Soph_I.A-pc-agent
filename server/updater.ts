import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { UpdateStatus } from '../src/types.ts';
import { CONFIG_DIR, appendAuditLog, ensureInitialized } from './storage.ts';
import { recordErrorLog } from './errorLog.ts';

const UPDATE_CONFIG_FILE = path.join(CONFIG_DIR, 'update-config.json');
const UPDATES_DIR = path.join(CONFIG_DIR, 'updates');

interface UpdateConfigFile {
  repo: string;
  updatedAt: string;
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
  content_type?: string;
}

interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  html_url?: string;
  body?: string;
  published_at?: string;
  prerelease?: boolean;
  draft?: boolean;
  assets?: GitHubReleaseAsset[];
}

function readCurrentAppVersion(): string {
  const envVer = (process.env.SOPH_APP_VERSION || '').trim().replace(/^v/i, '');
  if (envVer) {
    return envVer;
  }

  const candidates = [
    path.resolve(process.cwd(), 'package.json'),
    path.resolve(path.dirname(process.execPath), 'resources', 'app', 'package.json'),
    path.resolve(path.dirname(process.execPath), 'resources', 'app.asar', 'package.json'),
    path.resolve(path.dirname(process.argv[1] || ''), '..', 'package.json'),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const pkg = JSON.parse(fs.readFileSync(file, 'utf-8')) as { version?: string };
        if (typeof pkg.version === 'string' && pkg.version.trim()) {
          return pkg.version.trim().replace(/^v/i, '');
        }
      }
    } catch {
      // try next candidate
    }
  }
  return '1.0.0';
}

export function parseGitHubRepo(raw: string): string {
  const input = (raw || '').trim();
  if (!input) {
    throw new Error('Informe o link ou repositório do GitHub (ex: usuario/soph_I.A).');
  }

  const segmentRegex = /^[A-Za-z0-9._-]+$/;

  if (/^https?:\/\//i.test(input)) {
    let parsed: URL;
    try {
      parsed = new URL(input);
    } catch {
      throw new Error('Link do GitHub inválido.');
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') {
      throw new Error('Use um link válido do GitHub (https://github.com/usuario/repositorio).');
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('O link precisa incluir usuário e repositório (ex: https://github.com/usuario/soph_I.A).');
    }
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!segmentRegex.test(owner) || !segmentRegex.test(repo) || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
      throw new Error('Nome de usuário ou repositório do GitHub inválido.');
    }
    return `${owner}/${repo}`;
  }

  const cleaned = input.replace(/^github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('Formato inválido. Use usuario/repositorio ou https://github.com/usuario/repositorio.');
  }
  const owner = parts[0];
  const repo = parts[1];
  if (!segmentRegex.test(owner) || !segmentRegex.test(repo) || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    throw new Error('Nome de usuário ou repositório do GitHub inválido.');
  }
  return `${owner}/${repo}`;
}

function isAllowedGitHubHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'api.github.com' ||
    host === 'github.com' ||
    host === 'www.github.com' ||
    host === 'objects.githubusercontent.com' ||
    host === 'release-assets.githubusercontent.com' ||
    host.endsWith('.githubusercontent.com')
  );
}

function assertSafeGitHubUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL de atualização inválida.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Apenas downloads HTTPS oficiais do GitHub são permitidos.');
  }
  if (!isAllowedGitHubHost(parsed.hostname)) {
    throw new Error(`Host não autorizado para atualização: ${parsed.hostname}`);
  }
  return parsed;
}

async function fetchGitHubWithSafeRedirects(
  startUrl: string,
  headers: Record<string, string>,
  timeoutMs?: number,
  maxHops = 5
): Promise<Response> {
  let currentUrl = assertSafeGitHubUrl(startUrl).toString();
  for (let hop = 0; hop <= maxHops; hop += 1) {
    const controller = timeoutMs ? new AbortController() : null;
    const timer =
      controller && timeoutMs
        ? setTimeout(() => controller.abort(new Error('Tempo limite ao acessar o GitHub.')), timeoutMs)
        : null;
    let res: Response;
    try {
      res = await fetch(currentUrl, {
        headers,
        redirect: 'manual',
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (err) {
      if (timer) clearTimeout(timer);
      if (controller?.signal.aborted) {
        throw new Error('Tempo limite ao acessar o GitHub. Verifique sua conexão com a internet.');
      }
      throw err;
    }
    if (timer) clearTimeout(timer);

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      try {
        await res.body?.cancel();
      } catch {
        // ignore cancel failure
      }
      if (!location) {
        throw new Error('Redirecionamento inválido do GitHub.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      assertSafeGitHubUrl(nextUrl);
      currentUrl = nextUrl;
      continue;
    }
    return res;
  }
  throw new Error('Excesso de redirecionamentos ao acessar o GitHub.');
}

const DEFAULT_GITHUB_REPO = 'davilimadasilva1-bit/Soph_I.A-pc-agent';

function loadConfiguredRepo(): string {
  ensureInitialized();
  try {
    if (fs.existsSync(UPDATE_CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(UPDATE_CONFIG_FILE, 'utf-8')) as Partial<UpdateConfigFile>;
      if (raw.repo && raw.repo.trim()) {
        return parseGitHubRepo(raw.repo);
      }
    }
  } catch {
    // ignore corrupt config
  }
  const envRepo = (process.env.SOPHIA_GITHUB_REPO || '').trim();
  if (envRepo) {
    try {
      return parseGitHubRepo(envRepo);
    } catch {
      return DEFAULT_GITHUB_REPO;
    }
  }
  return DEFAULT_GITHUB_REPO;
}

export function saveUpdateRepo(rawRepo: string): string {
  ensureInitialized();
  const normalized = parseGitHubRepo(rawRepo);
  const data: UpdateConfigFile = {
    repo: normalized,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(UPDATE_CONFIG_FILE, JSON.stringify(data, null, 2), 'utf-8');
  state = {
    ...state,
    repo: normalized,
    repoUrl: `https://github.com/${normalized}`,
    releasesUrl: `https://github.com/${normalized}/releases/latest`,
    error: undefined,
  };
  return normalized;
}

function parseSemver(ver: string): { nums: number[]; prerelease: string } {
  const clean = (ver || '').trim().replace(/^v/i, '');
  const [core, pre = ''] = clean.split('-', 2);
  const nums = core
    .split('.')
    .map((n) => parseInt(n.replace(/[^0-9]/g, ''), 10))
    .map((n) => (Number.isFinite(n) ? n : 0));
  while (nums.length < 3) nums.push(0);
  return { nums, prerelease: pre };
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  const len = Math.max(a.nums.length, b.nums.length);
  for (let i = 0; i < len; i += 1) {
    const av = a.nums[i] ?? 0;
    const bv = b.nums[i] ?? 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  if (b.prerelease && !a.prerelease) return true;
  if (a.prerelease && !b.prerelease) return false;
  return a.prerelease > b.prerelease;
}

function sanitizeAssetName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || 'soph_I.A-update.exe';
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.+/g, '.').trim();
  const safe = cleaned.replace(/^\.+/, '') || 'soph_I.A-update.exe';
  return safe.slice(0, 140);
}

function pickBestExeAsset(assets: GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  const exeAssets = assets.filter((a) => {
    const name = (a.name || '').toLowerCase();
    const url = (a.browser_download_url || '').toLowerCase();
    return Boolean(a.browser_download_url && (name.endsWith('.exe') || url.endsWith('.exe')));
  });
  if (exeAssets.length === 0) return null;

  // Prefer the standard NSIS installer over portable build
  const nsis = exeAssets.find((a) => !(a.name || '').toLowerCase().includes('portable'));
  return nsis || exeAssets[0];
}

function buildInitialState(): UpdateStatus {
  const repo = loadConfiguredRepo();
  return {
    phase: 'idle',
    currentVersion: readCurrentAppVersion(),
    repo,
    repoUrl: repo ? `https://github.com/${repo}` : '',
    releasesUrl: repo ? `https://github.com/${repo}/releases/latest` : '',
    platform: process.platform,
    hasUpdate: false,
    bytesDownloaded: 0,
    totalBytes: null,
    percent: null,
  };
}

let state: UpdateStatus = buildInitialState();
let downloadInFlight = false;

export function getUpdateStatus(): UpdateStatus {
  const repo = loadConfiguredRepo();
  return {
    ...state,
    currentVersion: readCurrentAppVersion(),
    repo,
    repoUrl: repo ? `https://github.com/${repo}` : '',
    releasesUrl: repo ? `https://github.com/${repo}/releases/latest` : '',
    platform: process.platform,
  };
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  const repo = loadConfiguredRepo();
  const currentVersion = readCurrentAppVersion();

  if (!repo) {
    state = {
      phase: 'unconfigured',
      currentVersion,
      repo: '',
      repoUrl: '',
      releasesUrl: '',
      platform: process.platform,
      hasUpdate: false,
      bytesDownloaded: 0,
      totalBytes: null,
      percent: null,
    };
    return { ...state };
  }

  state = {
    ...state,
    phase: 'checking',
    currentVersion,
    repo,
    repoUrl: `https://github.com/${repo}`,
    releasesUrl: `https://github.com/${repo}/releases/latest`,
    error: undefined,
    message: undefined,
  };

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'soph_I.A-Updater/1.0',
  };

  try {
    let res = await fetchGitHubWithSafeRedirects(
      `https://api.github.com/repos/${repo}/releases/latest`,
      headers,
      15000
    );

    let release: GitHubReleasePayload | null = null;
    if (res.status === 404) {
      // Fallback: check if there are pre-releases or drafts/latest list entry
      res = await fetchGitHubWithSafeRedirects(
        `https://api.github.com/repos/${repo}/releases?per_page=1`,
        headers,
        15000
      );
      if (res.ok) {
        const list = (await res.json()) as GitHubReleasePayload[];
        if (Array.isArray(list) && list.length > 0) {
          release = list[0];
        }
      } else if (res.status === 404) {
        throw new Error(`Repositório "${repo}" não encontrado ou é privado no GitHub.`);
      } else {
        throw new Error(`Erro HTTP ${res.status} ao consultar releases do GitHub.`);
      }
    } else if (!res.ok) {
      if (res.status === 403) {
        throw new Error('Limite temporário de consultas da API do GitHub atingido. Tente novamente em alguns minutos.');
      }
      throw new Error(`Erro HTTP ${res.status} ao verificar atualizações no GitHub.`);
    } else {
      release = (await res.json()) as GitHubReleasePayload;
    }

    if (!release || !release.tag_name) {
      state = {
        ...state,
        phase: 'up_to_date',
        hasUpdate: false,
        latestVersion: currentVersion,
        checkedAt: new Date().toISOString(),
        message: 'Nenhuma release publicada foi encontrada neste repositório ainda.',
      };
      return { ...state };
    }

    const latestVersion = release.tag_name.trim().replace(/^v/i, '');
    const hasUpdate = isNewerVersion(latestVersion, currentVersion);
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const chosenAsset = pickBestExeAsset(assets);
    const releaseUrl =
      release.html_url && /^https:\/\/github\.com\//i.test(release.html_url)
        ? release.html_url
        : `https://github.com/${repo}/releases/latest`;

    state = {
      phase: hasUpdate ? 'update_available' : 'up_to_date',
      currentVersion,
      latestVersion,
      releaseName: release.name || release.tag_name,
      releaseNotes: (release.body || '').slice(0, 2000),
      releaseUrl,
      publishedAt: release.published_at,
      assetName: chosenAsset?.name,
      assetSize: chosenAsset?.size,
      downloadUrl: chosenAsset?.browser_download_url,
      repo,
      repoUrl: `https://github.com/${repo}`,
      releasesUrl: releaseUrl,
      platform: process.platform,
      hasUpdate,
      bytesDownloaded: 0,
      totalBytes: chosenAsset?.size ?? null,
      percent: null,
      checkedAt: new Date().toISOString(),
      message: hasUpdate
        ? chosenAsset
          ? `Nova versão v${latestVersion} disponível (${chosenAsset.name}).`
          : `Nova versão v${latestVersion} encontrada, mas sem instalador .exe anexado.`
        : `Você já está na versão mais recente (v${currentVersion}).`,
    };
    return { ...state };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha ao verificar atualizações no GitHub.';
    recordErrorLog({
      source: 'updater',
      title: 'Erro ao verificar atualizações',
      message: msg,
      target: repo,
      detail: err instanceof Error ? err.stack : undefined,
    });
    state = {
      ...state,
      phase: 'error',
      error: msg,
      checkedAt: new Date().toISOString(),
    };
    return { ...state };
  }
}

export function startUpdateDownload(): UpdateStatus {
  if (downloadInFlight) {
    return { ...state };
  }
  if (!state.downloadUrl) {
    throw new Error('Nenhum arquivo instalador (.exe) disponível para baixar nesta release.');
  }

  const safeUrl = assertSafeGitHubUrl(state.downloadUrl).toString();
  const fileName = sanitizeAssetName(state.assetName || `soph_I.A-${state.latestVersion || 'latest'}.exe`);
  fs.mkdirSync(UPDATES_DIR, { recursive: true });
  const resolvedUpdatesDir = path.resolve(UPDATES_DIR);
  const finalPath = path.resolve(resolvedUpdatesDir, fileName);
  if (!finalPath.startsWith(resolvedUpdatesDir + path.sep)) {
    throw new Error('Caminho de destino inválido para a atualização.');
  }
  const partPath = `${finalPath}.part`;

  downloadInFlight = true;
  state = {
    ...state,
    phase: 'downloading',
    assetName: fileName,
    savedPath: undefined,
    bytesDownloaded: 0,
    totalBytes: state.assetSize ?? null,
    percent: 0,
    error: undefined,
    message: `Baixando ${fileName}...`,
  };

  void (async () => {
    let fileStream: fs.WriteStream | null = null;
    try {
      const res = await fetchGitHubWithSafeRedirects(safeUrl, {
        Accept: 'application/octet-stream, */*',
        'User-Agent': 'soph_I.A-Updater/1.0',
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ao baixar instalador do GitHub.`);
      }
      if (!res.body) {
        throw new Error('O servidor do GitHub não retornou conteúdo para o instalador.');
      }

      const contentLen = Number(res.headers.get('content-length') || 0);
      const totalBytes = Number.isFinite(contentLen) && contentLen > 0
        ? contentLen
        : (state.assetSize ?? null);

      state = { ...state, totalBytes };

      fileStream = fs.createWriteStream(partPath);
      const reader = res.body.getReader();
      let downloaded = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        downloaded += value.byteLength;
        await new Promise<void>((resolve, reject) => {
          fileStream!.write(value, (err) => (err ? reject(err) : resolve()));
        });
        const percent = totalBytes ? Math.min(100, Math.round((downloaded / totalBytes) * 100)) : null;
        state = {
          ...state,
          bytesDownloaded: downloaded,
          totalBytes,
          percent,
        };
      }

      await new Promise<void>((resolve, reject) => {
        fileStream!.end((err?: Error | null) => (err ? reject(err) : resolve()));
      });
      fileStream = null;

      if (downloaded <= 0) {
        throw new Error('O arquivo baixado está vazio.');
      }

      // Verify Windows PE header ("MZ") when saving an .exe file
      if (fileName.toLowerCase().endsWith('.exe')) {
        const fd = fs.openSync(partPath, 'r');
        const magic = Buffer.alloc(2);
        fs.readSync(fd, magic, 0, 2, 0);
        fs.closeSync(fd);
        if (magic[0] !== 0x4d || magic[1] !== 0x5a) {
          throw new Error('O arquivo baixado não é um executável Windows válido (.exe).');
        }
      }

      fs.renameSync(partPath, finalPath);

      appendAuditLog({
        actor: 'user',
        action: 'update_downloaded',
        target: finalPath,
        status: 'allowed',
        detail: `Atualização v${state.latestVersion || 'nova'} baixada (${downloaded} bytes)`,
      });

      state = {
        ...state,
        phase: 'ready',
        savedPath: finalPath,
        bytesDownloaded: downloaded,
        totalBytes: totalBytes ?? downloaded,
        percent: 100,
        message: 'Download concluído! Pronto para instalar e atualizar.',
      };
    } catch (err) {
      if (fileStream) {
        fileStream.destroy();
      }
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // ignore cleanup failure
      }
      const msg = err instanceof Error ? err.message : 'Erro ao baixar atualização do GitHub.';
      recordErrorLog({
        source: 'updater',
        title: 'Erro ao baixar atualização',
        message: msg,
        target: state.assetName || state.repo,
        detail: err instanceof Error ? err.stack : undefined,
      });
      state = {
        ...state,
        phase: 'error',
        error: msg,
        message: undefined,
      };
    } finally {
      downloadInFlight = false;
    }
  })();

  return { ...state };
}

export function getVerifiedInstallerPath(): string {
  if (!state.savedPath) {
    throw new Error('Nenhuma atualização baixada disponível.');
  }
  const resolvedUpdatesDir = path.resolve(UPDATES_DIR);
  const resolvedFile = path.resolve(state.savedPath);
  if (!resolvedFile.startsWith(resolvedUpdatesDir + path.sep)) {
    throw new Error('Caminho do instalador fora da pasta de atualizações.');
  }
  if (!fs.existsSync(resolvedFile)) {
    throw new Error('Arquivo do instalador não encontrado no disco.');
  }
  return resolvedFile;
}

export function installDownloadedUpdate(): {
  ok: boolean;
  launched: boolean;
  shouldQuit: boolean;
  savedPath: string;
  downloadEndpoint: string;
  message: string;
} {
  const installerPath = getVerifiedInstallerPath();

  if (process.platform !== 'win32') {
    return {
      ok: true,
      launched: false,
      shouldQuit: false,
      savedPath: installerPath,
      downloadEndpoint: '/api/updates/download-file',
      message:
        'Instalador baixado com sucesso. A instalação automática é executada no aplicativo Windows (.exe).',
    };
  }

  if (!installerPath.toLowerCase().endsWith('.exe')) {
    throw new Error('O arquivo baixado não é um instalador Windows (.exe).');
  }

  state = {
    ...state,
    phase: 'installing',
    message: 'Iniciando o instalador da nova versão...',
  };

  const child = spawn(installerPath, [], {
    detached: true,
    stdio: 'ignore',
    shell: false,
  });
  child.unref();

  appendAuditLog({
    actor: 'user',
    action: 'update_install_launched',
    target: installerPath,
    status: 'allowed',
    detail: `Instalador v${state.latestVersion || 'nova'} iniciado`,
  });

  return {
    ok: true,
    launched: true,
    shouldQuit: true,
    savedPath: installerPath,
    downloadEndpoint: '/api/updates/download-file',
    message: 'Instalador iniciado! A soph_I.A será fechada para concluir a atualização.',
  };
}
