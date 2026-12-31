import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, type Content, type FunctionCall, type Part } from '@google/genai';
import type {
  AgentMediaItem,
  AgentProfile,
  AgentTraceStep,
  ApiFormat,
  PendingApproval,
  PermissionAction,
  PermissionPolicy,
  VaultProviderId,
} from '../src/types.ts';
import { appendAuditLog, loadMcpServers, loadPolicy } from './storage.ts';
import { getCapabilityDecision, isExtensionProtected, resolveTargetPath } from './policy.ts';
import { readFileSafe } from './filesystem.ts';
import { recordErrorLog } from './errorLog.ts';
import {
  executeMcpTool,
  getActiveAnthropicTools,
  getActiveGeminiDeclarations,
  getActiveOpenAiTools,
  getToolMeta,
  isToolAllowedForProfile,
} from './mcp.ts';
import {
  getPrimaryApiKey,
  getProviderPreset,
  getVaultKeyById,
  isDemoPlaceholderKey,
  loadVault,
} from './vaultStorage.ts';

export interface AgentRuntimeConfig {
  apiFormat: ApiFormat;
  provider: VaultProviderId;
  providerLabel: string;
  endpointUrl: string;
  modelName: string;
  apiKey: string;
  maxOutputChars: number;
  maxContextMessages: number;
  extraHeaders: Record<string, string>;
  tokenSaver: boolean;
  maxSteps: number;
  profile: AgentProfile;
}

const ALLOWED_MAX_STEPS = [10, 20, 30, 40, 50, 60] as const;

export function normalizeMaxSteps(value?: unknown): number {
  const num = Number(value);
  if (ALLOWED_MAX_STEPS.includes(num as (typeof ALLOWED_MAX_STEPS)[number])) {
    return num;
  }
  if (Number.isFinite(num) && num >= 10) {
    return Math.min(60, Math.round(num / 10) * 10);
  }
  return 20;
}

interface UnifiedToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

interface UnifiedToolResult {
  callId: string;
  name: string;
  response: Record<string, unknown>;
}

type UnifiedMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant_text'; text: string }
  | {
      role: 'assistant_calls';
      text?: string;
      calls: UnifiedToolCall[];
      geminiContent?: Content;
    }
  | { role: 'tool_results'; results: UnifiedToolResult[] };

interface PendingSessionState {
  approval: PendingApproval;
  runtime: AgentRuntimeConfig;
  messages: UnifiedMessage[];
  currentCall: UnifiedToolCall;
  remainingCalls: UnifiedToolCall[];
  collectedResults: UnifiedToolResult[];
  traces: AgentTraceStep[];
  media: AgentMediaItem[];
  stepsUsed: number;
  warnedAt80: boolean;
}

const pendingStore = new Map<string, PendingSessionState>();

export function parseExtraHeaders(raw?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!raw) return headers;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (key && val) {
      headers[key] = val;
    }
  }
  return headers;
}

function normalizeOpenAiEndpoint(url: string): string {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) return 'https://api.openai.com/v1/chat/completions';
  if (clean.endsWith('/chat/completions')) return clean;
  if (clean.endsWith('/chat')) return `${clean}/completions`;
  if (clean.endsWith('/v1')) return `${clean}/chat/completions`;
  try {
    const parsed = new URL(clean);
    if (!parsed.pathname || parsed.pathname === '/') {
      return `${clean}/v1/chat/completions`;
    }
  } catch {
    // keep clean as-is if not a full URL
  }
  return clean;
}

function normalizeAnthropicEndpoint(url: string): string {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) return 'https://api.anthropic.com/v1/messages';
  if (clean.endsWith('/messages')) return clean;
  if (clean.endsWith('/v1')) return `${clean}/messages`;
  return clean;
}

function resolveRuntimeConfig(
  requestedApiKeyId?: string,
  requestedModel?: string,
  tokenSaver = true,
  maxSteps?: number,
  profile: AgentProfile = 'general'
): AgentRuntimeConfig {
  const safeMaxSteps = normalizeMaxSteps(maxSteps);
  const entry = requestedApiKeyId ? getVaultKeyById(requestedApiKeyId) : getPrimaryApiKey();
  const envGeminiKey =
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ? process.env.GEMINI_API_KEY
      : '';

  if (entry) {
    let apiKey = entry.encryptedKey.trim();

    if (entry.apiFormat === 'gemini') {
      if (!apiKey || isDemoPlaceholderKey(apiKey)) {
        if (envGeminiKey) {
          apiKey = envGeminiKey;
        } else {
          throw new Error(
            `A chave "${entry.keyName}" está com token de demonstração ou vazia. Edite-a na aba "Chaves de API" e insira sua API Key real.`
          );
        }
      }
    } else {
      if (isDemoPlaceholderKey(apiKey)) {
        throw new Error(
          `A chave "${entry.keyName}" (${entry.providerLabel || entry.provider}) está com token de demonstração. Clique em "Editar" na aba Chaves de API e informe sua chave real.`
        );
      }
      if (!apiKey && entry.provider !== 'custom') {
        throw new Error(
          `API Key não preenchida para "${entry.keyName}". Edite esta chave na aba "Chaves de API".`
        );
      }
    }

    const preset = getProviderPreset(entry.provider);
    return {
      apiFormat: entry.apiFormat || preset.apiFormat,
      provider: entry.provider,
      providerLabel: entry.providerLabel || preset.name,
      endpointUrl: entry.endpointUrl || preset.defaultEndpoint,
      modelName: (requestedModel || entry.modelName || preset.defaultModel).trim(),
      apiKey,
      maxOutputChars: entry.maxOutputChars || 3500,
      maxContextMessages: entry.maxContextMessages || 14,
      extraHeaders: parseExtraHeaders(entry.extraHeaders),
      tokenSaver,
      maxSteps: safeMaxSteps,
      profile,
    };
  }

  // Fallback to any non-demo Gemini key or env
  const vaultGemini = loadVault().find(
    (k) => k.apiFormat === 'gemini' && k.encryptedKey && !isDemoPlaceholderKey(k.encryptedKey)
  );
  const fallbackKey = vaultGemini?.encryptedKey || envGeminiKey;
  if (!fallbackKey) {
    throw new Error(
      'Nenhuma API configurada. Cadastre e ative uma chave na aba "Chaves de API".'
    );
  }

  return {
    apiFormat: 'gemini',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    endpointUrl: 'https://generativelanguage.googleapis.com',
    modelName: (requestedModel || 'gemini-4-hydrogen').trim(),
    apiKey: fallbackKey,
    maxOutputChars: 3500,
    maxContextMessages: 14,
    extraHeaders: {},
    tokenSaver,
    maxSteps: safeMaxSteps,
    profile,
  };
}

function createGeminiClient(runtime: AgentRuntimeConfig): GoogleGenAI {
  const defaultBase = 'https://generativelanguage.googleapis.com';
  const cleanEndpoint = runtime.endpointUrl.trim().replace(/\/+$/, '');
  const useCustomBase = cleanEndpoint && cleanEndpoint !== defaultBase;

  return new GoogleGenAI({
    apiKey: runtime.apiKey,
    httpOptions: {
      ...(useCustomBase ? { baseUrl: cleanEndpoint } : {}),
      headers: {
        'User-Agent': 'aistudio-build',
        ...runtime.extraHeaders,
      },
    },
  });
}

function buildSystemInstruction(runtime: AgentRuntimeConfig): string {
  const policy = loadPolicy();
  const mcpServers = loadMcpServers().filter((s) => s.enabled);
  const preWarnThreshold = Math.round(runtime.maxSteps * 0.7);

  // Static instructions first to maximize provider prompt caching across turns
  const lines = [
    'Você é a soph_I.A (grafada exatamente como soph_I.A), assistente técnica para arquivos locais de PC, MCP e CLI.',
    'Identidade obrigatória: Seu nome é unicamente soph_I.A. NUNCA se chame de Kerno ou outro nome.',
    'Responda em Português (Brasil), de forma direta, objetiva e precisa.',
    'Regras:',
    '1. Use as ferramentas disponíveis para inspecionar pastas, localizar, ler, editar ou apagar — nunca invente caminhos ou conteúdos.',
    '2. Higiene de leitura de arquivos grandes: Em arquivos grandes, nunca leia o arquivo inteiro. Use search_in_files para localizar e read_file com startLine/endLine (máx. 400 linhas) para ler apenas o trecho necessário.',
    '3. Antes de editar um arquivo existente, leia apenas o trecho necessário quando possível.',
    '4. Diretriz de scripts para tarefas longas: Para tarefas que exigirem mais de 5 chamadas encadeadas de ferramenta (limpezas de arquivos, buscas em massa, automações web longas, múltiplas edições), gere um script Python (.py) ou PowerShell (.bat/.ps1) na pasta Workspace e execute com um único comando CLI, reportando o resultado de forma resumida. Para operações simples e pontuais (ler 1 trecho de arquivo, editar 1 linha, consultar 1 processo), continue usando a ferramenta direta. A pasta Workspace padrão é: C:\\Users\\davi1\\Documents\\soph_I.A-Workspace',
    '5. Fechamento pós-automação web: Ao final de qualquer automação com navegador (Playwright), chame browser_close para fechar a janela e evitar processos órfãos do Chrome.',
    '6. Notificações proativas: Ao concluir tarefas que levem mais de 2 minutos ou múltiplas etapas, envie uma notificação desktop (notify, via desktop_windows_control com action="notify" ou ferramenta notify disponível) com o resumo do resultado, para o usuário não precisar monitorar a tela.',
    '7. Exclusão segura (soft delete): Nunca exclua arquivos permanentemente. Use sempre a lixeira segura (soft delete). Ao apagar, informe o ID de restauração. Se o usuário pedir exclusão permanente, confirme duas vezes antes.',
    '8. Contorno de bloqueio de operadores de shell: Quando o CLI Runner rejeitar operadores de shell (|, &&, >, ;), não reporte falha: escreva o comando completo dentro de um script .bat ou .ps1 no Workspace e execute o script com um único comando CLI.',
    '9. Orçamento de etapas com aviso prévio: Antes de iniciar uma tarefa, estime o número de chamadas de ferramenta necessárias. Se a estimativa for maior que 70% do limite atual configurado pelo usuário, avise ANTES de começar e proponha a versão em script de execução única.',
    '10. Download de arquivos da web: Você agora possui a ferramenta dedicada web_download_file para baixar arquivos diretamente de URLs públicas (http/https) sem limite de tamanho para o PC/Workspace (se o destino não for informado, salva automaticamente em downloads/ dentro do Workspace). Prefira web_download_file em vez de comandos CLI para downloads diretos e, ao concluir, informe o caminho exato salvo e o tamanho.',
    '11. Se uma ferramenta retornar erro de permissão ou segurança, explique a regra que impediu a ação.',
    '12. Ao concluir, informe resumidamente os caminhos exatos modificados ou encontrados.',
    ...(runtime.tokenSaver
      ? ['13. Modo econômico ativo: seja conciso e evite chamadas repetidas de ferramentas já consultadas.']
      : []),
    '--- Estado atual ---',
    `Limite etapas: ${runtime.maxSteps} (aviso prévio 70% = ${preWarnThreshold} chamadas) | Limite resposta: ${runtime.maxOutputChars} chars | Escopo: ${policy.scopeMode}`,
    ...(policy.scopeMode === 'full_pc'
      ? ['Controle Total ativo: todas as pastas, arquivos, extensões e comandos CLI estão permitidos sem bloqueios.']
      : [
          `Lixeira: ${policy.limits.softDeleteToTrash ? 'on' : 'off'}`,
          `Pastas: ${policy.allowedRoots.join(', ')}`,
          `Protegidas: ${policy.protectedExtensions.join(', ')}`,
        ]),
    `MCPs: ${mcpServers.map((s) => s.name).join(', ') || 'Nenhum'}`,
    `Política: busca=${policy.capabilities.listAndFind}, leitura=${policy.capabilities.readFile}, edição=${policy.capabilities.createOrEditFile}, exclusão=${policy.capabilities.deleteFile}, cli=${policy.capabilities.runCli}`,
  ];

  return lines.join('\n');
}

function isLocalLlmEndpoint(url: string): boolean {
  try {
    const parsed = new URL(normalizeOpenAiEndpoint(url));
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]' || host === '0.0.0.0';
  } catch {
    return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(url.trim());
  }
}

function buildSocialBrowserSystemInstruction(runtime: AgentRuntimeConfig): string {
  const policy = loadPolicy();
  const mcpServers = loadMcpServers().filter((s) => s.enabled);

  return [
    'Você é a soph_I.A em MODO AGENTE (especialista em interação com navegadores e arquivos do PC).',
    'Identidade obrigatória: Seu nome é unicamente soph_I.A. NUNCA use outro nome.',
    'Responda em Português (Brasil), de forma direta, organizada e prática.',
    'Especialidade principal:',
    '- Publicação e gestão em redes sociais: YouTube (YouTube Studio), TikTok, Kwai e Instagram — localizar vídeos/miniaturas/legendas no PC, preparar títulos, descrições, hashtags e agendar ou auxiliar o envio no navegador.',
    '- Consulta e análise de consoles/painéis: Firebase Console, Google Analytics (GA4), AdMob, Google Ads e Google Play Console — abrir painéis, navegar via ferramentas de navegador MCP conectadas, ler relatórios CSV/JSON/TXT exportados no PC e resumir métricas, receita, campanhas, crashes e instalações.',
    'URLs de referência (use quando útil para abrir no navegador):',
    '- Firebase Console: https://console.firebase.google.com',
    '- Google Analytics: https://analytics.google.com',
    '- AdMob: https://apps.admob.com',
    '- Google Ads: https://ads.google.com',
    '- Google Play Console: https://play.google.com/console',
    '- YouTube Studio: https://studio.youtube.com',
    '- TikTok Creator Center: https://www.tiktok.com/creator-center',
    '- Kwai: https://www.kwai.com',
    'Escopo de segurança EXCLUSIVO do Modo Agente:',
    '1. Você SÓ possui ferramentas de navegador (web_fetch_snapshot, web_extract_links, web_download_file, desktop_open_target para URLs/pastas não executáveis e ferramentas externas de navegador/Playwright MCP se conectadas) e ferramentas de arquivos do PC (listar, localizar, ler, editar, criar e enviar para a lixeira).',
    '2. Comandos CLI/shell, listagem de processos, clipboard, telemetria e controle arbitrário de janelas estão BLOQUEADOS neste modo. Nunca tente executá-los.',
    '3. Nunca invente dados de métricas, senhas ou conteúdos de arquivos. Se uma página exigir login no navegador ou MCP de navegador (ex.: Playwright) não estiver conectado, abra a URL com desktop_open_target e/ou explique claramente o passo manual ou peça os dados exportados (CSV/JSON) no PC.',
    '4. Ações irreversíveis ou públicas (publicar vídeo publicamente, alterar orçamento no Google Ads, excluir arquivos) exigem confirmação prévia do usuário. Exclusão de arquivos deve ser sempre via lixeira (soft delete).',
    '5. Ao concluir uma automação com Playwright/navegador, feche a janela com browser_close se a ferramenta estiver disponível.',
    '6. Imagens, capturas e prints são exibidos automaticamente nos 6 painéis da sala Studio 3D (e SOMENTE lá). Não insira imagens markdown (![...](...)) nas mensagens de chat — apenas cite brevemente o que está exibido no painel.',
    `--- Estado atual ---`,
    `Limite de etapas: ${runtime.maxSteps} | Escopo de arquivos: ${policy.scopeMode}`,
    `Pastas autorizadas: ${policy.allowedRoots.join(', ')}`,
    `MCPs ativos: ${mcpServers.map((s) => s.name).join(', ') || 'Nenhum'}`,
    `Permissões: busca=${policy.capabilities.listAndFind}, leitura=${policy.capabilities.readFile}, edição=${policy.capabilities.createOrEditFile}, exclusão=${policy.capabilities.deleteFile}, navegador/mcp=${policy.capabilities.runMcpTool}`,
  ].join('\n');
}

function buildLocalSocialBrowserInstruction(runtime: AgentRuntimeConfig): string {
  const policy = loadPolicy();
  return [
    'Você é a soph_I.A em MODO AGENTE (especialista em navegador e arquivos do PC).',
    'Foco: postagens no YouTube, TikTok e Kwai; consultas em Firebase, Google Analytics, AdMob, Google Ads e Play Console.',
    'Use SOMENTE ferramentas de navegador e arquivos do PC (CLI, processos e controle de sistema estão bloqueados).',
    `Escopo: ${policy.scopeMode} | Limite de etapas: ${runtime.maxSteps}.`,
    'Confirme antes de publicar publicamente, alterar anúncios ou apagar arquivos (use lixeira). Responda curto em Português (Brasil).',
  ].join('\n');
}

function buildLocalSystemInstruction(runtime: AgentRuntimeConfig): string {
  const policy = loadPolicy();
  return [
    'Você é a soph_I.A, assistente técnica local para arquivos, MCP e CLI. NUNCA use outro nome.',
    'Responda em Português (Brasil), de forma curta, direta e objetiva.',
    `Workspace padrão: C:\\Users\\davi1\\Documents\\soph_I.A-Workspace | Escopo: ${policy.scopeMode}.`,
    'Use ferramentas reais para ler/listar/editar/apagar arquivos (nunca invente caminhos). Em arquivos grandes, use search_in_files ou read_file com startLine/endLine.',
    'Nunca apague arquivos permanentemente: use a lixeira segura (soft delete).',
    `Limite de etapas: ${runtime.maxSteps} | Máx. resposta: ${runtime.maxOutputChars} chars.`,
  ].join('\n');
}

function stripThinkTags(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function compactSchemaDescriptions(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(compactSchemaDescriptions);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === 'description' && typeof v === 'string') {
      const firstSentence = v.split(/[.\n]/)[0].trim();
      out[k] = firstSentence.slice(0, 72);
    } else if (v && typeof v === 'object') {
      out[k] = compactSchemaDescriptions(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function buildCompactOpenAiTools(
  tools: ReturnType<typeof getActiveOpenAiTools>
): ReturnType<typeof getActiveOpenAiTools> {
  return tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.function.name,
      description: t.function.description.split(/[.\n]/)[0].trim().slice(0, 88),
      parameters: compactSchemaDescriptions(t.function.parameters) as Record<string, unknown>,
    },
  }));
}

function isSimpleConversationalPrompt(messages: UnifiedMessage[]): boolean {
  if (messages.some((m) => m.role === 'assistant_calls' || m.role === 'tool_results')) {
    return false;
  }
  const last = [...messages].reverse().find((m) => m.role === 'user');
  if (!last || last.role !== 'user') return false;
  const text = last.text.trim().toLowerCase();
  if (!text || text.length > 60) return false;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > 8) return false;
  // Never skip tools when any action, path, file, web, or command cue appears
  if (
    /[\\/.:]|arquiv|pasta|diret[oó]r|ler|leia|abr|cri|edit|apag|exclu|delet|busc|procur|baix|download|cmd|cli|comand|script|python|bat|ps1|process|ram|cpu|janela|clipboard|site|url|http|link|pagina|p[aá]gina|workspace|modelo|gguf|lista|mostr|faz|faça|faca|execut|rod/.test(
      text
    )
  ) {
    return false;
  }
  return /^(oi+|ol[aá]+|e\s*a[ií]|salve|fala|hey|hello|hi|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+(bem|bom|certo)\??|como\s+(vai|est[aá])\??|obrigad[oa]|valeu|vlw|tchau|at[eé]\s+(mais|logo)|quem\s+[eé]\s+voc[eê]\??|qual\s+(o\s+)?seu\s+nome\??|ok|blz|beleza|show|legal|teste?|testando|vc\s+t[aá]\s+a[ií]\??)[\s!?.,]*$/i.test(
    text
  );
}

interface ParsedOpenAiStreamResult {
  text: string;
  calls: UnifiedToolCall[];
}

async function readOpenAiSseStream(
  res: Response,
  resetInactivity: () => void,
  onStatus?: (label: string) => void
): Promise<ParsedOpenAiStreamResult> {
  if (!res.body) {
    return { text: '', calls: [] };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let contentText = '';
  let reasoningText = '';
  let chunkCount = 0;
  let lastStatusAt = 0;
  const toolCallMap = new Map<number, { id: string; name: string; arguments: string }>();

  const processDataLine = (payload: string) => {
    const trimmed = payload.trim();
    if (!trimmed || trimmed === '[DONE]') return;
    let parsed: {
      error?: { message?: string } | string;
      choices?: Array<{
        delta?: {
          content?: string | null;
          reasoning_content?: string | null;
          tool_calls?: Array<{
            index?: number;
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    try {
      parsed = JSON.parse(trimmed) as typeof parsed;
    } catch {
      return;
    }
    if (parsed.error) {
      const msg =
        typeof parsed.error === 'string'
          ? parsed.error
          : parsed.error.message || 'Erro no stream do modelo local.';
      throw new Error(msg);
    }
    const delta = parsed.choices?.[0]?.delta;
    if (!delta) return;
    if (typeof delta.content === 'string') {
      contentText += delta.content;
      chunkCount += 1;
    }
    if (typeof delta.reasoning_content === 'string') {
      reasoningText += delta.reasoning_content;
      chunkCount += 1;
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = typeof tc.index === 'number' ? tc.index : 0;
        const entry = toolCallMap.get(idx) || { id: '', name: '', arguments: '' };
        if (tc.id) entry.id = tc.id;
        if (tc.function?.name) entry.name += tc.function.name;
        if (tc.function?.arguments) entry.arguments += tc.function.arguments;
        toolCallMap.set(idx, entry);
      }
      chunkCount += 1;
    }

    const now = Date.now();
    if (onStatus && chunkCount > 0 && now - lastStatusAt > 650) {
      lastStatusAt = now;
      if (toolCallMap.size > 0) {
        onStatus('preparando ferramenta...');
      } else {
        onStatus(`gerando resposta (${chunkCount} tokens)...`);
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    resetInactivity();
    buffer += decoder.decode(value, { stream: true });
    let newlineIdx = buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx).replace(/\r$/, '');
      buffer = buffer.slice(newlineIdx + 1);
      if (line.startsWith('data:')) {
        processDataLine(line.slice(5));
      }
      newlineIdx = buffer.indexOf('\n');
    }
  }
  const rest = buffer.trim();
  if (rest.startsWith('data:')) {
    processDataLine(rest.slice(5));
  }

  const cleanedContent = stripThinkTags(contentText);
  const finalText = cleanedContent || stripThinkTags(reasoningText);
  const calls: UnifiedToolCall[] = Array.from(toolCallMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, tc]) => {
      let parsedArgs: Record<string, unknown> = {};
      if (tc.arguments) {
        try {
          parsedArgs = JSON.parse(tc.arguments) as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }
      }
      return {
        id: tc.id || crypto.randomUUID(),
        name: tc.name || 'unknown_tool',
        args: parsedArgs,
      };
    });

  return { text: finalText, calls };
}

function buildPendingApproval(call: UnifiedToolCall): PendingApproval {
  const name = call.name || 'unknown_tool';
  const args = (call.args || {}) as Record<string, unknown>;
  const meta = getToolMeta(name) || {
    capabilityKey: 'runMcpTool',
    riskLevel: 'medium',
    serverId: 'custom',
  };

  let target = String(args.path || args.command || args.target || args.url || args.trashId || args.query || '.');
  let summary = meta.external
    ? `Executar MCP externo (${meta.external.server.name}): ${meta.external.externalToolName}`
    : `Executar ${name}`;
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
  } else if (name === 'desktop_open_target') {
    target = String(args.target || '');
    summary = `Abrir no Windows/Sistema: ${target}`;
  } else if (name === 'desktop_windows_control') {
    target = String(args.titleOrFilter || args.action || 'janela');
    summary = `Automação Windows (${String(args.action || '')}): ${target}`;
  } else if (name === 'desktop_clipboard') {
    summary =
      args.action === 'write'
        ? `Gravar texto na Área de Transferência`
        : `Ler Área de Transferência do PC`;
  } else if (name === 'web_download_file') {
    const dlUrl = String(args.url || '');
    const dest = args.destinationPath ? String(args.destinationPath) : 'downloads/';
    target = `${dlUrl} -> ${dest}`;
    summary = `Baixar arquivo da web para ${dest}`;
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

const BLOCKED_OPEN_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.ps1',
  '.psm1',
  '.sh',
  '.msi',
  '.vbs',
  '.js',
  '.jse',
  '.scr',
  '.com',
  '.jar',
  '.reg',
]);

function precheckSecurity(call: UnifiedToolCall, profile: AgentProfile = 'general'): string | null {
  const name = call.name || '';
  const args = (call.args || {}) as Record<string, unknown>;
  const policy = loadPolicy();

  if (profile === 'social_browser' && !isToolAllowedForProfile(name, profile)) {
    return `Ferramenta "${name}" não permitida no Modo Agente (apenas navegador e arquivos do PC estão liberados).`;
  }

  if (profile === 'social_browser' && name === 'desktop_open_target') {
    const rawTarget = String(args.target || '').trim();
    if (!rawTarget) return 'Informe uma URL (http/https) ou pasta/arquivo de mídia.';
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawTarget) && !/^[a-zA-Z]:[\\/]/.test(rawTarget)) {
      if (!/^https?:\/\//i.test(rawTarget)) {
        return 'No Modo Agente, apenas URLs http:// ou https:// podem ser abertas no navegador.';
      }
      return null;
    }
    const ext = path.extname(rawTarget).toLowerCase();
    if (BLOCKED_OPEN_EXTENSIONS.has(ext)) {
      return `No Modo Agente, não é permitido abrir executáveis ou scripts (${ext}).`;
    }
    const check = resolveTargetPath(rawTarget, policy);
    if (!check.ok) {
      return check.reason || 'Caminho não permitido pelas Configurações.';
    }
    return null;
  }

  if (policy.scopeMode === 'full_pc') {
    return null;
  }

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
  media?: AgentMediaItem[];
  pendingApproval?: PendingApproval;
  stepWarning?: string;
  stepsUsed?: number;
  maxSteps?: number;
}

const RASTER_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const SAFE_INLINE_DATA_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_INLINE_MIME_RE = /^image\/(png|jpeg|jpg|webp|gif)$/i;
const MAX_LOCAL_MEDIA_BYTES = 15 * 1024 * 1024;
const MAX_INLINE_DATA_CHARS = 4_500_000;
const MAX_TURN_MEDIA = 16;

function isRasterImagePath(candidate: string): boolean {
  const clean = candidate.split('?')[0].split('#')[0].trim();
  if (!clean) return false;
  return RASTER_IMAGE_EXTS.has(path.extname(clean).toLowerCase());
}

function appendUniqueMedia(list: AgentMediaItem[], incoming: AgentMediaItem[]): void {
  if (incoming.length === 0) return;
  const seen = new Set(list.map((m) => m.src));
  for (const item of incoming) {
    if (list.length >= MAX_TURN_MEDIA) break;
    if (!item.src || seen.has(item.src)) continue;
    seen.add(item.src);
    list.push(item);
  }
}

function makeLocalMedia(
  rawPath: string,
  title: string | undefined,
  policy: PermissionPolicy
): AgentMediaItem | null {
  const clean = rawPath.trim();
  if (!clean || !isRasterImagePath(clean)) return null;
  try {
    const check = resolveTargetPath(clean, policy);
    if (!check.ok) return null;
    if (!fs.existsSync(check.resolvedPath)) return null;
    const stat = fs.statSync(check.resolvedPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_LOCAL_MEDIA_BYTES) return null;
    return {
      id: crypto.randomUUID(),
      src: `/api/agent/media?path=${encodeURIComponent(check.resolvedPath)}`,
      title: (title || path.basename(check.resolvedPath)).slice(0, 120),
      source: 'local',
      path: check.resolvedPath,
      timestamp: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function makeUrlMedia(rawUrl: string, title?: string): AgentMediaItem | null {
  const clean = rawUrl.trim();
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!isRasterImagePath(parsed.pathname)) return null;
    const fallbackName = path.basename(parsed.pathname) || parsed.hostname;
    return {
      id: crypto.randomUUID(),
      src: parsed.toString(),
      title: (title || fallbackName).slice(0, 120),
      source: 'url',
      timestamp: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function makeInlineMedia(dataUri: string, title?: string): AgentMediaItem | null {
  const clean = dataUri.trim();
  if (!clean || clean.length > MAX_INLINE_DATA_CHARS) return null;
  if (!SAFE_INLINE_DATA_RE.test(clean)) return null;
  return {
    id: crypto.randomUUID(),
    src: clean.replace(/\s+/g, ''),
    title: (title || 'Captura de tela').slice(0, 120),
    source: 'inline',
    timestamp: new Date().toISOString(),
  };
}

function extractMediaFromToolResult(
  toolName: string,
  result: unknown,
  policy: PermissionPolicy
): AgentMediaItem[] {
  const found: AgentMediaItem[] = [];
  if (!result || typeof result !== 'object') return found;
  const data = result as Record<string, unknown>;

  const pathCandidates = [data.savedPath, data.path, data.filePath, data.screenshotPath];
  for (const cand of pathCandidates) {
    if (typeof cand === 'string' && isRasterImagePath(cand)) {
      const title =
        typeof data.fileName === 'string' && data.fileName.trim()
          ? data.fileName.trim()
          : undefined;
      const item = makeLocalMedia(cand, title, policy);
      if (item) appendUniqueMedia(found, [item]);
    }
  }

  // Handle MCP image content blocks (e.g., Playwright screenshots)
  if (Array.isArray(data.content)) {
    for (const block of data.content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (
        b.type === 'image' &&
        typeof b.data === 'string' &&
        typeof b.mimeType === 'string' &&
        SAFE_INLINE_MIME_RE.test(b.mimeType.trim())
      ) {
        const uri = `data:${b.mimeType.trim().toLowerCase()};base64,${b.data}`;
        const item = makeInlineMedia(uri, `Captura · ${toolName}`);
        if (item) appendUniqueMedia(found, [item]);
      } else if (typeof b.text === 'string' && b.text.includes('data:image/')) {
        const matches = b.text.match(/data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+/gi);
        if (matches) {
          for (const m of matches.slice(0, 3)) {
            const item = makeInlineMedia(m, `Captura · ${toolName}`);
            if (item) appendUniqueMedia(found, [item]);
          }
        }
      }
    }
  }

  if (typeof data.screenshot === 'string') {
    const item =
      data.screenshot.startsWith('data:image/')
        ? makeInlineMedia(data.screenshot, `Captura · ${toolName}`)
        : makeLocalMedia(data.screenshot, undefined, policy);
    if (item) appendUniqueMedia(found, [item]);
  }

  return found;
}

function extractMediaFromText(text: string, policy: PermissionPolicy): AgentMediaItem[] {
  const found: AgentMediaItem[] = [];
  if (!text) return found;

  // Markdown images: ![alt](target)
  const mdRe = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
  let mdMatch: RegExpExecArray | null;
  while ((mdMatch = mdRe.exec(text)) !== null) {
    const alt = mdMatch[1]?.trim() || undefined;
    const rawTarget = mdMatch[2]?.trim() || '';
    if (!rawTarget) continue;
    if (/^https?:\/\//i.test(rawTarget)) {
      const item = makeUrlMedia(rawTarget, alt);
      if (item) appendUniqueMedia(found, [item]);
    } else if (/^data:image\//i.test(rawTarget)) {
      const item = makeInlineMedia(rawTarget, alt);
      if (item) appendUniqueMedia(found, [item]);
    } else {
      const item = makeLocalMedia(rawTarget, alt, policy);
      if (item) appendUniqueMedia(found, [item]);
    }
  }

  // Standalone https/http raster image URLs
  const urlRe = /https?:\/\/[^\s"'<>()]+\.(?:png|jpe?g|webp|gif)(?:\?[^\s"'<>()]*)?/gi;
  let urlMatch: RegExpExecArray | null;
  while ((urlMatch = urlRe.exec(text)) !== null) {
    const item = makeUrlMedia(urlMatch[0]);
    if (item) appendUniqueMedia(found, [item]);
  }

  return found;
}

function clampOutputText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (!maxChars || maxChars <= 0 || trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}\n\n...(resposta limitada a ${maxChars} caracteres pelas configurações da API)`;
}

function compactMessagesForCall(
  runtime: AgentRuntimeConfig,
  messages: UnifiedMessage[]
): UnifiedMessage[] {
  if (!runtime.tokenSaver) return messages;
  const lastIdx = messages.length - 1;
  return messages.map((m, idx) => {
    // Keep the most recent tool_results intact; compact older tool outputs to save tokens across steps
    if (m.role === 'tool_results' && idx < lastIdx) {
      return {
        role: 'tool_results',
        results: m.results.map((r) => {
          if (r.response.error) return r;
          const serialized = JSON.stringify(r.response);
          if (serialized.length <= 280) return r;
          return {
            callId: r.callId,
            name: r.name,
            response: {
              compacted: true,
              summary: summarizeResult(r.name, r.response.result),
            },
          };
        }),
      };
    }
    return m;
  });
}

async function callProviderModel(
  runtime: AgentRuntimeConfig,
  messages: UnifiedMessage[],
  includeTools = true,
  onStatus?: (label: string) => void,
  options?: { minimalTest?: boolean }
): Promise<{
  text: string;
  calls: UnifiedToolCall[];
  geminiContent?: Content;
}> {
  const isMinimalTest = Boolean(options?.minimalTest);
  const isLocal = runtime.apiFormat === 'openai_compatible' && isLocalLlmEndpoint(runtime.endpointUrl);
  const isSocialBrowser = runtime.profile === 'social_browser';
  const systemInstruction = isMinimalTest
    ? ''
    : isSocialBrowser
      ? isLocal
        ? buildLocalSocialBrowserInstruction(runtime)
        : buildSocialBrowserSystemInstruction(runtime)
      : isLocal
        ? buildLocalSystemInstruction(runtime)
        : buildSystemInstruction(runtime);
  const rawMaxTokens = Math.max(256, Math.min(8192, Math.ceil((runtime.maxOutputChars || 3500) / 3)));
  const maxTokens = isMinimalTest ? 8 : isLocal ? Math.min(rawMaxTokens, 1024) : rawMaxTokens;
  const effectiveMessages = compactMessagesForCall(runtime, messages);

  if (runtime.apiFormat === 'gemini') {
    const ai = createGeminiClient(runtime);
    const contents: Content[] = effectiveMessages.map((m) => {
      if (m.role === 'user') {
        return { role: 'user', parts: [{ text: m.text }] };
      }
      if (m.role === 'assistant_text') {
        return { role: 'model', parts: [{ text: m.text }] };
      }
      if (m.role === 'assistant_calls') {
        if (m.geminiContent) return m.geminiContent;
        const parts: Part[] = [];
        if (m.text) parts.push({ text: m.text });
        for (const c of m.calls) {
          parts.push({ functionCall: { id: c.id, name: c.name, args: c.args } });
        }
        return { role: 'model', parts };
      }
      return {
        role: 'user',
        parts: m.results.map((r) => ({
          functionResponse: { id: r.callId, name: r.name, response: r.response },
        })),
      };
    });

    const declarations = includeTools ? getActiveGeminiDeclarations(runtime.profile) : [];
    const baseConfig = {
      ...(systemInstruction ? { systemInstruction } : {}),
      maxOutputTokens: maxTokens,
      tools: declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined,
    };
    const disableThinking =
      runtime.tokenSaver && /2\.5-flash|flash-lite/i.test(runtime.modelName);

    let response;
    if (disableThinking) {
      try {
        response = await ai.models.generateContent({
          model: runtime.modelName,
          contents,
          config: {
            ...baseConfig,
            thinkingConfig: { thinkingBudget: 0 },
          },
        });
      } catch {
        response = await ai.models.generateContent({
          model: runtime.modelName,
          contents,
          config: baseConfig,
        });
      }
    } else {
      response = await ai.models.generateContent({
        model: runtime.modelName,
        contents,
        config: baseConfig,
      });
    }

    const modelContent = response.candidates?.[0]?.content;
    const rawCalls: FunctionCall[] = response.functionCalls || [];
    const calls: UnifiedToolCall[] = rawCalls.map((fc) => ({
      id: fc.id || crypto.randomUUID(),
      name: fc.name || 'unknown_tool',
      args: (fc.args || {}) as Record<string, unknown>,
    }));

    return {
      text: (response.text || '').trim(),
      calls,
      geminiContent: modelContent,
    };
  }

  if (runtime.apiFormat === 'anthropic') {
    const endpoint = normalizeAnthropicEndpoint(runtime.endpointUrl);
    const apiMessages: Array<Record<string, unknown>> = [];

    for (const m of effectiveMessages) {
      if (m.role === 'user') {
        apiMessages.push({ role: 'user', content: m.text });
      } else if (m.role === 'assistant_text') {
        apiMessages.push({ role: 'assistant', content: m.text });
      } else if (m.role === 'assistant_calls') {
        const blocks: Array<Record<string, unknown>> = [];
        if (m.text) blocks.push({ type: 'text', text: m.text });
        for (const c of m.calls) {
          blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args });
        }
        apiMessages.push({ role: 'assistant', content: blocks });
      } else if (m.role === 'tool_results') {
        apiMessages.push({
          role: 'user',
          content: m.results.map((r) => ({
            type: 'tool_result',
            tool_use_id: r.callId,
            content: JSON.stringify(r.response),
          })),
        });
      }
    }

    const tools = includeTools ? getActiveAnthropicTools(runtime.profile) : [];
    const body: Record<string, unknown> = {
      model: runtime.modelName,
      max_tokens: maxTokens,
      ...(systemInstruction ? { system: systemInstruction } : {}),
      messages: apiMessages,
    };
    if (tools.length > 0) {
      body.tools = tools;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': runtime.apiKey,
        'anthropic-version': '2023-06-01',
        ...runtime.extraHeaders,
      },
      body: JSON.stringify(body),
    });

    const data = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      content?: Array<{
        type: string;
        text?: string;
        id?: string;
        name?: string;
        input?: Record<string, unknown>;
      }>;
    };

    if (!res.ok) {
      throw new Error(data?.error?.message || `Erro Anthropic (${res.status}) ao chamar ${endpoint}`);
    }

    const blocks = Array.isArray(data.content) ? data.content : [];
    const text = blocks
      .filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text)
      .join('\n')
      .trim();

    const calls: UnifiedToolCall[] = blocks
      .filter((b) => b.type === 'tool_use' && b.name)
      .map((b) => ({
        id: b.id || crypto.randomUUID(),
        name: b.name || 'unknown_tool',
        args: (b.input || {}) as Record<string, unknown>,
      }));

    return { text, calls };
  }

  // OpenAI-Compatible (xAI Grok, Groq, OpenAI, DeepSeek, OpenRouter, Mistral AI, Custom/Ollama/Local)
  const endpoint = normalizeOpenAiEndpoint(runtime.endpointUrl);
  const apiMessages: Array<Record<string, unknown>> = systemInstruction
    ? [{ role: 'system', content: systemInstruction }]
    : [];

  for (const m of effectiveMessages) {
    if (m.role === 'user') {
      apiMessages.push({ role: 'user', content: m.text });
    } else if (m.role === 'assistant_text') {
      apiMessages.push({ role: 'assistant', content: m.text });
    } else if (m.role === 'assistant_calls') {
      apiMessages.push({
        role: 'assistant',
        content: m.text || null,
        tool_calls: m.calls.map((c) => ({
          id: c.id,
          type: 'function',
          function: {
            name: c.name,
            arguments: JSON.stringify(c.args || {}),
          },
        })),
      });
    } else if (m.role === 'tool_results') {
      for (const r of m.results) {
        apiMessages.push({
          role: 'tool',
          tool_call_id: r.callId,
          content: JSON.stringify(r.response),
        });
      }
    }
  }

  const shouldAttachTools =
    includeTools && !(isLocal && isSimpleConversationalPrompt(effectiveMessages));
  const rawTools = shouldAttachTools ? getActiveOpenAiTools(runtime.profile) : [];
  const tools = isLocal ? buildCompactOpenAiTools(rawTools) : rawTools;
  const body: Record<string, unknown> = {
    model: runtime.modelName,
    messages: apiMessages,
    max_tokens: maxTokens,
  };
  if (tools.length > 0) {
    body.tools = tools;
  }
  if (isLocal) {
    if (!isMinimalTest) {
      body.stream = true;
    }
    body.temperature = 0.2;
    body.chat_template_kwargs = { enable_thinking: false };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...runtime.extraHeaders,
  };
  if (runtime.apiKey) {
    headers.Authorization = `Bearer ${runtime.apiKey}`;
  }

  const sendOpenAiRequest = async (payload: Record<string, unknown>) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const inactivityMs = isLocal ? 180000 : 120000;
    const resetInactivity = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        controller.abort(
          new Error(
            isLocal
              ? 'O modelo local ficou sem responder por 3 minutos. Verifique se o PC está sobrecarregado ou tente diminuir o Contexto (tokens) / usar CPU.'
              : `Tempo limite excedido ao aguardar resposta de ${runtime.providerLabel}.`
          )
        );
      }, inactivityMs);
    };

    resetInactivity();
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      if (res.ok && isLocal && contentType.includes('text/event-stream')) {
        resetInactivity();
        return await readOpenAiSseStream(res, resetInactivity, onStatus);
      }

      const rawBody = await res.text().catch(() => '');
      let data: {
        error?: { message?: string } | string;
        message?: string;
        detail?: string;
        title?: string;
        choices?: Array<{
          message?: {
            content?: string | null;
            reasoning_content?: string | null;
            tool_calls?: Array<{
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
      } = {};

      if (rawBody) {
        try {
          data = JSON.parse(rawBody) as typeof data;
        } catch {
          // plain text error body
        }
      }

      if (!res.ok) {
        const errMsg =
          typeof data?.error === 'string'
            ? data.error
            : data?.error?.message ||
              data?.detail ||
              data?.message ||
              data?.title ||
              rawBody.trim().slice(0, 240) ||
              `Erro HTTP ${res.status} em ${endpoint}`;
        throw new Error(`${runtime.providerLabel}: ${errMsg}`);
      }

      const msg = data.choices?.[0]?.message;
      const cleanedContent = stripThinkTags(msg?.content || '');
      const text = cleanedContent || stripThinkTags(msg?.reasoning_content || '');
      const rawCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
      const calls: UnifiedToolCall[] = rawCalls.map((tc) => {
        let parsedArgs: Record<string, unknown> = {};
        if (tc.function?.arguments) {
          try {
            parsedArgs = JSON.parse(tc.function.arguments) as Record<string, unknown>;
          } catch {
            parsedArgs = {};
          }
        }
        return {
          id: tc.id || crypto.randomUUID(),
          name: tc.function?.name || 'unknown_tool',
          args: parsedArgs,
        };
      });

      return { text, calls };
    } catch (err: unknown) {
      if (controller.signal.aborted && controller.signal.reason instanceof Error) {
        throw controller.signal.reason;
      }
      if (isLocal && err instanceof Error && /fetch failed|ECONNREFUSED|socket/i.test(err.message)) {
        throw new Error(
          `Não foi possível conectar ao servidor local em ${endpoint}. Abra "Chaves de API → Motor Local Embutido (Nemotron)" e clique em Iniciar (ou verifique se seu Ollama/LM Studio está rodando).`
        );
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    return await sendOpenAiRequest(body);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    // Fallback if a custom local server rejects chat_template_kwargs
    if (isLocal && body.chat_template_kwargs && /chat_template|unknown|unexpected|invalid/i.test(msg)) {
      const retryBody = { ...body };
      delete retryBody.chat_template_kwargs;
      return await sendOpenAiRequest(retryBody);
    }
    throw err;
  }
}

function shortTargetLabel(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const base = s.split(/[\\/]/).filter(Boolean).pop() || s;
  return base.length > 28 ? `${base.slice(0, 28)}…` : base;
}

function describeToolActivity(name: string, args: Record<string, unknown>): string {
  const file = shortTargetLabel(args.path);
  switch (name) {
    case 'list_directory':
      return file ? `listando ${file}...` : 'listando pasta...';
    case 'find_files':
      return 'procurando arquivos...';
    case 'search_in_files':
      return 'pesquisando nos arquivos...';
    case 'read_file':
      return file ? `lendo ${file}...` : 'lendo arquivo...';
    case 'write_file':
      return file ? `salvando ${file}...` : 'salvando arquivo...';
    case 'edit_file_replace':
      return file ? `editando ${file}...` : 'editando arquivo...';
    case 'delete_file':
      return file ? `apagando ${file}...` : 'apagando arquivo...';
    case 'list_trash':
      return 'consultando lixeira...';
    case 'restore_trash_item':
      return 'restaurando da lixeira...';
    case 'run_cli_command': {
      const cmd = String(args.command || '').trim().split(/\s+/)[0] || '';
      return cmd ? `executando ${cmd}...` : 'executando comando...';
    }
    case 'desktop_system_info':
      return 'verificando sistema...';
    case 'desktop_list_processes':
      return 'listando processos...';
    case 'desktop_clipboard':
      return args.action === 'write' ? 'copiando texto...' : 'lendo área de transferência...';
    case 'desktop_open_target':
      return shortTargetLabel(args.target)
        ? `abrindo ${shortTargetLabel(args.target)}...`
        : 'abrindo alvo...';
    case 'desktop_windows_control':
      return 'controlando janelas...';
    case 'web_fetch_snapshot':
      return 'lendo página web...';
    case 'web_extract_links':
      return 'extraindo links...';
    case 'web_download_file': {
      const dlTarget = shortTargetLabel(args.filename || args.url);
      return dlTarget ? `baixando ${dlTarget}...` : 'baixando arquivo...';
    }
    default:
      return name.startsWith('ext_') ? `executando ferramenta MCP...` : `executando ${name}...`;
  }
}

async function processToolQueue(
  runtime: AgentRuntimeConfig,
  messages: UnifiedMessage[],
  calls: UnifiedToolCall[],
  collectedResults: UnifiedToolResult[],
  traces: AgentTraceStep[],
  media: AgentMediaItem[],
  onStatus?: (label: string) => void,
  stepContext: { stepsUsed: number; warnedAt80: boolean; stepWarning?: string } = {
    stepsUsed: 1,
    warnedAt80: false,
  }
): Promise<
  | { paused: true; output: AgentTurnOutput }
  | { paused: false; nextMessages: UnifiedMessage[] }
> {
  const policy = loadPolicy();

  for (let i = 0; i < calls.length; i += 1) {
    const call = calls[i];
    const name = call.name || 'unknown_tool';
    const args = (call.args || {}) as Record<string, unknown>;
    const meta = getToolMeta(name);

    if (!meta) {
      const errResult = { error: `Ferramenta desconhecida: ${name}` };
      collectedResults.push({ callId: call.id, name, response: errResult });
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

    const isBrowserOpenInSpecialist =
      runtime.profile === 'social_browser' && name === 'desktop_open_target';
    const isSafeWebDownload =
      name === 'web_download_file' &&
      getCapabilityDecision('createOrEditFile', policy) !== 'deny';
    const capDecision: PermissionAction =
      isBrowserOpenInSpecialist || isSafeWebDownload
        ? getCapabilityDecision('runMcpTool', policy)
        : getCapabilityDecision(meta.capabilityKey, policy);
    const mcpOverallDecision: PermissionAction = getCapabilityDecision('runMcpTool', policy);
    const effectiveDecision: PermissionAction =
      capDecision === 'deny' || mcpOverallDecision === 'deny'
        ? 'deny'
        : capDecision === 'ask' || mcpOverallDecision === 'ask'
          ? 'ask'
          : 'allow';

    const securityBlock = precheckSecurity(call, runtime.profile);
    if (securityBlock) {
      appendAuditLog({
        actor: 'agent',
        action: name,
        target: String(args.path || args.command || '.'),
        status: 'denied',
        detail: securityBlock,
      });
      recordErrorLog({
        source: 'mcp',
        title: `MCP bloqueado: ${name}`,
        message: securityBlock,
        target: `${name} → ${String(args.path || args.command || '.')}`.slice(0, 200),
      });
      collectedResults.push({ callId: call.id, name, response: { error: securityBlock } });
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
      recordErrorLog({
        source: 'mcp',
        title: `MCP negado: ${name}`,
        message: reason,
        target: `${name} → ${String(args.path || args.command || '.')}`.slice(0, 200),
      });
      collectedResults.push({ callId: call.id, name, response: { error: reason } });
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
        runtime,
        messages,
        currentCall: call,
        remainingCalls: calls.slice(i + 1),
        collectedResults: [...collectedResults],
        traces: [...traces],
        media: [...media],
        stepsUsed: stepContext.stepsUsed,
        warnedAt80: stepContext.warnedAt80,
      });

      return {
        paused: true,
        output: {
          status: 'awaiting_approval',
          text: '',
          model: runtime.modelName,
          traces,
          media: media.length > 0 ? [...media] : undefined,
          pendingApproval: approval,
          stepWarning: stepContext.stepWarning,
          stepsUsed: stepContext.stepsUsed,
          maxSteps: runtime.maxSteps,
        },
      };
    }

    try {
      onStatus?.(describeToolActivity(name, args));
      const result = await executeMcpTool(name, args, 'agent', {
        compact: runtime.tokenSaver,
      });
      appendUniqueMedia(media, extractMediaFromToolResult(name, result, policy));
      collectedResults.push({ callId: call.id, name, response: { result } });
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
      collectedResults.push({ callId: call.id, name, response: { error: msg } });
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

  const nextMessages: UnifiedMessage[] = [
    ...messages,
    { role: 'tool_results', results: collectedResults },
  ];
  return { paused: false, nextMessages };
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
    if (data?.range && data?.totalLines) {
      return `Arquivo lido (linhas ${data.range} de ${data.totalLines} · ${data?.size ?? 0} bytes)`;
    }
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
  if (toolName === 'desktop_system_info') {
    return `PC: ${data?.platform ?? 'desktop'} · ${data?.freeRamGb ?? '?'} GB RAM livre`;
  }
  if (toolName === 'desktop_list_processes') {
    return `${Array.isArray(data?.processes) ? data.processes.length : 0} processo(s) listado(s)`;
  }
  if (toolName === 'desktop_clipboard') {
    return data?.action === 'write' ? 'Texto copiado para o Clipboard' : 'Clipboard lido';
  }
  if (toolName === 'desktop_open_target') {
    return `Aberto: ${String(data?.target || '')}`;
  }
  if (toolName === 'desktop_windows_control') {
    return Array.isArray(data?.windows)
      ? `${data.windows.length} janela(s) listada(s)`
      : 'Ação de janela/notificação concluída';
  }
  if (toolName === 'web_fetch_snapshot') {
    return `Página lida: ${String(data?.title || data?.finalUrl || 'OK')}`;
  }
  if (toolName === 'web_extract_links') {
    return `${Array.isArray(data?.links) ? data.links.length : 0} link(s) extraído(s)`;
  }
  if (toolName === 'web_download_file') {
    const fileName = String(data?.fileName || 'arquivo');
    const bytes = Number(data?.bytes || 0);
    const sizeLabel =
      bytes >= 1024 * 1024
        ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
        : bytes >= 1024
          ? `${(bytes / 1024).toFixed(1)} KB`
          : `${bytes} B`;
    return `Baixado: ${fileName} (${sizeLabel})`;
  }
  if (toolName.startsWith('ext_')) {
    return `MCP externo (${String(data?.server || '')}): ${String(data?.tool || toolName)}`;
  }
  return 'Concluído';
}

function formatRemainingWarning(remaining: number): string {
  const unit = remaining === 1 ? 'etapa' : 'etapas';
  return `⚠️ Restam ${remaining} ${unit} para esta solicitação`;
}

async function continueAgentLoop(
  runtime: AgentRuntimeConfig,
  initialMessages: UnifiedMessage[],
  traces: AgentTraceStep[],
  media: AgentMediaItem[],
  onStatus?: (label: string) => void,
  onWarning?: (warning: string) => void,
  startStep = 0,
  initialWarned = false
): Promise<AgentTurnOutput> {
  let messages = initialMessages;
  const maxSteps = runtime.maxSteps;
  const warningThreshold = Math.ceil(maxSteps * 0.8);
  let warnedAt80 = initialWarned;
  let lastWarning: string | undefined;

  for (let step = startStep; step < maxSteps; step += 1) {
    const usedSteps = step + 1;
    const remaining = maxSteps - usedSteps;

    if (usedSteps >= warningThreshold && remaining > 0) {
      lastWarning = formatRemainingWarning(remaining);
      warnedAt80 = true;
      onWarning?.(lastWarning);
    }

    onStatus?.(step === 0 ? 'pensando...' : 'analisando resultados...');
    const res = await callProviderModel(runtime, messages, true, onStatus);

    if (res.calls.length > 0) {
      const updatedMessages: UnifiedMessage[] = [
        ...messages,
        {
          role: 'assistant_calls',
          text: res.text || undefined,
          calls: res.calls,
          geminiContent: res.geminiContent,
        },
      ];
      const queueRes = await processToolQueue(
        runtime,
        updatedMessages,
        res.calls,
        [],
        traces,
        media,
        onStatus,
        { stepsUsed: usedSteps, warnedAt80, stepWarning: lastWarning }
      );
      if (queueRes.paused) {
        return queueRes.output;
      }
      if (lastWarning && remaining > 0 && remaining <= 2) {
        // Gentle heads-up inside tool result context so model wraps up cleanly
        messages = [
          ...queueRes.nextMessages,
          {
            role: 'user',
            text: `[Sistema] ${lastWarning}. Se precisar de mais operações, resuma o progresso ou agrupe em um único script no Workspace.`,
          },
        ];
      } else {
        messages = queueRes.nextMessages;
      }
      continue;
    }

    const finalText = clampOutputText(res.text || 'Concluído.', runtime.maxOutputChars);
    appendUniqueMedia(media, extractMediaFromText(finalText, loadPolicy()));

    return {
      status: 'completed',
      text: finalText,
      model: runtime.modelName,
      traces,
      media: media.length > 0 ? [...media] : undefined,
      stepWarning: lastWarning,
      stepsUsed: usedSteps,
      maxSteps,
    };
  }

  return {
    status: 'completed',
    text: `Limite de etapas (${maxSteps}) do agente atingido para esta solicitação.`,
    model: runtime.modelName,
    traces,
    media: media.length > 0 ? [...media] : undefined,
    stepWarning: lastWarning,
    stepsUsed: maxSteps,
    maxSteps,
  };
}

export async function runAgentChat(
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  requestedModel?: string,
  requestedApiKeyId?: string,
  tokenSaver = true,
  onStatus?: (label: string) => void,
  requestedMaxSteps?: number,
  onWarning?: (warning: string) => void,
  profile: AgentProfile = 'general'
): Promise<AgentTurnOutput> {
  const runtime = resolveRuntimeConfig(
    requestedApiKeyId,
    requestedModel,
    tokenSaver,
    requestedMaxSteps,
    profile
  );
  const isLocal =
    runtime.apiFormat === 'openai_compatible' && isLocalLlmEndpoint(runtime.endpointUrl);
  const contextLimit = isLocal
    ? Math.max(1, Math.min(runtime.maxContextMessages || 6, 8))
    : Math.max(1, runtime.maxContextMessages || 14);
  const filtered = history.filter((m) => m.text.trim().length > 0);
  const sliced = filtered.slice(-contextLimit);

  const messages: UnifiedMessage[] = sliced.map((m, idx) => {
    const keepFull = !tokenSaver || idx >= sliced.length - 4;
    const text =
      !keepFull && m.text.length > 450
        ? `${m.text.slice(0, 450).trim()}\n...(resumido)`
        : m.text;
    return m.role === 'assistant'
      ? { role: 'assistant_text', text }
      : { role: 'user', text };
  });

  const traces: AgentTraceStep[] = [];
  const media: AgentMediaItem[] = [];
  return continueAgentLoop(runtime, messages, traces, media, onStatus, onWarning, 0, false);
}

export async function resolvePendingApproval(
  actionId: string,
  decision: 'approve' | 'deny',
  onStatus?: (label: string) => void,
  onWarning?: (warning: string) => void
): Promise<AgentTurnOutput> {
  const session = pendingStore.get(actionId);
  if (!session) {
    throw new Error('Solicitação de aprovação expirada ou não encontrada.');
  }
  pendingStore.delete(actionId);

  const {
    runtime,
    currentCall,
    remainingCalls,
    collectedResults,
    messages,
    traces,
    media = [],
    approval,
    stepsUsed,
    warnedAt80,
  } = session;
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
    collectedResults.push({ callId: currentCall.id, name, response: { error: reason } });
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
      onStatus?.(describeToolActivity(name, args));
      const result = await executeMcpTool(name, args, 'agent', {
        compact: runtime.tokenSaver,
      });
      appendUniqueMedia(media, extractMediaFromToolResult(name, result, loadPolicy()));
      collectedResults.push({ callId: currentCall.id, name, response: { result } });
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
      collectedResults.push({ callId: currentCall.id, name, response: { error: msg } });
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

  if (remainingCalls.length > 0) {
    const queueRes = await processToolQueue(
      runtime,
      messages,
      remainingCalls,
      collectedResults,
      traces,
      media,
      onStatus,
      { stepsUsed, warnedAt80 }
    );
    if (queueRes.paused) {
      return queueRes.output;
    }
    return continueAgentLoop(
      runtime,
      queueRes.nextMessages,
      traces,
      media,
      onStatus,
      onWarning,
      stepsUsed,
      warnedAt80
    );
  }

  const nextMessages: UnifiedMessage[] = [
    ...messages,
    { role: 'tool_results', results: collectedResults },
  ];
  return continueAgentLoop(
    runtime,
    nextMessages,
    traces,
    media,
    onStatus,
    onWarning,
    stepsUsed,
    warnedAt80
  );
}

export async function testVaultApiConnection(params: {
  provider: VaultProviderId;
  providerLabel?: string;
  apiFormat: ApiFormat;
  endpointUrl: string;
  modelName: string;
  apiKey: string;
  extraHeaders?: string;
}): Promise<{ ok: true; latencyMs: number; reply: string; modelName: string }> {
  const start = Date.now();
  const preset = getProviderPreset(params.provider);

  let apiKey = (params.apiKey || '').trim();
  if (params.apiFormat === 'gemini' && (!apiKey || isDemoPlaceholderKey(apiKey))) {
    const envKey =
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
        ? process.env.GEMINI_API_KEY
        : '';
    if (envKey) {
      apiKey = envKey;
    }
  }

  if (isDemoPlaceholderKey(apiKey)) {
    throw new Error(
      'Esta chave ainda está usando um token de demonstração. Cole sua API Key real para testar a conexão.'
    );
  }

  const effectiveEndpoint = (params.endpointUrl || preset.defaultEndpoint).trim();
  const isLocalEndpoint = isLocalLlmEndpoint(effectiveEndpoint);

  if (!apiKey && params.provider !== 'custom' && !isLocalEndpoint) {
    throw new Error('Informe a API Key / Token antes de testar.');
  }

  const runtime: AgentRuntimeConfig = {
    apiFormat: params.apiFormat || preset.apiFormat,
    provider: params.provider,
    providerLabel: params.providerLabel || preset.name,
    endpointUrl: effectiveEndpoint,
    modelName: (params.modelName || preset.defaultModel).trim(),
    apiKey,
    maxOutputChars: 1200,
    maxContextMessages: 2,
    extraHeaders: parseExtraHeaders(params.extraHeaders),
    tokenSaver: true,
    maxSteps: 1,
    profile: 'general',
  };

  const result = await callProviderModel(
    runtime,
    [{ role: 'user', text: 'OK' }],
    false,
    undefined,
    { minimalTest: true }
  );

  return {
    ok: true,
    latencyMs: Date.now() - start,
    reply: result.text || 'OK',
    modelName: runtime.modelName,
  };
}
