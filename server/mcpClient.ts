import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { McpServerConfig, McpToolSpec } from '../src/types.ts';
import { appendAuditLog } from './storage.ts';

interface CachedConnection {
  client: Client;
  signature: string;
}

const activeConnections = new Map<string, CachedConnection>();

function splitCommandArgs(commandLine: string): { command: string; args: string[] } {
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < commandLine.length; i += 1) {
    const ch = commandLine[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        parts.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) parts.push(current);

  if (parts.length === 0) {
    throw new Error('Comando do servidor MCP vazio.');
  }
  return { command: parts[0], args: parts.slice(1) };
}

export function makeExternalToolAlias(serverId: string, rawToolName: string): string {
  const shortServer = serverId
    .replace(/^custom-/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 10);
  const safeTool = rawToolName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const full = `ext_${shortServer}__${safeTool}`;
  return full.slice(0, 64);
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout (${ms}ms): ${label}`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function connectMcpClient(server: McpServerConfig): Promise<Client> {
  const signature = `${server.transport}::${server.commandOrUrl}`;
  const existing = activeConnections.get(server.id);
  if (existing && existing.signature === signature) {
    return existing.client;
  }

  if (existing) {
    await disconnectExternalMcpServer(server.id);
  }

  const client = new Client(
    { name: 'soph_I.A-desktop', version: '1.0.0' },
    { capabilities: {} }
  );

  if (server.transport === 'stdio') {
    const { command, args } = splitCommandArgs(server.commandOrUrl);
    const transport = new StdioClientTransport({
      command,
      args,
      stderr: 'pipe',
    });
    await withTimeout(client.connect(transport), 15000, `conectar stdio (${server.name})`);
  } else {
    const url = new URL(server.commandOrUrl);
    try {
      const streamTransport = new StreamableHTTPClientTransport(url);
      await withTimeout(
        client.connect(streamTransport),
        12000,
        `conectar Streamable HTTP (${server.name})`
      );
    } catch {
      const sseTransport = new SSEClientTransport(url);
      await withTimeout(client.connect(sseTransport), 12000, `conectar SSE (${server.name})`);
    }
  }

  activeConnections.set(server.id, { client, signature });
  return client;
}

export async function disconnectExternalMcpServer(serverId: string): Promise<void> {
  const existing = activeConnections.get(serverId);
  if (!existing) return;
  activeConnections.delete(serverId);
  try {
    await existing.client.close();
  } catch {
    // ignore close error
  }
}

export async function disconnectAllExternalMcpServers(): Promise<void> {
  const ids = Array.from(activeConnections.keys());
  await Promise.all(ids.map((id) => disconnectExternalMcpServer(id)));
}

export async function syncExternalMcpServer(server: McpServerConfig): Promise<McpToolSpec[]> {
  if (server.builtin) return server.tools;
  const client = await connectMcpClient(server);
  const res = await withTimeout(client.listTools(), 12000, `listar tools de ${server.name}`);
  const tools: McpToolSpec[] = (res.tools || []).map((t) => ({
    name: makeExternalToolAlias(server.id, t.name),
    externalName: t.name,
    description: `[${server.name}] ${t.description || t.name}`.slice(0, 240),
    capabilityKey: 'runMcpTool',
    riskLevel: 'high',
    inputSchema: (t.inputSchema as Record<string, unknown>) || { type: 'object', properties: {} },
  }));

  appendAuditLog({
    actor: 'user',
    action: 'sync_mcp_server',
    target: server.name,
    status: 'allowed',
    detail: `${tools.length} ferramenta(s) descoberta(s) via @modelcontextprotocol/sdk`,
  });

  return tools;
}

export async function callExternalMcpTool(
  server: McpServerConfig,
  externalToolName: string,
  args: Record<string, unknown>,
  actor: 'user' | 'agent',
  compact = true
): Promise<unknown> {
  let client: Client;
  try {
    client = await connectMcpClient(server);
  } catch (err) {
    await disconnectExternalMcpServer(server.id);
    throw err;
  }

  try {
    const result = await withTimeout(
      client.callTool({ name: externalToolName, arguments: args }),
      25000,
      `${server.name}.${externalToolName}`
    );

    const blocks = Array.isArray(result.content) ? result.content : [];
    const textParts: string[] = [];
    for (const block of blocks) {
      if (block && typeof block === 'object' && 'type' in block) {
        if (block.type === 'text' && 'text' in block) {
          textParts.push(String(block.text || ''));
        } else {
          textParts.push(JSON.stringify(block));
        }
      }
    }

    const combinedText = textParts.join('\n').trim();
    const maxLen = compact ? 4500 : 12000;
    const outputText =
      combinedText.length > maxLen
        ? `${combinedText.slice(0, maxLen)}\n...(saída MCP truncada para economizar tokens)`
        : combinedText;

    appendAuditLog({
      actor,
      action: `mcp:${server.name}:${externalToolName}`,
      target: JSON.stringify(args).slice(0, 120),
      status: result.isError ? 'error' : 'allowed',
      detail: result.isError ? outputText.slice(0, 200) : 'Tool MCP executada com sucesso',
    });

    if (result.isError) {
      throw new Error(outputText || `Erro na ferramenta MCP ${externalToolName}`);
    }

    return {
      server: server.name,
      tool: externalToolName,
      content: outputText || JSON.stringify(result.structuredContent || { ok: true }),
    };
  } catch (err) {
    // Drop possibly stale connection on failure so next try reconnects cleanly
    await disconnectExternalMcpServer(server.id);
    throw err;
  }
}
