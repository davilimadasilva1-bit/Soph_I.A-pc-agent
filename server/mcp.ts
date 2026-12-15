import { Type, type FunctionDeclaration } from '@google/genai';
import type { CapabilityKey, RiskLevel } from '../src/types.ts';
import { loadMcpServers, loadTrashItems } from './storage.ts';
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

export interface ToolMeta {
  capabilityKey: CapabilityKey;
  riskLevel: RiskLevel;
  serverId: string;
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
};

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
          description: 'Parte do nome do arquivo ou extensão (ex: ".ts", "fatura", "config").',
        },
        baseDir: {
          type: Type.STRING,
          description: 'Pasta inicial opcional. Padrão ".".',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'search_in_files',
    description: 'Procura uma palavra ou trecho de texto dentro do conteúdo dos arquivos.',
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
      },
      required: ['query'],
    },
  },
  {
    name: 'read_file',
    description: 'Lê o conteúdo completo de um arquivo de texto.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Caminho do arquivo a ler.',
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
];

export function getActiveGeminiDeclarations(): FunctionDeclaration[] {
  const servers = loadMcpServers();
  const enabledIds = new Set(servers.filter((s) => s.enabled).map((s) => s.id));
  return ALL_DECLARATIONS.filter((decl) => {
    const meta = decl.name ? TOOL_METADATA[decl.name] : undefined;
    return meta ? enabledIds.has(meta.serverId) : false;
  });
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
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function getActiveOpenAiTools() {
  return getActiveGeminiDeclarations().map((decl) => ({
    type: 'function' as const,
    function: {
      name: decl.name || '',
      description: decl.description || '',
      parameters: toJsonSchema(decl.parameters),
    },
  }));
}

export function getActiveAnthropicTools() {
  return getActiveGeminiDeclarations().map((decl) => ({
    name: decl.name || '',
    description: decl.description || '',
    input_schema: toJsonSchema(decl.parameters),
  }));
}

export async function executeMcpTool(
  name: string,
  args: Record<string, unknown>,
  actor: 'user' | 'agent'
): Promise<unknown> {
  switch (name) {
    case 'list_directory': {
      return listDirectory(String(args.path || '.'));
    }
    case 'find_files': {
      return {
        matches: searchFilesSafe(
          String(args.query || ''),
          'name',
          args.baseDir ? String(args.baseDir) : undefined
        ),
      };
    }
    case 'search_in_files': {
      return {
        matches: searchFilesSafe(
          String(args.query || ''),
          'content',
          args.baseDir ? String(args.baseDir) : undefined
        ),
      };
    }
    case 'read_file': {
      return readFileSafe(String(args.path || ''));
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
      return executeCliCommandSafe(
        String(args.command || ''),
        args.cwd ? String(args.cwd) : undefined,
        actor
      );
    }
    case 'list_trash': {
      return { items: loadTrashItems() };
    }
    case 'restore_trash_item': {
      return restoreTrashItem(String(args.trashId || ''), actor);
    }
    default:
      throw new Error(`Ferramenta MCP desconhecida: ${name}`);
  }
}
