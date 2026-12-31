import { Type, type FunctionDeclaration, type Schema } from '@google/genai';
import type { AgentProfile, CapabilityKey, McpServerConfig, RiskLevel } from '../src/types.ts';
import { loadMcpServers, loadPolicy, loadTrashItems } from './storage.ts';
import { getCapabilityDecision } from './policy.ts';
import { recordErrorLog } from './errorLog.ts';
import {
  deleteFileSafe,
  editFileReplaceSafe,
  listDirectory,
  readFileSafe,
  restoreTrashItem,
  searchFilesSafe,
  writeFileSafe,
} from './filesystem.ts';
import { executeCliCommandSafe } from './cli.ts';
import {
  controlDesktopWindows,
  desktopClipboard,
  getDesktopSystemInfo,
  listDesktopProcesses,
  openDesktopTarget,
} from './desktopOs.ts';
import { downloadWebFile, extractWebLinks, fetchWebSnapshot } from './webBrowser.ts';
import { callExternalMcpTool } from './mcpClient.ts';

export interface ToolMeta {
  capabilityKey: CapabilityKey;
  riskLevel: RiskLevel;
  serverId: string;
  external?: {
    server: McpServerConfig;
    externalToolName: string;
  };
}

export const TOOL_METADATA: Record<string, ToolMeta> = {
  list_directory: { capabilityKey: 'listAndFind', riskLevel: 'low', serverId: 'sophia-filesystem' },
  find_files: { capabilityKey: 'listAndFind', riskLevel: 'low', serverId: 'sophia-filesystem' },
  search_in_files: { capabilityKey: 'listAndFind', riskLevel: 'low', serverId: 'sophia-filesystem' },
  read_file: { capabilityKey: 'readFile', riskLevel: 'low', serverId: 'sophia-filesystem' },
  write_file: { capabilityKey: 'createOrEditFile', riskLevel: 'medium', serverId: 'sophia-filesystem' },
  edit_file_replace: { capabilityKey: 'createOrEditFile', riskLevel: 'medium', serverId: 'sophia-filesystem' },
  delete_file: { capabilityKey: 'deleteFile', riskLevel: 'high', serverId: 'sophia-filesystem' },
  run_cli_command: { capabilityKey: 'runCli', riskLevel: 'high', serverId: 'sophia-cli-runner' },
  list_trash: { capabilityKey: 'listAndFind', riskLevel: 'low', serverId: 'sophia-trash-audit' },
  restore_trash_item: { capabilityKey: 'createOrEditFile', riskLevel: 'medium', serverId: 'sophia-trash-audit' },
  desktop_system_info: { capabilityKey: 'listAndFind', riskLevel: 'low', serverId: 'sophia-desktop-os' },
  desktop_list_processes: { capabilityKey: 'listAndFind', riskLevel: 'low', serverId: 'sophia-desktop-os' },
  desktop_clipboard: { capabilityKey: 'createOrEditFile', riskLevel: 'medium', serverId: 'sophia-desktop-os' },
  desktop_open_target: { capabilityKey: 'runCli', riskLevel: 'high', serverId: 'sophia-desktop-os' },
  desktop_windows_control: { capabilityKey: 'runCli', riskLevel: 'high', serverId: 'sophia-desktop-os' },
  web_fetch_snapshot: { capabilityKey: 'runMcpTool', riskLevel: 'low', serverId: 'sophia-web-browser' },
  web_extract_links: { capabilityKey: 'runMcpTool', riskLevel: 'low', serverId: 'sophia-web-browser' },
  web_download_file: { capabilityKey: 'createOrEditFile', riskLevel: 'medium', serverId: 'sophia-web-browser' },
};

const SOCIAL_BROWSER_BUILTIN_TOOLS = new Set<string>([
  'list_directory',
  'find_files',
  'search_in_files',
  'read_file',
  'write_file',
  'edit_file_replace',
  'delete_file',
  'list_trash',
  'restore_trash_item',
  'web_fetch_snapshot',
  'web_extract_links',
  'web_download_file',
  'desktop_open_target',
]);

const BROWSER_EXT_TOOL_PATTERN =
  /(browser|playwright|puppeteer|chrome|chromium|navigate|click|type|fill|upload|file_chooser|screenshot|snapshot|tab|page|scroll|press|hover|select_option|evaluate|cookie|storage|wait_for)/i;

export function isToolAllowedForProfile(name: string, profile: AgentProfile): boolean {
  if (profile !== 'social_browser') return true;
  if (SOCIAL_BROWSER_BUILTIN_TOOLS.has(name)) return true;
  if (name.startsWith('ext_') && BROWSER_EXT_TOOL_PATTERN.test(name)) return true;
  return false;
}

const ALL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'list_directory',
    description: 'Lista pastas e arquivos dentro de um diretório permitido do PC.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Caminho relativo ou absoluto do diretório. Use "." para a raiz principal.',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'find_files',
    description: 'Busca arquivos ou pastas recursivamente pelo nome ou extensão.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Parte do nome ou extensão (ex: ".ts", "fatura").',
        },
        baseDir: {
          type: Type.STRING,
          description: 'Pasta inicial opcional. Padrão ".".',
        },
        maxResults: {
          type: Type.INTEGER,
          description: 'Limite máximo de resultados (padrão 25).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'search_in_files',
    description: 'Procura texto dentro dos arquivos e retorna linha e trecho.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Texto a procurar dentro dos arquivos.',
        },
        baseDir: {
          type: Type.STRING,
          description: 'Pasta inicial opcional.',
        },
        maxResults: {
          type: Type.INTEGER,
          description: 'Limite máximo de ocorrências (padrão 25).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_file',
    description:
      'Lê conteúdo de um arquivo de texto. Em arquivos grandes, informe startLine e endLine para economizar tokens.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Caminho do arquivo a ler.',
        },
        startLine: {
          type: Type.INTEGER,
          description: 'Linha inicial (1-indexed, opcional).',
        },
        endLine: {
          type: Type.INTEGER,
          description: 'Linha final opcional (máx 400 linhas por leitura).',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Cria um arquivo novo ou substitui todo o conteúdo de um arquivo existente.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Caminho do arquivo a criar ou atualizar.',
        },
        content: {
          type: Type.STRING,
          description: 'Conteúdo completo a gravar no arquivo.',
        },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file_replace',
    description: 'Edita um arquivo existente substituindo um trecho exato por um novo texto.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Caminho do arquivo a editar.',
        },
        oldText: {
          type: Type.STRING,
          description: 'Trecho exato existente no arquivo.',
        },
        newText: {
          type: Type.STRING,
          description: 'Novo trecho que substituirá oldText.',
        },
      },
      required: ['path', 'oldText', 'newText'],
    },
  },
  {
    name: 'delete_file',
    description: 'Apaga um arquivo (envia para a lixeira segura se softDeleteToTrash estiver ativo).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Caminho do arquivo a apagar.',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'run_cli_command',
    description: 'Executa um comando CLI no terminal do diretório autorizado (sem operadores de shell).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: {
          type: Type.STRING,
          description: 'Comando e argumentos (ex: "ls -la", "node -v", "git status").',
        },
        cwd: {
          type: Type.STRING,
          description: 'Diretório de trabalho opcional.',
        },
      },
      required: ['command'],
    },
  },
  {
    name: 'list_trash',
    description: 'Lista todos os arquivos salvos na lixeira segura que podem ser restaurados.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'restore_trash_item',
    description: 'Restaura um arquivo da lixeira segura pelo seu ID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        trashId: {
          type: Type.STRING,
          description: 'ID do item na lixeira.',
        },
      },
      required: ['trashId'],
    },
  },
  {
    name: 'desktop_system_info',
    description: 'Retorna OS, RAM, CPUs e pastas padrão (Desktop, Documentos, Downloads).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'desktop_list_processes',
    description: 'Lista processos ativos no PC com PID e uso de memória.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter: { type: Type.STRING, description: 'Filtro opcional pelo nome do processo.' },
        limit: { type: Type.INTEGER, description: 'Quantidade máxima (padrão 20).' },
      },
    },
  },
  {
    name: 'desktop_clipboard',
    description: 'Lê ou grava texto na área de transferência (Clipboard) do PC.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: '"read" para ler ou "write" para gravar.' },
        text: { type: Type.STRING, description: 'Texto a copiar quando action="write".' },
      },
      required: ['action'],
    },
  },
  {
    name: 'desktop_open_target',
    description: 'Abre um arquivo, pasta permitida ou URL https:// no app padrão do Windows/PC.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: { type: Type.STRING, description: 'Caminho do arquivo/pasta ou URL https://.' },
      },
      required: ['target'],
    },
  },
  {
    name: 'desktop_windows_control',
    description:
      'Automação Windows 10/11: lista janelas abertas ("list_windows"), foca janela ("focus_window") ou envia notificação ("notify").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: '"list_windows", "focus_window" ou "notify".',
        },
        titleOrFilter: {
          type: Type.STRING,
          description: 'Título/filtro da janela ou título da notificação.',
        },
        message: {
          type: Type.STRING,
          description: 'Corpo da mensagem quando action="notify".',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'web_fetch_snapshot',
    description:
      'Navegador leve econômico: acessa URL pública e retorna texto limpo e links principais.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: 'URL pública começando com https:// ou http://.' },
        maxChars: { type: Type.INTEGER, description: 'Limite de caracteres do snapshot (padrão 3500).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'web_extract_links',
    description: 'Extrai e filtra links de uma página web pública.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: 'URL pública da página.' },
        filter: { type: Type.STRING, description: 'Palavra-chave opcional para filtrar links.' },
        maxLinks: { type: Type.INTEGER, description: 'Quantidade máxima de links (padrão 25).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'web_download_file',
    description:
      'Baixa um arquivo diretamente de uma URL pública (http/https) para o Workspace (pasta downloads/) ou caminho de destino especificado no PC.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description: 'URL pública direta do arquivo começando com https:// ou http://.',
        },
        destinationPath: {
          type: Type.STRING,
          description:
            'Pasta ou caminho completo de destino opcional. Se omitido, salva em downloads/ dentro do Workspace.',
        },
        filename: {
          type: Type.STRING,
          description: 'Nome opcional do arquivo salvo (se omitido, detecta automaticamente pela URL ou cabeçalho).',
        },
      },
      required: ['url'],
    },
  },
];

export function getToolMeta(name: string): ToolMeta | undefined {
  if (TOOL_METADATA[name]) {
    return TOOL_METADATA[name];
  }
  const servers = loadMcpServers();
  for (const server of servers) {
    if (server.builtin || !server.enabled) continue;
    const found = server.tools.find((t) => t.name === name);
    if (found) {
      return {
        capabilityKey: found.capabilityKey || 'runMcpTool',
        riskLevel: found.riskLevel || 'high',
        serverId: server.id,
        external: {
          server,
          externalToolName: found.externalName || found.name,
        },
      };
    }
  }
  return undefined;
}

function toGeminiType(raw: unknown): Type {
  const s = String(raw || 'object').toUpperCase();
  if (s === 'STRING') return Type.STRING;
  if (s === 'NUMBER') return Type.NUMBER;
  if (s === 'INTEGER') return Type.INTEGER;
  if (s === 'BOOLEAN') return Type.BOOLEAN;
  if (s === 'ARRAY') return Type.ARRAY;
  return Type.OBJECT;
}

function toGeminiSchema(raw: unknown): Schema {
  if (!raw || typeof raw !== 'object') {
    return { type: Type.OBJECT, properties: {} };
  }
  const obj = raw as Record<string, unknown>;
  const out: Schema = {
    type: toGeminiType(obj.type),
  };
  if (typeof obj.description === 'string') out.description = obj.description;
  if (Array.isArray(obj.required)) {
    out.required = obj.required.map((r) => String(r));
  }
  if (obj.properties && typeof obj.properties === 'object') {
    const props: Record<string, Schema> = {};
    for (const [pk, pv] of Object.entries(obj.properties as Record<string, unknown>)) {
      props[pk] = toGeminiSchema(pv);
    }
    out.properties = props;
  }
  if (obj.items && typeof obj.items === 'object') {
    out.items = toGeminiSchema(obj.items);
  }
  return out;
}

function getExternalDeclarations(servers: McpServerConfig[]): FunctionDeclaration[] {
  const decls: FunctionDeclaration[] = [];
  for (const server of servers) {
    if (server.builtin || !server.enabled) continue;
    for (const tool of server.tools) {
      decls.push({
        name: tool.name,
        description: tool.description || tool.name,
        parameters: toGeminiSchema(tool.inputSchema),
      });
    }
  }
  return decls;
}

export function getActiveGeminiDeclarations(profile: AgentProfile = 'general'): FunctionDeclaration[] {
  const servers = loadMcpServers();
  const policy = loadPolicy();
  if (getCapabilityDecision('runMcpTool', policy) === 'deny') {
    return [];
  }
  const enabledIds = new Set(servers.filter((s) => s.enabled).map((s) => s.id));
  const builtinDecls = ALL_DECLARATIONS.filter((decl) => {
    const toolName = decl.name || '';
    if (!isToolAllowedForProfile(toolName, profile)) return false;
    const meta = toolName ? TOOL_METADATA[toolName] : undefined;
    if (!meta) return false;
    if (profile === 'social_browser') {
      // Allow browser URL launcher even if generic CLI capability is restricted
      if (toolName === 'desktop_open_target') {
        return getCapabilityDecision('runMcpTool', policy) !== 'deny';
      }
    } else if (!enabledIds.has(meta.serverId)) {
      return false;
    }
    return getCapabilityDecision(meta.capabilityKey, policy) !== 'deny';
  });

  const externalDecls = getExternalDeclarations(servers).filter((decl) =>
    isToolAllowedForProfile(decl.name || '', profile)
  );

  return [...builtinDecls, ...externalDecls];
}

function toJsonSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }
  const obj = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'type' && typeof v === 'string') {
      out[k] = v.toLowerCase();
    } else if (k === 'properties' && v && typeof v === 'object') {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] = toJsonSchema(pv);
      }
      out[k] = props;
    } else if (k === 'items' && v && typeof v === 'object') {
      out[k] = toJsonSchema(v);
    } else {
      out[k] = v;
    }
  }
  if (!out.type) out.type = 'object';
  return out;
}

export function getActiveOpenAiTools(profile: AgentProfile = 'general') {
  return getActiveGeminiDeclarations(profile).map((decl) => ({
    type: 'function' as const,
    function: {
      name: decl.name || '',
      description: decl.description || '',
      parameters: toJsonSchema(decl.parameters),
    },
  }));
}

export function getActiveAnthropicTools(profile: AgentProfile = 'general') {
  return getActiveGeminiDeclarations(profile).map((decl) => ({
    name: decl.name || '',
    description: decl.description || '',
    input_schema: toJsonSchema(decl.parameters),
  }));
}

export async function executeMcpTool(
  name: string,
  args: Record<string, unknown>,
  actor: 'user' | 'agent',
  options?: { compact?: boolean }
): Promise<unknown> {
  const compact = Boolean(options?.compact);

  const runTool = async (): Promise<unknown> => {
  switch (name) {
    case 'list_directory': {
      const res = listDirectory(String(args.path || '.'));
      if (!compact) return res;
      const sliced = res.entries.slice(0, 80);
      return {
        dir: res.currentPath,
        total: res.entries.length,
        truncated: res.entries.length > 80,
        entries: sliced.map((e) => ({
          n: e.name,
          t: e.type === 'directory' ? 'dir' : 'file',
          ...(e.type === 'file' ? { s: e.size } : {}),
          ...(e.isProtected ? { protected: true } : {}),
        })),
      };
    }
    case 'find_files': {
      const limit = compact
        ? Math.min(40, Math.max(1, Number(args.maxResults) || 25))
        : Math.min(100, Math.max(1, Number(args.maxResults) || 60));
      const matches = searchFilesSafe(
        String(args.query || ''),
        'name',
        args.baseDir ? String(args.baseDir) : undefined,
        limit
      );
      if (!compact) return { matches };
      return {
        total: matches.length,
        matches: matches.map((m) => ({
          p: m.relativePath || m.path,
          t: m.type,
          ...(m.type === 'file' ? { s: m.size } : {}),
        })),
      };
    }
    case 'search_in_files': {
      const limit = compact
        ? Math.min(40, Math.max(1, Number(args.maxResults) || 25))
        : Math.min(100, Math.max(1, Number(args.maxResults) || 60));
      const matches = searchFilesSafe(
        String(args.query || ''),
        'content',
        args.baseDir ? String(args.baseDir) : undefined,
        limit
      );
      if (!compact) return { matches };
      return {
        total: matches.length,
        matches: matches.map((m) => ({
          p: m.relativePath || m.path,
          l: m.lineNumber,
          s: m.snippet,
        })),
      };
    }
    case 'read_file': {
      const startLine =
        typeof args.startLine === 'number' && Number.isFinite(args.startLine)
          ? args.startLine
          : undefined;
      const endLine =
        typeof args.endLine === 'number' && Number.isFinite(args.endLine)
          ? args.endLine
          : undefined;

      const res = readFileSafe(
        String(args.path || ''),
        compact || startLine !== undefined || endLine !== undefined
          ? { startLine, endLine, maxLines: compact ? 150 : 400 }
          : undefined
      );
      if (!compact) return res;
      return {
        path: res.relativePath || res.path,
        size: res.size,
        totalLines: res.totalLines,
        range: `${res.startLine}-${res.endLine}`,
        truncated: res.truncated,
        content: res.content,
      };
    }
    case 'write_file': {
      return writeFileSafe(String(args.path || ''), String(args.content ?? ''), actor);
    }
    case 'edit_file_replace': {
      return editFileReplaceSafe(
        String(args.path || ''),
        String(args.oldText ?? ''),
        String(args.newText ?? ''),
        actor
      );
    }
    case 'delete_file': {
      return deleteFileSafe(String(args.path || ''), actor);
    }
    case 'run_cli_command': {
      const res = await executeCliCommandSafe(
        String(args.command || ''),
        args.cwd ? String(args.cwd) : undefined,
        actor
      );
      if (!compact) return res;
      return {
        exitCode: res.exitCode,
        cwd: res.cwd,
        stdout: res.stdout.length > 2400 ? `${res.stdout.slice(0, 2400)}\n...(truncado)` : res.stdout,
        stderr: res.stderr.length > 1000 ? `${res.stderr.slice(0, 1000)}\n...(truncado)` : res.stderr,
      };
    }
    case 'list_trash': {
      const items = loadTrashItems();
      if (!compact) return { items };
      return {
        items: items.slice(0, 30).map((i) => ({
          id: i.id,
          name: i.originalName,
          path: i.originalPath,
          size: i.size,
        })),
      };
    }
    case 'restore_trash_item': {
      return restoreTrashItem(String(args.trashId || ''), actor);
    }
    case 'desktop_system_info': {
      return getDesktopSystemInfo();
    }
    case 'desktop_list_processes': {
      return listDesktopProcesses(
        args.filter ? String(args.filter) : undefined,
        typeof args.limit === 'number' ? args.limit : 20
      );
    }
    case 'desktop_clipboard': {
      const action = args.action === 'write' ? 'write' : 'read';
      return desktopClipboard(
        action,
        args.text !== undefined ? String(args.text) : undefined,
        actor
      );
    }
    case 'desktop_open_target': {
      return openDesktopTarget(String(args.target || ''), actor);
    }
    case 'desktop_windows_control': {
      const action =
        args.action === 'focus_window'
          ? 'focus_window'
          : args.action === 'notify'
            ? 'notify'
            : 'list_windows';
      return controlDesktopWindows(
        action,
        args.titleOrFilter ? String(args.titleOrFilter) : undefined,
        args.message ? String(args.message) : undefined,
        actor
      );
    }
    case 'web_fetch_snapshot': {
      return fetchWebSnapshot(
        String(args.url || ''),
        typeof args.maxChars === 'number' ? args.maxChars : compact ? 3200 : 6000
      );
    }
    case 'web_extract_links': {
      return extractWebLinks(
        String(args.url || ''),
        args.filter ? String(args.filter) : undefined,
        typeof args.maxLinks === 'number' ? args.maxLinks : 25
      );
    }
    case 'web_download_file': {
      return downloadWebFile(
        String(args.url || ''),
        args.destinationPath ? String(args.destinationPath) : undefined,
        args.filename ? String(args.filename) : undefined,
        actor
      );
    }
    default: {
      const meta = getToolMeta(name);
      if (meta?.external) {
        return callExternalMcpTool(
          meta.external.server,
          meta.external.externalToolName,
          args,
          actor,
          compact
        );
      }
      throw new Error(`Ferramenta MCP desconhecida: ${name}`);
    }
  }
  };

  try {
    return await runTool();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const detail = err instanceof Error ? err.stack || err.message : String(err);
    const targetHint =
      String(args.path || args.command || args.url || args.target || args.query || '').trim() ||
      name;
    recordErrorLog({
      source: 'mcp',
      title: `MCP: ${name}`,
      message,
      detail,
      target: `${name} → ${targetHint}`.slice(0, 200),
    });
    throw err;
  }
}
