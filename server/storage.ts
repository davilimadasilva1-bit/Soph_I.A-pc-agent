import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AuditEntry,
  DownloadItem,
  McpServerConfig,
  PermissionPolicy,
  TrashItem,
} from '../src/types.ts';

export const CONFIG_DIR = process.env.KERNO_CONFIG_DIR
  ? path.resolve(process.env.KERNO_CONFIG_DIR)
  : path.resolve(process.cwd(), '.kerno-config');
export const TRASH_DIR = path.join(CONFIG_DIR, 'trash');
export const DEFAULT_WORKSPACE_ROOT = process.env.KERNO_WORKSPACE_ROOT
  ? path.resolve(process.env.KERNO_WORKSPACE_ROOT)
  : path.resolve(process.cwd(), 'pc-workspace');

const POLICY_FILE = path.join(CONFIG_DIR, 'policy.json');
const MCP_FILE = path.join(CONFIG_DIR, 'mcp.json');
const AUDIT_FILE = path.join(CONFIG_DIR, 'audit.json');
const TRASH_INDEX_FILE = path.join(CONFIG_DIR, 'trash-index.json');
const DOWNLOADS_FILE = path.join(CONFIG_DIR, 'downloads.json');

export function ensureInitialized(): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.mkdirSync(TRASH_DIR, { recursive: true });

  if (!fs.existsSync(DEFAULT_WORKSPACE_ROOT)) {
    seedSampleWorkspace(DEFAULT_WORKSPACE_ROOT);
  }

  if (!fs.existsSync(POLICY_FILE)) {
    writeJson(POLICY_FILE, createDefaultPolicy());
  }

  if (!fs.existsSync(MCP_FILE)) {
    writeJson(MCP_FILE, createDefaultMcpServers());
  }

  if (!fs.existsSync(AUDIT_FILE)) {
    writeJson(AUDIT_FILE, []);
  }

  if (!fs.existsSync(TRASH_INDEX_FILE)) {
    writeJson(TRASH_INDEX_FILE, []);
  }
}

function seedSampleWorkspace(root: string): void {
  const dirs = [
    path.join(root, 'Documentos'),
    path.join(root, 'Projetos', 'app-web'),
    path.join(root, 'Projetos', 'scripts'),
    path.join(root, 'Downloads'),
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const files: Array<{ rel: string; content: string }> = [
    {
      rel: path.join('Documentos', 'notas-projeto.md'),
      content: `# Notas do Projeto soph_I.A\n\n- Objetivo: organizar arquivos locais com assistência de IA e MCP.\n- Tarefa pendente: revisar scripts em Projetos/scripts.\n- Status: Em desenvolvimento.\n`,
    },
    {
      rel: path.join('Documentos', 'relatorio-mensal.csv'),
      content: `categoria,descricao,valor,status\nInfraestrutura,Servidor Build,120.00,pago\nLicencas,Certificado Windows,240.00,pendente\nArmazenamento,Backup Cloud,45.00,pago\n`,
    },
    {
      rel: path.join('Projetos', 'app-web', 'config.json'),
      content: JSON.stringify(
        {
          appName: 'ClienteDesktop',
          port: 8080,
          debug: false,
          backupEnabled: true,
        },
        null,
        2
      ),
    },
    {
      rel: path.join('Projetos', 'app-web', 'index.ts'),
      content: `export function calcularTotal(valores: number[]): number {\n  return valores.reduce((acc, item) => acc + item, 0);\n}\n\nconsole.log('Módulo carregado com sucesso');\n`,
    },
    {
      rel: path.join('Projetos', 'scripts', 'organizar.py'),
      content: `import os\n\ndef listar_extensoes(pasta):\n    for nome in os.listdir(pasta):\n        print(nome)\n`,
    },
    {
      rel: path.join('Downloads', 'temporario-antigo.txt'),
      content: `Arquivo temporário de teste criado em 2026.\nPode ser removido ou movido para a lixeira com segurança.\n`,
    },
    {
      rel: path.join('Downloads', 'fatura-2026.txt'),
      content: `Fatura #2026-081\nCliente: Studio Local\nValor: R$ 490,00\nVencimento: 20/12/2026\n`,
    },
  ];

  for (const file of files) {
    const target = path.join(root, file.rel);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, file.content, 'utf-8');
    }
  }
}

export function createDefaultPolicy(): PermissionPolicy {
  return {
    scopeMode: 'sandbox',
    allowedRoots: [DEFAULT_WORKSPACE_ROOT],
    blockedPaths: [
      'C:\\Windows',
      'C:\\Program Files',
      'C:\\Program Files (x86)',
      '/etc',
      '/usr',
      '/bin',
      '/System',
      '.kerno-config',
      '.git',
      'node_modules',
    ],
    protectedExtensions: ['.exe', '.dll', '.sys', '.bat', '.cmd', '.ps1', '.env', '.key', '.pem'],
    capabilities: {
      listAndFind: 'allow',
      readFile: 'allow',
      createOrEditFile: 'ask',
      deleteFile: 'ask',
      runCli: 'ask',
      runMcpTool: 'allow',
    },
    limits: {
      maxFileSizeKb: 1024,
      maxBatchDelete: 5,
      softDeleteToTrash: true,
      cliMode: 'blocklist',
      cliAllowlist: ['ls', 'dir', 'pwd', 'cat', 'type', 'find', 'grep', 'rg', 'git', 'node', 'npm', 'echo', 'head', 'tail', 'wc', 'whoami'],
      cliBlocklist: ['rm', 'del', 'rmdir', 'rd', 'format', 'shutdown', 'reboot', 'mkfs', 'dd', 'reg', 'taskkill', 'kill', 'powershell', 'cmd', 'bash', 'sh', 'sudo', 'chmod', 'chown', 'curl', 'wget'],
      cliTimeoutMs: 8000,
    },
  };
}

export function createDefaultMcpServers(): McpServerConfig[] {
  return [
    {
      id: 'sophia-filesystem',
      name: 'Filesystem MCP',
      description: 'Leitura, busca por nome/conteúdo, edição precisa e remoção controlada de arquivos do PC.',
      transport: 'builtin',
      commandOrUrl: 'internal://sophia-filesystem',
      enabled: true,
      builtin: true,
      tools: [
        {
          name: 'list_directory',
          description: 'Lista pastas e arquivos dentro de um diretório permitido.',
          capabilityKey: 'listAndFind',
          riskLevel: 'low',
        },
        {
          name: 'find_files',
          description: 'Encontra arquivos por nome ou extensão recursivamente.',
          capabilityKey: 'listAndFind',
          riskLevel: 'low',
        },
        {
          name: 'search_in_files',
          description: 'Busca trechos de texto dentro de arquivos.',
          capabilityKey: 'listAndFind',
          riskLevel: 'low',
        },
        {
          name: 'read_file',
          description: 'Lê o conteúdo completo de um arquivo de texto.',
          capabilityKey: 'readFile',
          riskLevel: 'low',
        },
        {
          name: 'write_file',
          description: 'Cria um novo arquivo ou sobrescreve o conteúdo de um arquivo existente.',
          capabilityKey: 'createOrEditFile',
          riskLevel: 'medium',
        },
        {
          name: 'edit_file_replace',
          description: 'Substitui um trecho específico dentro de um arquivo existente.',
          capabilityKey: 'createOrEditFile',
          riskLevel: 'medium',
        },
        {
          name: 'delete_file',
          description: 'Apaga um arquivo (ou envia para a lixeira recuperável se configurado).',
          capabilityKey: 'deleteFile',
          riskLevel: 'high',
        },
      ],
    },
    {
      id: 'sophia-cli-runner',
      name: 'CLI Runner MCP',
      description: 'Execução de comandos locais no terminal com filtragem por allowlist/blocklist e timeout.',
      transport: 'builtin',
      commandOrUrl: 'internal://sophia-cli-runner',
      enabled: true,
      builtin: true,
      tools: [
        {
          name: 'run_cli_command',
          description: 'Executa um comando CLI dentro do diretório permitido respeitando as limitações.',
          capabilityKey: 'runCli',
          riskLevel: 'high',
        },
      ],
    },
    {
      id: 'sophia-trash-audit',
      name: 'Trash & Recovery MCP',
      description: 'Inspeção da lixeira segura e restauração de arquivos apagados pelo usuário ou agente.',
      transport: 'builtin',
      commandOrUrl: 'internal://sophia-trash-audit',
      enabled: true,
      builtin: true,
      tools: [
        {
          name: 'list_trash',
          description: 'Lista os arquivos atualmente armazenados na lixeira segura.',
          capabilityKey: 'listAndFind',
          riskLevel: 'low',
        },
        {
          name: 'restore_trash_item',
          description: 'Restaura um arquivo da lixeira segura para o caminho original.',
          capabilityKey: 'createOrEditFile',
          riskLevel: 'medium',
        },
      ],
    },
    {
      id: 'sophia-desktop-os',
      name: 'Windows & Desktop OS MCP',
      description:
        'Automação nativa Windows 10/11: info do PC, processos, área de transferência, abrir arquivos/URLs e controle de janelas/notificações.',
      transport: 'builtin',
      commandOrUrl: 'internal://sophia-desktop-os',
      enabled: true,
      builtin: true,
      tools: [
        {
          name: 'desktop_system_info',
          description: 'Lê hardware, OS, RAM livre e caminhos padrão (Desktop, Documentos, Downloads).',
          capabilityKey: 'listAndFind',
          riskLevel: 'low',
        },
        {
          name: 'desktop_list_processes',
          description: 'Lista os processos em execução no PC com uso de memória.',
          capabilityKey: 'listAndFind',
          riskLevel: 'low',
        },
        {
          name: 'desktop_clipboard',
          description: 'Lê ou grava texto na área de transferência do PC.',
          capabilityKey: 'createOrEditFile',
          riskLevel: 'medium',
        },
        {
          name: 'desktop_open_target',
          description: 'Abre um arquivo, pasta ou URL no aplicativo padrão do sistema.',
          capabilityKey: 'runCli',
          riskLevel: 'high',
        },
        {
          name: 'desktop_windows_control',
          description: 'Lista janelas abertas, foca uma janela no Windows 10/11 ou envia notificação.',
          capabilityKey: 'runCli',
          riskLevel: 'high',
        },
      ],
    },
    {
      id: 'sophia-web-browser',
      name: 'Navegador Leve Web MCP',
      description:
        'Navegação web econômica via snapshots de texto e links estruturados (sem screenshots pesados).',
      transport: 'builtin',
      commandOrUrl: 'internal://sophia-web-browser',
      enabled: true,
      builtin: true,
      tools: [
        {
          name: 'web_fetch_snapshot',
          description: 'Abre uma URL pública e extrai título, texto limpo e links principais.',
          capabilityKey: 'runMcpTool',
          riskLevel: 'low',
        },
        {
          name: 'web_extract_links',
          description: 'Extrai e filtra apenas os links de uma página web.',
          capabilityKey: 'runMcpTool',
          riskLevel: 'low',
        },
        {
          name: 'web_download_file',
          description: 'Baixa um arquivo direto de uma URL pública (http/https) para o PC/Workspace.',
          capabilityKey: 'createOrEditFile',
          riskLevel: 'medium',
        },
      ],
    },
  ];
}

function readJson<T>(filePath: string, fallback: T): T {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (!raw.trim()) {
        throw new Error('empty file');
      }
      return JSON.parse(raw) as T;
    } catch {
      // brief synchronous spin-wait for concurrent write on Windows
      const until = Date.now() + 25;
      while (Date.now() < until) {
        // wait
      }
    }
  }
  return fallback;
}

function writeJson(filePath: string, value: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const serialized = JSON.stringify(value, null, 2);
  try {
    fs.writeFileSync(tmpPath, serialized, 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export function loadPolicy(): PermissionPolicy {
  ensureInitialized();
  const def = createDefaultPolicy();
  const saved = readJson<Partial<PermissionPolicy>>(POLICY_FILE, def);
  return {
    ...def,
    ...saved,
    capabilities: {
      ...def.capabilities,
      ...(saved.capabilities || {}),
    },
    limits: {
      ...def.limits,
      ...(saved.limits || {}),
    },
    allowedRoots: Array.isArray(saved.allowedRoots) && saved.allowedRoots.length > 0
      ? saved.allowedRoots
      : def.allowedRoots,
    blockedPaths: Array.isArray(saved.blockedPaths) ? saved.blockedPaths : def.blockedPaths,
    protectedExtensions: Array.isArray(saved.protectedExtensions)
      ? saved.protectedExtensions
      : def.protectedExtensions,
  };
}

export function savePolicy(policy: PermissionPolicy): PermissionPolicy {
  ensureInitialized();
  writeJson(POLICY_FILE, policy);
  return policy;
}

export function loadMcpServers(): McpServerConfig[] {
  ensureInitialized();
  const defaults = createDefaultMcpServers();
  const saved = readJson<McpServerConfig[]>(MCP_FILE, defaults);
  let changed = false;

  const merged = saved.map((srv) => {
    if (!srv.builtin) return srv;
    const def = defaults.find((d) => d.id === srv.id);
    if (!def) return srv;
    const existingToolNames = new Set(srv.tools.map((t) => t.name));
    const missingTools = def.tools.filter((t) => !existingToolNames.has(t.name));
    if (missingTools.length > 0) {
      changed = true;
      return { ...srv, tools: [...srv.tools, ...missingTools] };
    }
    return srv;
  });

  const existingIds = new Set(merged.map((s) => s.id));
  const missingBuiltins = defaults.filter((d) => !existingIds.has(d.id));
  if (missingBuiltins.length > 0) {
    changed = true;
    merged.push(...missingBuiltins);
  }

  if (changed) {
    writeJson(MCP_FILE, merged);
  }
  return merged;
}

export function saveMcpServers(servers: McpServerConfig[]): McpServerConfig[] {
  ensureInitialized();
  writeJson(MCP_FILE, servers);
  return servers;
}

export function loadAuditLogs(): AuditEntry[] {
  ensureInitialized();
  return readJson<AuditEntry[]>(AUDIT_FILE, []);
}

export function appendAuditLog(entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
  ensureInitialized();
  const full: AuditEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  const current = loadAuditLogs();
  const updated = [full, ...current].slice(0, 250);
  writeJson(AUDIT_FILE, updated);
  return full;
}

export function clearAuditLogs(): void {
  ensureInitialized();
  writeJson(AUDIT_FILE, []);
}

export function loadTrashItems(): TrashItem[] {
  ensureInitialized();
  return readJson<TrashItem[]>(TRASH_INDEX_FILE, []);
}

export function saveTrashItems(items: TrashItem[]): void {
  ensureInitialized();
  writeJson(TRASH_INDEX_FILE, items);
}

export function loadDownloadHistory(): DownloadItem[] {
  ensureInitialized();
  return readJson<DownloadItem[]>(DOWNLOADS_FILE, []);
}

export function saveDownloadHistory(items: DownloadItem[]): void {
  ensureInitialized();
  writeJson(DOWNLOADS_FILE, items.slice(0, 100));
}
