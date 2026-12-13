import crypto from 'crypto';
import fs from 'fs';
import { GoogleGenAI, type Content, type FunctionCall, type Part } from '@google/genai';
import type {
  AgentTraceStep,
  PendingApproval,
  PermissionAction,
} from '../src/types.ts';
import { appendAuditLog, loadMcpServers, loadPolicy } from './storage.ts';
import { getCapabilityDecision, isExtensionProtected, resolveTargetPath } from './policy.ts';
import { readFileSafe } from './filesystem.ts';
import { TOOL_METADATA, executeMcpTool, getActiveGeminiDeclarations } from './mcp.ts';
import { getPrimaryApiKey, loadVault } from './vaultStorage.ts';

const ALLOWED_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);

interface PendingSessionState {
  approval: PendingApproval;
  model: string;
  contents: Content[];
  currentCall: FunctionCall;
  remainingCalls: FunctionCall[];
  collectedResponses: Part[];
  traces: AgentTraceStep[];
}

const pendingStore = new Map<string, PendingSessionState>();

function resolveGeminiApiKey(): string {
  // 1. Check primary key configured in vault
  try {
    const primary = getPrimaryApiKey('gemini');
    if (primary && primary.encryptedKey && !primary.encryptedKey.startsWith('AIzaSyDemoKey')) {
      return primary.encryptedKey;
    }
  } catch {
    // continue
  }

  // 2. Check process.env.GEMINI_API_KEY
  const envKey = process.env.GEMINI_API_KEY;
  if (envKey && envKey !== 'MY_GEMINI_API_KEY') {
    return envKey;
  }

  // 3. Fallback to any non-demo gemini key in vault
  try {
    const list = loadVault();
    const anyGemini = list.find(
      (k) => k.provider === 'gemini' && k.encryptedKey && !k.encryptedKey.startsWith('AIzaSyDemoKey')
    );
    if (anyGemini) {
      return anyGemini.encryptedKey;
    }
  } catch {
    // continue
  }

  throw new Error(
    'GEMINI_API_KEY não configurada. Defina sua chave como Principal em "Chaves de API" no menu lateral ou configure a GEMINI_API_KEY.'
  );
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildSystemInstruction(): string {
  const policy = loadPolicy();
  const mcpServers = loadMcpServers().filter((s) => s.enabled);

  return [
    'Você é a soph_I.A (grafada exatamente como soph_I.A), uma assistente técnica e agente autônoma de IA para gerenciamento de arquivos locais de PC, MCP e terminal CLI.',
    'Identidade mandatória: Seu nome é unicamente soph_I.A. NUNCA se chame de Kerno ou de qualquer outro nome. Ao cumprimentar ou falar sobre si mesma, diga sempre que é a soph_I.A.',
    'Responda sempre em Português (Brasil), de forma direta, precisa e clara.',
    `Escopo atual configurado: ${policy.scopeMode}.`,
    `Pastas autorizadas: ${policy.allowedRoots.join(', ')}.`,
    `Extensões protegidas: ${policy.protectedExtensions.join(', ')}.`,
    `Lixeira segura ao apagar (softDeleteToTrash): ${policy.limits.softDeleteToTrash ? 'Ativada' : 'Desativada'}.`,
    `Servidores MCP ativos: ${mcpServers.map((s) => s.name).join(', ') || 'Nenhum'}.`,
    'Política de permissões atual:',
    `- Listar e buscar arquivos: ${policy.capabilities.listAndFind}`,
    `- Ler arquivos: ${policy.capabilities.readFile}`,
    `- Criar e editar arquivos: ${policy.capabilities.createOrEditFile}`,
    `- Apagar arquivos: ${policy.capabilities.deleteFile}`,
    `- Executar comandos CLI: ${policy.capabilities.runCli}`,
    'Regras obrigatórias:',
    '1. Identifique-se sempre como soph_I.A.',
    '2. Sempre use as ferramentas disponíveis para inspecionar pastas, localizar arquivos, ler conteúdo, editar ou apagar — nunca invente caminhos ou conteúdos que você não leu.',
    '3. Antes de editar um arquivo existente, leia-o com read_file quando possível para garantir alterações precisas.',
    '4. Se uma ferramenta retornar erro de permissão negada ou bloqueio de segurança, explique exatamente qual regra/limitação nas Configurações impediu a ação e não tente contorná-la.',
    '5. Ao concluir uma tarefa, informe resumidamente os caminhos exatos modificados ou encontrados.',
  ].join('\n');
}

function buildPendingApproval(call: FunctionCall): PendingApproval {
  const name = call.name || 'unknown_tool';
  const args = (call.args || {}) as Record<string, unknown>;
  const meta = TOOL_METADATA[name] || {
    capabilityKey: 'runMcpTool',
    riskLevel: 'medium',
    serverId: 'custom',
  };

  let target = String(args.path || args.command || args.trashId || args.query || '.');
  let summary = `Executar ${name}`;
  let previewBefore: string | undefined;
  let previewAfter: string | undefined;

  if (name === 'write_file') {
    const filePath = String(args.path || '');
    const newContent = String(args.content ?? '');
    summary = `Gravar arquivo: ${filePath}`;
    previewAfter = newContent.slice(0, 2500);
    try {
      const existing = readFileSafe(filePath);
      previewBefore = existing.content.slice(0, 2500);
      summary = `Sobrescrever arquivo existente: ${existing.relativePath}`;
    } catch {
      summary = `Criar novo arquivo: ${filePath}`;
    }
  } else if (name === 'edit_file_replace') {
    const filePath = String(args.path || '');
    const oldText = String(args.oldText ?? '');
    const newText = String(args.newText ?? '');
    summary = `Editar trecho em: ${filePath}`;
    try {
      const existing = readFileSafe(filePath);
      previewBefore = existing.content.slice(0, 2500);
      previewAfter = existing.content.replace(oldText, newText).slice(0, 2500);
    } catch {
      previewBefore = oldText;
      previewAfter = newText;
    }
  } else if (name === 'delete_file') {
    const filePath = String(args.path || '');
    summary = `Apagar arquivo: ${filePath}`;
    try {
      const existing = readFileSafe(filePath);
      previewBefore = existing.content.slice(0, 1500);
      target = existing.path;
    } catch {
      // ignore if unreadable
    }
  } else if (name === 'run_cli_command') {
    const cmd = String(args.command || '');
    summary = `Executar comando CLI: ${cmd}`;
    target = cmd;
  } else if (name === 'restore_trash_item') {
    summary = `Restaurar arquivo da lixeira (ID: ${String(args.trashId || '')})`;
  }

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    toolName: name,
    capabilityKey: meta.capabilityKey,
    riskLevel: meta.riskLevel,
    summary,
    target,
    args,
    previewBefore,
    previewAfter,
  };
}

function precheckSecurity(call: FunctionCall): string | null {
  const name = call.name || '';
  const args = (call.args || {}) as Record<string, unknown>;
  const policy = loadPolicy();

  if (
    name === 'list_directory' ||
    name === 'read_file' ||
    name === 'write_file' ||
    name === 'edit_file_replace' ||
    name === 'delete_file'
  ) {
    const targetPath = String(args.path || '.');
    const check = resolveTargetPath(targetPath, policy);
    if (!check.ok) {
      return check.reason || 'Caminho não permitido pelas Configurações.';
    }
    if (
      (name === 'write_file' || name === 'edit_file_replace' || name === 'delete_file') &&
      isExtensionProtected(check.resolvedPath, policy)
    ) {
      return `Arquivo protegido por extensão nas Configurações (${check.resolvedPath}).`;
    }
  }

  if (name === 'run_cli_command') {
    const raw = String(args.command || '').trim();
    if (!raw) return 'Comando vazio.';
    if (/[;&|`$><\n\r]/.test(raw)) {
      return 'Operadores de shell (;|&$`><) bloqueados pela política de segurança.';
    }
    const bin = raw.split(/\s+/)[0]?.toLowerCase() || '';
    if (policy.limits.cliBlocklist.some((b) => b.trim().toLowerCase() === bin)) {
      return `Comando "${bin}" está bloqueado nas Configurações.`;
    }
    if (
      policy.limits.cliMode === 'allowlist' &&
      !policy.limits.cliAllowlist.some((a) => a.trim().toLowerCase() === bin)
    ) {
      return `Comando "${bin}" não está na lista permitida (modo allowlist).`;
    }
  }

  return null;
}

export interface AgentTurnOutput {
  status: 'completed' | 'awaiting_approval';
  text: string;
  model: string;
  traces: AgentTraceStep[];
  pendingApproval?: PendingApproval;
}

async function processToolQueue(
  ai: GoogleGenAI,
  model: string,
  contents: Content[],
  calls: FunctionCall[],
  collectedResponses: Part[],
  traces: AgentTraceStep[]
): Promise<
  | { paused: true; output: AgentTurnOutput }
  | { paused: false; nextContents: Content[] }
> {
  const policy = loadPolicy();

  for (let i = 0; i < calls.length; i += 1) {
    const call = calls[i];
    const name = call.name || 'unknown_tool';
    const args = (call.args || {}) as Record<string, unknown>;
    const meta = TOOL_METADATA[name];

    if (!meta) {
      const errResult = { error: `Ferramenta desconhecida: ${name}` };
      collectedResponses.push({
        functionResponse: { id: call.id, name, response: errResult },
      });
      traces.push({
        id: crypto.randomUUID(),
        toolName: name,
        args,
        status: 'error',
        resultSummary: errResult.error,
        timestamp: new Date().toISOString(),
      });
      continue;
    }

    // Check capability permission
    const capDecision: PermissionAction = getCapabilityDecision(meta.capabilityKey, policy);
    const mcpOverallDecision: PermissionAction = getCapabilityDecision('runMcpTool', policy);
    const effectiveDecision: PermissionAction =
      capDecision === 'deny' || mcpOverallDecision === 'deny'
        ? 'deny'
        : capDecision === 'ask' || mcpOverallDecision === 'ask'
          ? 'ask'
          : 'allow';

    // Run deterministic security/path check first
    const securityBlock = precheckSecurity(call);
    if (securityBlock) {
      appendAuditLog({
        actor: 'agent',
        action: name,
        target: String(args.path || args.command || '.'),
        status: 'denied',
        detail: securityBlock,
      });
      collectedResponses.push({
        functionResponse: { id: call.id, name, response: { error: securityBlock } },
      });
      traces.push({
        id: crypto.randomUUID(),
        toolName: name,
        args,
        status: 'denied',
        resultSummary: securityBlock,
        timestamp: new Date().toISOString(),
      });
      continue;
    }

    if (effectiveDecision === 'deny') {
      const reason = `Ação "${name}" bloqueada pela política (${meta.capabilityKey} = Bloqueado).`;
      appendAuditLog({
        actor: 'agent',
        action: name,
        target: String(args.path || args.command || '.'),
        status: 'denied',
        detail: reason,
      });
      collectedResponses.push({
        functionResponse: { id: call.id, name, response: { error: reason } },
      });
      traces.push({
        id: crypto.randomUUID(),
        toolName: name,
        args,
        status: 'denied',
        resultSummary: reason,
        timestamp: new Date().toISOString(),
      });
      continue;
    }

    if (effectiveDecision === 'ask') {
      const approval = buildPendingApproval(call);
      appendAuditLog({
        actor: 'agent',
        action: name,
        target: approval.target,
        status: 'pending',
        detail: 'Aguardando aprovação manual do usuário',
      });
      traces.push({
        id: crypto.randomUUID(),
        toolName: name,
        args,
        status: 'awaiting_approval',
        resultSummary: `Aguardando sua aprovação: ${approval.summary}`,
        timestamp: new Date().toISOString(),
      });

      pendingStore.set(approval.id, {
        approval,
        model,
        contents,
        currentCall: call,
        remainingCalls: calls.slice(i + 1),
        collectedResponses: [...collectedResponses],
        traces: [...traces],
      });

      return {
        paused: true,
        output: {
          status: 'awaiting_approval',
          text: '',
          model,
          traces,
          pendingApproval: approval,
        },
      };
    }

    // Execute directly when allowed
    try {
      const result = await executeMcpTool(name, args, 'agent');
      collectedResponses.push({
        functionResponse: { id: call.id, name, response: { result } },
      });
      traces.push({
        id: crypto.randomUUID(),
        toolName: name,
        args,
        status: 'executed',
        resultSummary: summarizeResult(name, result),
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro na ferramenta.';
      collectedResponses.push({
        functionResponse: { id: call.id, name, response: { error: msg } },
      });
      traces.push({
        id: crypto.randomUUID(),
        toolName: name,
        args,
        status: 'error',
        resultSummary: msg,
        timestamp: new Date().toISOString(),
      });
    }
  }

  const nextContents: Content[] = [
    ...contents,
    {
      role: 'user',
      parts: collectedResponses,
    },
  ];
  return { paused: false, nextContents };
}

function summarizeResult(toolName: string, result: unknown): string {
  const data = result as Record<string, unknown>;
  if (toolName === 'list_directory' && Array.isArray(data?.entries)) {
    return `${data.entries.length} item(ns) listado(s)`;
  }
  if ((toolName === 'find_files' || toolName === 'search_in_files') && Array.isArray(data?.matches)) {
    return `${data.matches.length} resultado(s) encontrado(s)`;
  }
  if (toolName === 'read_file') {
    return `Arquivo lido (${data?.size ?? 0} bytes)`;
  }
  if (toolName === 'write_file') {
    return data?.created ? 'Arquivo criado' : 'Arquivo atualizado';
  }
  if (toolName === 'edit_file_replace') {
    return 'Trecho substituído no arquivo';
  }
  if (toolName === 'delete_file') {
    return data?.movedToTrash ? 'Movido para a lixeira segura' : 'Arquivo apagado';
  }
  if (toolName === 'run_cli_command') {
    return `CLI finalizado (exit ${data?.exitCode ?? 0})`;
  }
  return 'Concluído';
}

async function continueAgentLoop(
  ai: GoogleGenAI,
  model: string,
  initialContents: Content[],
  traces: AgentTraceStep[]
): Promise<AgentTurnOutput> {
  let contents = initialContents;
  const maxSteps = 8;

  for (let step = 0; step < maxSteps; step += 1) {
    const declarations = getActiveGeminiDeclarations();
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: buildSystemInstruction(),
        tools: declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined,
      },
    });

    const modelContent = response.candidates?.[0]?.content;
    const calls = response.functionCalls;

    if (calls && calls.length > 0 && modelContent) {
      const updatedContents: Content[] = [...contents, modelContent];
      const queueRes = await processToolQueue(
        ai,
        model,
        updatedContents,
        calls,
        [],
        traces
      );

      if (queueRes.paused) {
        return queueRes.output;
      }
      contents = queueRes.nextContents;
      continue;
    }

    return {
      status: 'completed',
      text: (response.text || 'Concluído.').trim(),
      model,
      traces,
    };
  }

  return {
    status: 'completed',
    text: 'Limite de etapas do agente atingido para esta solicitação.',
    model,
    traces,
  };
}

export async function runAgentChat(
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  requestedModel?: string
): Promise<AgentTurnOutput> {
  const model = ALLOWED_MODELS.has(requestedModel || '')
    ? String(requestedModel)
    : 'gemini-4-hydrogen';

  const ai = createGeminiClient();
  const contents: Content[] = history
    .filter((m) => m.text.trim().length > 0)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }],
    }));

  const traces: AgentTraceStep[] = [];
  return continueAgentLoop(ai, model, contents, traces);
}

export async function resolvePendingApproval(
  actionId: string,
  decision: 'approve' | 'deny'
): Promise<AgentTurnOutput> {
  const session = pendingStore.get(actionId);
  if (!session) {
    throw new Error('Solicitação de aprovação expirada ou não encontrada.');
  }
  pendingStore.delete(actionId);

  const ai = createGeminiClient();
  const { currentCall, remainingCalls, collectedResponses, contents, traces, model, approval } =
    session;
  const name = currentCall.name || 'unknown_tool';
  const args = (currentCall.args || {}) as Record<string, unknown>;

  if (decision === 'deny') {
    const reason = 'Operação recusada pelo usuário na confirmação manual.';
    appendAuditLog({
      actor: 'agent',
      action: name,
      target: approval.target,
      status: 'denied',
      detail: reason,
    });
    collectedResponses.push({
      functionResponse: { id: currentCall.id, name, response: { error: reason } },
    });
    traces.push({
      id: crypto.randomUUID(),
      toolName: name,
      args,
      status: 'denied',
      resultSummary: 'Recusado por você',
      timestamp: new Date().toISOString(),
    });
  } else {
    try {
      const result = await executeMcpTool(name, args, 'agent');
      collectedResponses.push({
        functionResponse: { id: currentCall.id, name, response: { result } },
      });
      traces.push({
        id: crypto.randomUUID(),
        toolName: name,
        args,
        status: 'executed',
        resultSummary: `Aprovado · ${summarizeResult(name, result)}`,
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao executar ferramenta aprovada.';
      collectedResponses.push({
        functionResponse: { id: currentCall.id, name, response: { error: msg } },
      });
      traces.push({
        id: crypto.randomUUID(),
        toolName: name,
        args,
        status: 'error',
        resultSummary: msg,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // Process any remaining function calls from the same model turn
  if (remainingCalls.length > 0) {
    const queueRes = await processToolQueue(
      ai,
      model,
      contents,
      remainingCalls,
      collectedResponses,
      traces
    );
    if (queueRes.paused) {
      return queueRes.output;
    }
    return continueAgentLoop(ai, model, queueRes.nextContents, traces);
  }

  const nextContents: Content[] = [
    ...contents,
    {
      role: 'user',
      parts: collectedResponses,
    },
  ];
  return continueAgentLoop(ai, model, nextContents, traces);
}
