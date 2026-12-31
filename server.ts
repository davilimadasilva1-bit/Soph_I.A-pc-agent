import 'dotenv/config';
import crypto from 'crypto';
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express, { type Request, type Response } from 'express';
import type {
  ApiFormat,
  ApiHealthResult,
  LocalLlmBackend,
  LocalLlmConfig,
  McpServerConfig,
  PermissionPolicy,
  ProviderStatus,
  VaultKeySummary,
  VaultProviderId,
} from './src/types.ts';
import {
  DEFAULT_WORKSPACE_ROOT,
  appendAuditLog,
  clearAuditLogs,
  createDefaultPolicy,
  ensureInitialized,
  loadAuditLogs,
  loadMcpServers,
  loadPolicy,
  loadTrashItems,
  saveMcpServers,
  savePolicy,
} from './server/storage.ts';
import {
  loadVault,
  saveVault,
  getPrimaryApiKey,
  setPrimaryApiKey,
  isDemoPlaceholderKey,
  type ApiKeyEntry,
} from './server/vaultStorage.ts';
import {
  countAllFiles,
  deleteFileSafe,
  deleteTrashItemPermanently,
  emptyTrash,
  listDirectory,
  readFileSafe,
  readTrashItemPreview,
  restoreTrashItem,
  searchFilesSafe,
  writeFileSafe,
} from './server/filesystem.ts';
import { executeCliCommandSafe } from './server/cli.ts';
import { resolvePendingApproval, runAgentChat, testVaultApiConnection } from './server/agent.ts';
import { getCapabilityDecision, resolveTargetPath } from './server/policy.ts';
import {
  disconnectAllExternalMcpServers,
  disconnectExternalMcpServer,
  syncExternalMcpServer,
} from './server/mcpClient.ts';
import {
  clearCompletedDownloads,
  listAllDownloads,
  removeDownloadRecord,
} from './server/webBrowser.ts';
import {
  checkForUpdates,
  getUpdateStatus,
  getVerifiedInstallerPath,
  installDownloadedUpdate,
  saveUpdateRepo,
  startUpdateDownload,
} from './server/updater.ts';
import {
  clearErrorLogs,
  deleteErrorLog,
  getNewErrorLogCount,
  listErrorLogs,
  buildIncrementalErrorDigest,
  recordErrorLog,
  updateErrorLogStatus,
} from './server/errorLog.ts';
import {
  discoverLocalEngines,
  discoverLocalGgufModels,
  getLocalLlmStatus,
  importLocalEngine,
  installEmbeddedEngine,
  maybeAutoStartLocalLlm,
  saveLocalLlmConfig,
  startLocalLlm,
  stopLocalLlm,
} from './server/localLlm.ts';

ensureInitialized();

const app = express();
app.use(express.json({ limit: '5mb' }));

function getProvidersStatus(): ProviderStatus[] {
  const primary = getPrimaryApiKey();
  const hasEnvGemini = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  const primaryIsGemini = primary?.provider === 'gemini';
  const hasGemini =
    hasEnvGemini ||
    Boolean(primaryIsGemini && primary?.encryptedKey && !primary.encryptedKey.startsWith('AIzaSyDemoKey'));

  const geminiNote =
    primaryIsGemini && primary
      ? `Principal ativa: ${primary.keyName} (${primary.providerLabel || 'Google Gemini'})`
      : hasEnvGemini
        ? 'Ativo via variável de ambiente GEMINI_API_KEY'
        : 'Aguardando chave em Chaves de API ou GEMINI_API_KEY';

  return [
    {
      id: 'gemini-4-hydrogen',
      label: 'Gemini 4 Hydrogen',
      model: 'gemini-4-hydrogen',
      configured: hasGemini,
      note: geminiNote,
    },
    {
      id: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash Lite',
      model: 'gemini-3.5-flash-lite',
      configured: hasGemini,
      note: 'Modo de baixa latência',
    },
    {
      id: 'openai-env',
      label: 'OpenAI (PC Runtime)',
      model: 'gpt-4.1',
      configured: Boolean(process.env.OPENAI_API_KEY || primary?.provider === 'openai'),
      note:
        primary?.provider === 'openai'
          ? `Principal: ${primary.keyName} (${primary.providerLabel || 'OpenAI'})`
          : process.env.OPENAI_API_KEY
            ? 'Detectado via OPENAI_API_KEY'
            : 'Opcional via cofre ou .env no executável PC',
    },
    {
      id: 'anthropic-env',
      label: 'Claude (PC Runtime)',
      model: 'claude-sonnet',
      configured: Boolean(process.env.ANTHROPIC_API_KEY || primary?.provider === 'anthropic'),
      note:
        primary?.provider === 'anthropic'
          ? `Principal: ${primary.keyName} (${primary.providerLabel || 'Anthropic Claude'})`
          : process.env.ANTHROPIC_API_KEY
            ? 'Detectado via ANTHROPIC_API_KEY'
            : 'Opcional via cofre ou .env no executável PC',
    },
  ];
}

function toVaultSummary(entry: ApiKeyEntry): VaultKeySummary {
  return {
    id: entry.id,
    keyName: entry.keyName,
    provider: entry.provider,
    providerLabel: entry.providerLabel || entry.provider,
    apiFormat: entry.apiFormat,
    endpointUrl: entry.endpointUrl,
    modelName: entry.modelName,
    maxOutputChars: entry.maxOutputChars,
    maxContextMessages: entry.maxContextMessages,
    isPrimary: Boolean(entry.isPrimary),
    hasKey: Boolean(entry.encryptedKey && !isDemoPlaceholderKey(entry.encryptedKey)),
  };
}

// System & Status
app.get('/api/status', (_req: Request, res: Response) => {
  const policy = loadPolicy();
  const root = policy.allowedRoots[0] || DEFAULT_WORKSPACE_ROOT;
  const mcpServers = loadMcpServers();
  const audit = loadAuditLogs();
  const trash = loadTrashItems();

  const vault = loadVault();
  const primary = getPrimaryApiKey();

  res.json({
    appName: 'soph_I.A',
    platform: `${os.platform()} (${os.arch()})`,
    hostname: os.hostname(),
    workspaceRoot: root,
    providers: getProvidersStatus(),
    policy,
    primaryKey: primary ? toVaultSummary(primary) : null,
    vaultKeys: vault.map(toVaultSummary),
    stats: {
      totalFiles: fs.existsSync(root) ? countAllFiles(root, policy) : 0,
      trashCount: trash.length,
      activeMcpServers: mcpServers.filter((s: McpServerConfig) => s.enabled).length,
      auditEvents: audit.length,
      errorLogNewCount: getNewErrorLogCount(),
    },
  });
});

// Settings & Permission Policy APIs
app.get('/api/settings', (_req: Request, res: Response) => {
  res.json({
    policy: loadPolicy(),
    defaultWorkspaceRoot: DEFAULT_WORKSPACE_ROOT,
  });
});

app.put('/api/settings', (req: Request, res: Response) => {
  try {
    const incoming = (req.body || {}) as Partial<PermissionPolicy>;
    const current = loadPolicy();
    const defaults = createDefaultPolicy();

    const scopeMode =
      incoming.scopeMode === 'sandbox' ||
      incoming.scopeMode === 'custom' ||
      incoming.scopeMode === 'full_pc'
        ? incoming.scopeMode
        : current.scopeMode;

    const allowedRoots =
      Array.isArray(incoming.allowedRoots) && incoming.allowedRoots.length > 0
        ? incoming.allowedRoots.map((r) => String(r).trim()).filter(Boolean)
        : current.allowedRoots.length > 0
          ? current.allowedRoots
          : [DEFAULT_WORKSPACE_ROOT];

    const blockedPaths = Array.isArray(incoming.blockedPaths)
      ? incoming.blockedPaths.map((p) => String(p).trim()).filter(Boolean)
      : current.blockedPaths;

    const protectedExtensions = Array.isArray(incoming.protectedExtensions)
      ? incoming.protectedExtensions.map((ext) => String(ext).trim()).filter(Boolean)
      : current.protectedExtensions;

    const nextPolicy: PermissionPolicy = {
      scopeMode,
      allowedRoots: allowedRoots.length > 0 ? allowedRoots : [DEFAULT_WORKSPACE_ROOT],
      blockedPaths,
      protectedExtensions,
      capabilities: {
        ...defaults.capabilities,
        ...current.capabilities,
        ...(incoming.capabilities || {}),
      },
      limits: {
        ...defaults.limits,
        ...current.limits,
        ...(incoming.limits || {}),
        maxFileSizeKb: Math.max(
          16,
          Number(incoming.limits?.maxFileSizeKb ?? current.limits.maxFileSizeKb) || 1024
        ),
        maxBatchDelete: Math.max(
          1,
          Number(incoming.limits?.maxBatchDelete ?? current.limits.maxBatchDelete) || 5
        ),
        cliTimeoutMs: Math.max(
          1000,
          Number(incoming.limits?.cliTimeoutMs ?? current.limits.cliTimeoutMs) || 8000
        ),
        cliMode:
          incoming.limits?.cliMode === 'allowlist' || incoming.limits?.cliMode === 'blocklist'
            ? incoming.limits.cliMode
            : current.limits.cliMode,
        cliAllowlist: Array.isArray(incoming.limits?.cliAllowlist)
          ? incoming.limits.cliAllowlist.map((c) => String(c).trim()).filter(Boolean)
          : current.limits.cliAllowlist,
        cliBlocklist: Array.isArray(incoming.limits?.cliBlocklist)
          ? incoming.limits.cliBlocklist.map((c) => String(c).trim()).filter(Boolean)
          : current.limits.cliBlocklist,
        softDeleteToTrash:
          typeof incoming.limits?.softDeleteToTrash === 'boolean'
            ? incoming.limits.softDeleteToTrash
            : current.limits.softDeleteToTrash,
      },
    };

    const saved = savePolicy(nextPolicy);
    appendAuditLog({
      actor: 'user',
      action: 'update_policy',
      target: `Escopo: ${saved.scopeMode}`,
      status: 'allowed',
      detail: `Edição=${saved.capabilities.createOrEditFile}, Exclusão=${saved.capabilities.deleteFile}, CLI=${saved.capabilities.runCli}`,
    });
    res.json({ ok: true, policy: saved });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erro ao salvar configurações de permissão.',
    });
  }
});

// Filesystem APIs
app.get('/api/files', (req: Request, res: Response) => {
  try {
    const dir = typeof req.query.path === 'string' ? req.query.path : '.';
    res.json(listDirectory(dir));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao listar pasta.' });
  }
});

app.get('/api/files/read', (req: Request, res: Response) => {
  try {
    const target = typeof req.query.path === 'string' ? req.query.path : '';
    if (!target) {
      res.status(400).json({ error: 'Parâmetro path é obrigatório.' });
      return;
    }
    res.json(readFileSafe(target));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao ler arquivo.' });
  }
});

app.get('/api/files/download', (req: Request, res: Response) => {
  try {
    const target = typeof req.query.path === 'string' ? req.query.path : '';
    if (!target) {
      res.status(400).json({ error: 'Parâmetro path é obrigatório.' });
      return;
    }
    const policy = loadPolicy();
    const check = resolveTargetPath(target, policy);
    if (!check.ok) {
      res.status(403).json({ error: check.reason || 'Acesso ao arquivo negado.' });
      return;
    }
    if (!fs.existsSync(check.resolvedPath)) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    const stat = fs.statSync(check.resolvedPath);
    if (stat.isDirectory()) {
      res.status(400).json({ error: 'Não é possível baixar uma pasta diretamente.' });
      return;
    }
    appendAuditLog({
      actor: 'user',
      action: 'download_file',
      target: check.resolvedPath,
      status: 'allowed',
      detail: `Download iniciado (${stat.size} bytes)`,
    });
    res.download(check.resolvedPath, path.basename(check.resolvedPath));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao baixar arquivo.' });
  }
});

app.post('/api/files/write', (req: Request, res: Response) => {
  try {
    const { path: target, content } = req.body as { path?: string; content?: string };
    if (!target || typeof content !== 'string') {
      res.status(400).json({ error: 'Informe path e content.' });
      return;
    }
    if (getCapabilityDecision('createOrEditFile') === 'deny') {
      res.status(403).json({ error: 'Edição de arquivos bloqueada nas Configurações.' });
      return;
    }
    res.json(writeFileSafe(target, content, 'user'));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao salvar arquivo.' });
  }
});

app.post('/api/files/delete', (req: Request, res: Response) => {
  try {
    const { path: target } = req.body as { path?: string };
    if (!target) {
      res.status(400).json({ error: 'Informe o caminho do arquivo.' });
      return;
    }
    if (getCapabilityDecision('deleteFile') === 'deny') {
      res.status(403).json({ error: 'Exclusão de arquivos bloqueada nas Configurações.' });
      return;
    }
    res.json(deleteFileSafe(target, 'user'));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao apagar arquivo.' });
  }
});

app.get('/api/files/search', (req: Request, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const mode = req.query.mode === 'content' ? 'content' : 'name';
    const baseDir = typeof req.query.baseDir === 'string' ? req.query.baseDir : undefined;
    res.json({ matches: searchFilesSafe(q, mode, baseDir) });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro na busca.' });
  }
});

// Trash Recovery APIs
app.get('/api/trash', (_req: Request, res: Response) => {
  res.json({ items: loadTrashItems() });
});

// AI Downloads APIs
app.get('/api/downloads', (_req: Request, res: Response) => {
  const items = listAllDownloads();
  const activeCount = items.filter((d) => d.status === 'downloading').length;
  res.json({ items, activeCount });
});

app.delete('/api/downloads/:id', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  if (!id) {
    res.status(400).json({ error: 'ID do download é obrigatório.' });
    return;
  }
  removeDownloadRecord(id);
  res.json({ ok: true });
});

app.post('/api/downloads/clear', (_req: Request, res: Response) => {
  clearCompletedDownloads();
  res.json({ ok: true });
});

app.post('/api/downloads/open-folder', (req: Request, res: Response) => {
  try {
    const { folderPath, filePath } = req.body as { folderPath?: string; filePath?: string };
    const candidate = (folderPath || (filePath ? path.dirname(filePath) : '')).trim();
    if (!candidate) {
      res.status(400).json({ error: 'Caminho da pasta não informado.' });
      return;
    }
    const policy = loadPolicy();
    const check = resolveTargetPath(candidate, policy);
    if (!check.ok) {
      res.status(403).json({ error: check.reason || 'Acesso à pasta negado.' });
      return;
    }
    const resolvedFolder = check.resolvedPath;
    let openedInOs = false;

    const targetFileCheck = filePath ? resolveTargetPath(filePath, policy) : null;
    const revealFile =
      targetFileCheck?.ok && fs.existsSync(targetFileCheck.resolvedPath)
        ? targetFileCheck.resolvedPath
        : null;

    if (fs.existsSync(resolvedFolder)) {
      if (process.platform === 'win32') {
        const args = revealFile ? [`/select,${revealFile}`] : [resolvedFolder];
        execFile('explorer.exe', args, () => {});
        openedInOs = true;
      } else if (process.platform === 'darwin') {
        const args = revealFile ? ['-R', revealFile] : [resolvedFolder];
        execFile('open', args, () => {});
        openedInOs = true;
      } else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
        execFile('xdg-open', [resolvedFolder], () => {});
        openedInOs = true;
      }
    }

    res.json({ ok: true, openedInOs, folderPath: resolvedFolder });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erro ao abrir pasta do download.',
    });
  }
});

// GitHub Self-Update APIs
app.get('/api/updates/status', (_req: Request, res: Response) => {
  res.json(getUpdateStatus());
});

app.post('/api/updates/config', (req: Request, res: Response) => {
  try {
    const { repo } = req.body as { repo?: string };
    const normalized = saveUpdateRepo(String(repo || ''));
    res.json({ ok: true, repo: normalized, status: getUpdateStatus() });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Repositório do GitHub inválido.',
    });
  }
});

app.post('/api/updates/check', async (req: Request, res: Response) => {
  try {
    const { repo } = (req.body || {}) as { repo?: string };
    if (typeof repo === 'string' && repo.trim()) {
      saveUpdateRepo(repo);
    }
    const status = await checkForUpdates();
    res.json(status);
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erro ao procurar atualizações no GitHub.',
    });
  }
});

app.post('/api/updates/download', (_req: Request, res: Response) => {
  try {
    const status = startUpdateDownload();
    res.json(status);
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erro ao iniciar download da atualização.',
    });
  }
});

app.post('/api/updates/install', (_req: Request, res: Response) => {
  try {
    const result = installDownloadedUpdate();
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erro ao iniciar o instalador da atualização.',
    });
  }
});

app.get('/api/updates/download-file', (_req: Request, res: Response) => {
  try {
    const installerPath = getVerifiedInstallerPath();
    res.download(installerPath, path.basename(installerPath));
  } catch (err: unknown) {
    res.status(404).json({
      error: err instanceof Error ? err.message : 'Instalador não encontrado.',
    });
  }
});

app.get('/api/trash/:id/preview', (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '');
    if (!id) {
      res.status(400).json({ error: 'ID do item na lixeira é obrigatório.' });
      return;
    }
    res.json(readTrashItemPreview(id));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao abrir prévia da lixeira.' });
  }
});

app.post('/api/trash/restore', (req: Request, res: Response) => {
  try {
    const { id } = req.body as { id?: string };
    if (!id) {
      res.status(400).json({ error: 'ID do item na lixeira é obrigatório.' });
      return;
    }
    res.json({ restored: restoreTrashItem(id, 'user') });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao restaurar item.' });
  }
});

app.delete('/api/trash/:id', (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '');
    if (!id) {
      res.status(400).json({ error: 'ID do item na lixeira é obrigatório.' });
      return;
    }
    res.json({ deleted: deleteTrashItemPermanently(id, 'user') });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao excluir item da lixeira.' });
  }
});

app.post('/api/trash/empty', (_req: Request, res: Response) => {
  try {
    res.json(emptyTrash('user'));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao esvaziar a lixeira.' });
  }
});

// CLI API
app.post('/api/cli/run', async (req: Request, res: Response) => {
  try {
    const { command, cwd } = req.body as { command?: string; cwd?: string };
    if (!command) {
      res.status(400).json({ error: 'Informe um comando.' });
      return;
    }
    if (getCapabilityDecision('runCli') === 'deny') {
      const reason = 'Terminal CLI bloqueado nas Configurações.';
      recordErrorLog({
        source: 'cli',
        title: 'CLI bloqueado pela política',
        message: reason,
        target: command,
        statusCode: 403,
      });
      res.status(403).json({ error: reason });
      return;
    }
    const result = await executeCliCommandSafe(command, cwd, 'user');
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao executar comando.';
    recordErrorLog({
      source: 'cli',
      title: 'Erro no Terminal CLI',
      message,
      target: typeof req.body?.command === 'string' ? req.body.command : undefined,
      detail: err instanceof Error ? err.stack : undefined,
    });
    res.status(400).json({ error: message });
  }
});

// API Keys Vault Management APIs
app.post('/api/vault', (req: Request, res: Response) => {
  try {
    const { masterPasscode } = req.body as { masterPasscode?: string };
    const entries = loadVault(masterPasscode);
    res.json({ entries });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao carregar cofre.' });
  }
});

app.post('/api/vault/save', (req: Request, res: Response) => {
  try {
    const { entries, masterPasscode } = req.body as {
      entries?: ApiKeyEntry[];
      masterPasscode?: string;
    };
    if (!Array.isArray(entries)) {
      res.status(400).json({ error: 'Lista de chaves inválida.' });
      return;
    }
    const normalized = saveVault(entries, masterPasscode);
    appendAuditLog({
      actor: 'user',
      action: 'update_api_vault',
      target: 'Cofre de Chaves Criptografado',
      status: 'allowed',
      detail: `${normalized.length} chave(s) gerenciada(s) no cofre`,
    });
    res.json({ ok: true, entries: normalized });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao salvar cofre.' });
  }
});

app.post('/api/vault/set-primary', (req: Request, res: Response) => {
  try {
    const { id, masterPasscode } = req.body as { id?: string; masterPasscode?: string };
    if (!id) {
      res.status(400).json({ error: 'Informe o ID da chave.' });
      return;
    }
    const updated = setPrimaryApiKey(id, masterPasscode);
    const chosen = updated.find((k) => k.id === id);
    appendAuditLog({
      actor: 'user',
      action: 'set_primary_api_key',
      target: chosen ? `${chosen.keyName} (${chosen.providerLabel || chosen.provider})` : id,
      status: 'allowed',
      detail: `Chave definida como API ativa da soph_I.A`,
    });
    res.json({ ok: true, entries: updated, primaryKey: chosen });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao definir chave principal.' });
  }
});

app.post('/api/vault/test', async (req: Request, res: Response) => {
  try {
    const {
      provider,
      providerLabel,
      apiFormat,
      endpointUrl,
      modelName,
      apiKey,
      extraHeaders,
    } = req.body as {
      provider?: VaultProviderId;
      providerLabel?: string;
      apiFormat?: ApiFormat;
      endpointUrl?: string;
      modelName?: string;
      apiKey?: string;
      extraHeaders?: string;
    };

    const result = await testVaultApiConnection({
      provider: provider || 'openai',
      providerLabel,
      apiFormat: apiFormat || 'openai_compatible',
      endpointUrl: endpointUrl || '',
      modelName: modelName || '',
      apiKey: apiKey || '',
      extraHeaders: extraHeaders || '',
    });
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao testar conexão com a API.',
    });
  }
});

let testAllInFlight: Promise<{ results: ApiHealthResult[]; testedAt: string }> | null = null;

async function runTestAllVaultKeys(): Promise<{ results: ApiHealthResult[]; testedAt: string }> {
  const entries = loadVault();
  const testedAt = new Date().toISOString();
  if (entries.length === 0) {
    return { results: [], testedAt };
  }

  const results: ApiHealthResult[] = new Array(entries.length);
  const CONCURRENCY = 4;
  const TIMEOUT_MS = 15_000;
  let nextIndex = 0;

  const worker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= entries.length) break;
      const entry = entries[idx];
      const providerLabel = entry.providerLabel || entry.provider;
      const start = Date.now();
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

      try {
        const res = await Promise.race([
          testVaultApiConnection({
            provider: entry.provider,
            providerLabel,
            apiFormat: entry.apiFormat,
            endpointUrl: entry.endpointUrl,
            modelName: entry.modelName,
            apiKey: entry.encryptedKey,
            extraHeaders: entry.extraHeaders,
          }),
          new Promise<never>((_resolve, reject) => {
            timeoutHandle = setTimeout(
              () => reject(new Error('Tempo esgotado (15s) ao testar a API.')),
              TIMEOUT_MS
            );
          }),
        ]);
        results[idx] = {
          id: entry.id,
          keyName: entry.keyName || providerLabel,
          provider: entry.provider,
          providerLabel,
          modelName: res.modelName || entry.modelName,
          status: 'online',
          latencyMs: res.latencyMs ?? Date.now() - start,
          testedAt: new Date().toISOString(),
        };
      } catch (err: unknown) {
        const errMsg =
          err instanceof Error
            ? err.message
            : 'Falha desconhecida ao testar a API.';
        results[idx] = {
          id: entry.id,
          keyName: entry.keyName || providerLabel,
          provider: entry.provider,
          providerLabel,
          modelName: entry.modelName,
          status: 'error',
          latencyMs: Date.now() - start,
          error: errMsg,
          testedAt: new Date().toISOString(),
        };
        try {
          recordErrorLog({
            source: 'agent',
            title: `API inativa: ${entry.keyName || providerLabel}`,
            message: errMsg,
            target: `${providerLabel} · ${entry.modelName || 'modelo padrão'}`,
          });
        } catch {
          // ignore logging errors
        }
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, entries.length) }, () => worker())
  );

  return { results, testedAt: new Date().toISOString() };
}

app.post('/api/vault/test-all', async (_req: Request, res: Response) => {
  try {
    if (!testAllInFlight) {
      testAllInFlight = runTestAllVaultKeys().finally(() => {
        testAllInFlight = null;
      });
    }
    const payload = await testAllInFlight;
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({
      results: [],
      testedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'Falha ao testar as APIs salvas.',
    });
  }
});

// Embedded Local LLM (Nemotron / llama-server) APIs
app.get('/api/local-llm/status', (_req: Request, res: Response) => {
  res.json(getLocalLlmStatus());
});

app.get('/api/local-llm/discover', (_req: Request, res: Response) => {
  res.json({ models: discoverLocalGgufModels() });
});

app.get('/api/local-llm/discover-engine', (_req: Request, res: Response) => {
  res.json({ engines: discoverLocalEngines() });
});

app.put('/api/local-llm/config', (req: Request, res: Response) => {
  try {
    const patch = (req.body || {}) as Partial<LocalLlmConfig>;
    saveLocalLlmConfig(patch);
    res.json({ ok: true, status: getLocalLlmStatus() });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erro ao salvar configuração local.',
    });
  }
});

app.post('/api/local-llm/import-engine', async (req: Request, res: Response) => {
  try {
    const { filePath } = (req.body || {}) as { filePath?: string };
    const status = await importLocalEngine(filePath || '');
    res.json(status);
  } catch (err: unknown) {
    res.status(400).json({
      ...getLocalLlmStatus(),
      phase: 'error',
      error: err instanceof Error ? err.message : 'Falha ao importar motor local.',
    });
  }
});

app.post('/api/local-llm/install-engine', async (req: Request, res: Response) => {
  try {
    const { backend } = (req.body || {}) as { backend?: LocalLlmBackend };
    void installEmbeddedEngine(backend).catch(() => {
      // status error is already captured inside localLlm state
    });
    res.json(getLocalLlmStatus());
  } catch (err: unknown) {
    res.status(400).json({
      ...getLocalLlmStatus(),
      phase: 'error',
      error: err instanceof Error ? err.message : 'Falha ao baixar motor embutido.',
    });
  }
});

app.post('/api/local-llm/start', async (req: Request, res: Response) => {
  try {
    const patch = (req.body || {}) as Partial<LocalLlmConfig>;
    const status = await startLocalLlm(patch);
    res.json(status);
  } catch (err: unknown) {
    res.status(400).json({
      ...getLocalLlmStatus(),
      phase: 'error',
      error: err instanceof Error ? err.message : 'Falha ao iniciar servidor local.',
    });
  }
});

app.post('/api/local-llm/stop', async (_req: Request, res: Response) => {
  try {
    const status = await stopLocalLlm();
    res.json(status);
  } catch (err: unknown) {
    res.status(400).json({
      ...getLocalLlmStatus(),
      error: err instanceof Error ? err.message : 'Falha ao parar servidor local.',
    });
  }
});

// MCP Registry APIs
app.get('/api/mcp', (_req: Request, res: Response) => {
  res.json({ servers: loadMcpServers() });
});

app.post('/api/mcp', (req: Request, res: Response) => {
  const { name, description, transport, commandOrUrl } = req.body as Partial<McpServerConfig>;
  if (!name || !commandOrUrl) {
    res.status(400).json({ error: 'Nome e comando/URL do servidor MCP são obrigatórios.' });
    return;
  }
  const servers = loadMcpServers();
  const created: McpServerConfig = {
    id: `custom-${crypto.randomUUID().slice(0, 8)}`,
    name: String(name).trim(),
    description: String(description || 'Servidor MCP externo configurado pelo usuário.').trim(),
    transport: transport === 'http' ? 'http' : 'stdio',
    commandOrUrl: String(commandOrUrl).trim(),
    enabled: true,
    builtin: false,
    tools: [],
  };
  const updated = saveMcpServers([...servers, created]);
  appendAuditLog({
    actor: 'user',
    action: 'add_mcp_server',
    target: created.name,
    status: 'allowed',
    detail: `${created.transport}: ${created.commandOrUrl}`,
  });
  res.json({ created, servers: updated });
});

app.post('/api/mcp/:id/sync', async (req: Request, res: Response) => {
  const { id } = req.params;
  const servers = loadMcpServers();
  const target = servers.find((s: McpServerConfig) => s.id === id);
  if (!target) {
    res.status(404).json({ error: 'Servidor MCP não encontrado.' });
    return;
  }
  if (target.builtin) {
    res.json({ ok: true, server: target, servers });
    return;
  }

  try {
    const tools = await syncExternalMcpServer(target);
    const updatedServer: McpServerConfig = {
      ...target,
      tools,
      lastSyncedAt: new Date().toISOString(),
      lastError: undefined,
    };
    const updated = saveMcpServers(
      servers.map((s: McpServerConfig) => (s.id === id ? updatedServer : s))
    );
    res.json({ ok: true, server: updatedServer, servers: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Falha ao conectar ao servidor MCP externo.';
    recordErrorLog({
      source: 'mcp',
      title: `Falha ao sincronizar MCP: ${target.name}`,
      message: msg,
      target: target.name,
      detail: err instanceof Error ? err.stack : undefined,
    });
    const updatedServer: McpServerConfig = {
      ...target,
      lastError: msg,
    };
    const updated = saveMcpServers(
      servers.map((s: McpServerConfig) => (s.id === id ? updatedServer : s))
    );
    res.status(400).json({ ok: false, error: msg, server: updatedServer, servers: updated });
  }
});

app.patch('/api/mcp/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { enabled } = req.body as { enabled?: boolean };
  if (!enabled) {
    await disconnectExternalMcpServer(id);
  }
  const servers = loadMcpServers();
  const updated = servers.map((s: McpServerConfig) =>
    s.id === id ? { ...s, enabled: Boolean(enabled) } : s
  );
  saveMcpServers(updated);
  res.json({ servers: updated });
});

app.delete('/api/mcp/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const servers = loadMcpServers();
  const target = servers.find((s: McpServerConfig) => s.id === id);
  if (!target) {
    res.status(404).json({ error: 'Servidor MCP não encontrado.' });
    return;
  }
  if (target.builtin) {
    res.status(400).json({ error: 'Servidores nativos podem ser desativados, mas não removidos.' });
    return;
  }
  await disconnectExternalMcpServer(id);
  const updated = saveMcpServers(servers.filter((s: McpServerConfig) => s.id !== id));
  res.json({ servers: updated });
});

// Audit Log APIs
app.get('/api/audit', (_req: Request, res: Response) => {
  res.json({ entries: loadAuditLogs() });
});

app.delete('/api/audit', (_req: Request, res: Response) => {
  clearAuditLogs();
  res.json({ entries: [] });
});

// Multi-provider Agent APIs
app.post('/api/agent/chat', async (req: Request, res: Response) => {
  const { history, model, apiKeyId, tokenSaver, stream, maxSteps, profile } = req.body as {
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    model?: string;
    apiKeyId?: string;
    tokenSaver?: boolean;
    stream?: boolean;
    maxSteps?: number;
    profile?: string;
  };
  const safeProfile = profile === 'social_browser' ? 'social_browser' : 'general';
  if (!Array.isArray(history) || history.length === 0) {
    res.status(400).json({ error: 'Histórico de mensagens inválido.' });
    return;
  }

  if (stream) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const writeLine = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };
    try {
      const output = await runAgentChat(
        history,
        model,
        apiKeyId,
        tokenSaver !== false,
        (label) => writeLine({ type: 'status', label }),
        maxSteps,
        (warning) => writeLine({ type: 'warning', warning }),
        safeProfile
      );
      writeLine({ type: 'result', data: output });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao processar agente de IA.';
      recordErrorLog({
        source: 'agent',
        title: 'Erro no Assistente IA',
        message,
        target: model || apiKeyId || safeProfile,
        detail: err instanceof Error ? err.stack : undefined,
      });
      writeLine({ type: 'error', error: message });
    } finally {
      res.end();
    }
    return;
  }

  try {
    const output = await runAgentChat(
      history,
      model,
      apiKeyId,
      tokenSaver !== false,
      undefined,
      maxSteps,
      undefined,
      safeProfile
    );
    res.json(output);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao processar agente de IA.';
    recordErrorLog({
      source: 'agent',
      title: 'Erro no Assistente IA',
      message,
      target: model || apiKeyId || safeProfile,
      detail: err instanceof Error ? err.stack : undefined,
    });
    res.status(500).json({ error: message });
  }
});

app.post('/api/agent/approve', async (req: Request, res: Response) => {
  const { actionId, decision, stream } = req.body as {
    actionId?: string;
    decision?: 'approve' | 'deny';
    stream?: boolean;
  };
  if (!actionId || (decision !== 'approve' && decision !== 'deny')) {
    res.status(400).json({ error: 'Informe actionId e decision (approve ou deny).' });
    return;
  }

  if (stream) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const writeLine = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };
    try {
      const output = await resolvePendingApproval(
        actionId,
        decision,
        (label) => writeLine({ type: 'status', label }),
        (warning) => writeLine({ type: 'warning', warning })
      );
      writeLine({ type: 'result', data: output });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao processar aprovação.';
      recordErrorLog({
        source: 'agent',
        title: 'Erro ao aprovar ação',
        message,
        target: actionId,
        detail: err instanceof Error ? err.stack : undefined,
      });
      writeLine({ type: 'error', error: message });
    } finally {
      res.end();
    }
    return;
  }

  try {
    const output = await resolvePendingApproval(actionId, decision);
    res.json(output);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao processar aprovação.';
    res.status(500).json({ error: message });
  }
});

const SAFE_MEDIA_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
const MAX_AGENT_MEDIA_BYTES = 15 * 1024 * 1024;

// Serves verified local raster images referenced by the specialist agent inside allowed roots only
app.get('/api/agent/media', (req: Request, res: Response) => {
  try {
    const rawPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
    if (!rawPath) {
      res.status(400).json({ error: 'Parâmetro path é obrigatório.' });
      return;
    }
    const ext = path.extname(rawPath).toLowerCase();
    const mime = SAFE_MEDIA_MIME_BY_EXT[ext];
    if (!mime) {
      res.status(400).json({ error: 'Tipo de imagem não permitido. Use PNG, JPG, WEBP ou GIF.' });
      return;
    }
    const policy = loadPolicy();
    const check = resolveTargetPath(rawPath, policy);
    if (!check.ok) {
      res.status(403).json({ error: check.reason || 'Acesso à imagem negado pela política.' });
      return;
    }
    if (!fs.existsSync(check.resolvedPath)) {
      res.status(404).json({ error: 'Imagem não encontrada.' });
      return;
    }
    const stat = fs.statSync(check.resolvedPath);
    if (!stat.isFile()) {
      res.status(400).json({ error: 'O caminho informado não é um arquivo de imagem válido.' });
      return;
    }
    if (stat.size > MAX_AGENT_MEDIA_BYTES) {
      res.status(413).json({ error: 'Imagem excede o limite máximo de 15 MB.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.sendFile(check.resolvedPath);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao carregar imagem.' });
  }
});

// Pure-script Error Logs (no AI required; captures MCP, CLI, API, updater, server & UI errors)
app.get('/api/error-logs', (_req: Request, res: Response) => {
  const groups = listErrorLogs();
  res.json({
    groups,
    newCount: groups.filter((g) => g.status === 'new').length,
    totalOccurrences: groups.reduce((sum, g) => sum + g.count, 0),
  });
});

app.post('/api/error-logs/report', (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    source?: 'mcp' | 'cli' | 'agent' | 'updater' | 'server' | 'frontend';
    title?: string;
    message?: string;
    detail?: string;
    target?: string;
    exitCode?: number;
    statusCode?: number;
  };
  if (!body.message || !String(body.message).trim()) {
    res.status(400).json({ error: 'Mensagem de erro vazia.' });
    return;
  }
  const allowedSources = new Set(['mcp', 'cli', 'agent', 'updater', 'server', 'frontend']);
  const source = body.source && allowedSources.has(body.source) ? body.source : 'frontend';
  const entry = recordErrorLog({
    source,
    title: body.title,
    message: String(body.message),
    detail: body.detail ? String(body.detail) : undefined,
    target: body.target ? String(body.target) : undefined,
    exitCode: typeof body.exitCode === 'number' ? body.exitCode : undefined,
    statusCode: typeof body.statusCode === 'number' ? body.statusCode : undefined,
  });
  res.json({ ok: true, entry });
});

app.post('/api/error-logs/digest', (req: Request, res: Response) => {
  const { ids, markAsSent } = (req.body || {}) as {
    ids?: string[];
    markAsSent?: boolean;
  };
  const digest = buildIncrementalErrorDigest({
    ids: Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : undefined,
    markAsSent: Boolean(markAsSent),
  });
  res.json(digest);
});

app.post('/api/error-logs/status', (req: Request, res: Response) => {
  const { ids, status } = (req.body || {}) as {
    ids?: string[];
    status?: 'new' | 'sent' | 'resolved';
  };
  if (!Array.isArray(ids) || (status !== 'new' && status !== 'sent' && status !== 'resolved')) {
    res.status(400).json({ error: 'Parâmetros inválidos.' });
    return;
  }
  const groups = updateErrorLogStatus(ids, status);
  res.json({
    ok: true,
    groups,
    newCount: groups.filter((g) => g.status === 'new').length,
  });
});

app.delete('/api/error-logs/:id', (req: Request, res: Response) => {
  deleteErrorLog(req.params.id);
  const groups = listErrorLogs();
  res.json({
    ok: true,
    groups,
    newCount: groups.filter((g) => g.status === 'new').length,
  });
});

app.post('/api/error-logs/clear', (req: Request, res: Response) => {
  const mode = req.body?.mode === 'resolved' ? 'resolved' : 'all';
  const removed = clearErrorLogs(mode);
  const groups = listErrorLogs();
  res.json({
    ok: true,
    removed,
    groups,
    newCount: groups.filter((g) => g.status === 'new').length,
  });
});

// Ensure unknown /api/* routes always return JSON instead of HTML fallback
app.all('/api/*', (req: Request, res: Response) => {
  res.status(404).json({ error: `Rota da API não encontrada: ${req.method} ${req.path}` });
});

async function startServer(): Promise<void> {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.KERNO_DIST_DIR
      ? path.resolve(process.env.KERNO_DIST_DIR)
      : path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`soph_I.A server listening on http://0.0.0.0:${port}`);
    void maybeAutoStartLocalLlm();
  });
}

process.on('unhandledRejection', (reason: unknown) => {
  const message = reason instanceof Error ? reason.message : String(reason);
  recordErrorLog({
    source: 'server',
    title: 'Promise rejeitada sem tratamento',
    message,
    detail: reason instanceof Error ? reason.stack : undefined,
  });
});

startServer().catch((err) => {
  recordErrorLog({
    source: 'server',
    title: 'Falha ao iniciar servidor',
    message: err instanceof Error ? err.message : String(err),
    detail: err instanceof Error ? err.stack : undefined,
  });
  console.error('Failed to start server:', err);
  process.exit(1);
});

process.on('SIGINT', () => {
  void Promise.allSettled([disconnectAllExternalMcpServers(), stopLocalLlm()]).finally(() =>
    process.exit(0)
  );
});

process.on('SIGTERM', () => {
  void Promise.allSettled([disconnectAllExternalMcpServers(), stopLocalLlm()]).finally(() =>
    process.exit(0)
  );
});
