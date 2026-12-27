import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ErrorLogCategory,
  ErrorLogDigestResponse,
  ErrorLogGroup,
  ErrorLogSeverity,
  ErrorLogSource,
  ErrorLogStatus,
} from '../src/types.ts';
import { CONFIG_DIR, ensureInitialized } from './storage.ts';

const ERROR_LOGS_FILE = path.join(CONFIG_DIR, 'error-logs.json');
const MAX_GROUPS = 250;
const MAX_DETAIL_LINES = 14;
const MAX_DETAIL_CHARS = 1800;

export interface RecordErrorInput {
  source: ErrorLogSource;
  title?: string;
  message: string;
  detail?: string;
  target?: string;
  exitCode?: number | null;
  statusCode?: number | null;
  severity?: ErrorLogSeverity;
}

const SOURCE_LABELS: Record<ErrorLogSource, string> = {
  mcp: 'MCP',
  cli: 'CLI',
  agent: 'Agente / API',
  updater: 'Atualizador',
  server: 'Servidor',
  frontend: 'Interface',
};

const CATEGORY_LABELS: Record<ErrorLogCategory, string> = {
  timeout: 'Tempo limite',
  http_auth: 'Autenticação / Limite HTTP',
  not_found: 'Não encontrado',
  permission: 'Permissão / Política',
  cli_exit: 'Falha de comando CLI',
  mcp_tool: 'Falha de ferramenta MCP',
  network: 'Conexão / Rede',
  syntax_runtime: 'Execução / Sintaxe',
  update: 'Atualização',
  other: 'Erro geral',
};

function cleanDetailText(raw?: string): string {
  if (!raw) return '';
  const lines = String(raw)
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const filtered: string[] = [];
  let prev = '';
  for (const line of lines) {
    const trimmed = line.trim();
    // Skip noisy stack frames from node_modules / internal node runtime
    if (/^\s*at\s+.*(node_modules|node:internal|internal\/)/i.test(trimmed)) {
      continue;
    }
    // Collapse consecutive duplicate lines
    if (trimmed === prev) continue;
    prev = trimmed;
    filtered.push(trimmed.slice(0, 220));
    if (filtered.length >= MAX_DETAIL_LINES) break;
  }

  const joined = filtered.join('\n');
  return joined.length > MAX_DETAIL_CHARS
    ? `${joined.slice(0, MAX_DETAIL_CHARS)}\n...(truncado)`
    : joined;
}

function normalizeForFingerprint(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/\b\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}:\d{2}(?:\.\d+)?z?\b/g, '<ts>')
    .replace(/\b\d{2}:\d{2}:\d{2}\b/g, '<time>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/:\d{1,5}(?::\d{1,5})?\b/g, ':<n>')
    .replace(/\b\d+ms\b/g, '<ms>')
    .replace(/\b\d{4,}\b/g, '<num>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function classifyError(input: RecordErrorInput): {
  category: ErrorLogCategory;
  severity: ErrorLogSeverity;
  suggestedHint: string;
} {
  const hay = `${input.title || ''} ${input.message || ''} ${input.detail || ''} ${input.target || ''}`.toLowerCase();
  const code = input.statusCode ?? null;

  if (code === 401 || code === 403 || /\bhttp\s*(401|403)\b|api\s*key|unauthorized|forbidden|rate\s*limit|limite.*api|chave.*inv[aá]lida/.test(hay)) {
    return {
      category: 'http_auth',
      severity: 'error',
      suggestedHint: 'Verifique a chave de API, permissões ou limite temporário do serviço.',
    };
  }
  if (/timeout|timed out|tempo limite|aborterror|etimedout|und_err_headers_timeout/.test(hay)) {
    return {
      category: 'timeout',
      severity: 'warning',
      suggestedHint: 'A operação excedeu o tempo máximo. Tente novamente ou reduza o escopo/tamanho da tarefa.',
    };
  }
  if (/bloquead|negad|denied|allowlist|blocklist|permiss[aã]o|eacces|eperm|pol[ií]tica|operadores.*shell|protegid/.test(hay)) {
    return {
      category: 'permission',
      severity: 'warning',
      suggestedHint: 'A ação foi barrada pelas regras de permissão ou pelo sistema operacional. Confira a aba Permissões.',
    };
  }
  if (code === 404 || /enoent|n[aã]o encontrad|not found|no such file|caminho.*in[eé]xistente|does not exist/.test(hay)) {
    return {
      category: 'not_found',
      severity: 'warning',
      suggestedHint: 'Confirme se o caminho, arquivo, comando ou rota realmente existe.',
    };
  }
  if (/econnrefused|enotfound|fetch failed|network|sem conex[aã]o|socket|econnreset|offline/.test(hay)) {
    return {
      category: 'network',
      severity: 'error',
      suggestedHint: 'Falha de rede ou servidor indisponível. Verifique internet, URL ou se o serviço está aberto.',
    };
  }
  if (input.source === 'updater' || /atualiza[cç][aã]o|release|instalador/.test(hay)) {
    return {
      category: 'update',
      severity: 'error',
      suggestedHint: 'Confira o link do repositório GitHub e se há uma release com arquivo .exe publicada.',
    };
  }
  if (input.source === 'cli' || (typeof input.exitCode === 'number' && input.exitCode !== 0)) {
    return {
      category: 'cli_exit',
      severity: 'error',
      suggestedHint: 'O comando terminou com erro. Confira a sintaxe, argumentos e o trecho de saída (stderr).',
    };
  }
  if (input.source === 'mcp') {
    return {
      category: 'mcp_tool',
      severity: 'error',
      suggestedHint: 'Uma ferramenta MCP falhou. Verifique os argumentos, conexão do servidor MCP ou permissões.',
    };
  }
  if (/syntaxerror|typeerror|referenceerror|json\.parse|unexpected token|cannot read propert/.test(hay)) {
    return {
      category: 'syntax_runtime',
      severity: 'critical',
      suggestedHint: 'Erro interno de código ou formato de dados inválido.',
    };
  }
  return {
    category: 'other',
    severity: input.severity || 'error',
    suggestedHint: 'Verifique a mensagem principal e os detalhes abaixo ou envie este resumo para análise detalhada.',
  };
}

function buildAutoSummary(
  input: RecordErrorInput,
  category: ErrorLogCategory,
  message: string
): string {
  const srcLabel = SOURCE_LABELS[input.source] || input.source;
  const catLabel = CATEGORY_LABELS[category];
  const shortMsg = message.replace(/\s+/g, ' ').trim().slice(0, 150);
  const targetPart = input.target
    ? ` (${input.target.replace(/\s+/g, ' ').trim().slice(0, 60)})`
    : '';
  const codePart =
    typeof input.exitCode === 'number' && input.exitCode !== 0
      ? ` [exit ${input.exitCode}]`
      : typeof input.statusCode === 'number' && input.statusCode >= 400
        ? ` [HTTP ${input.statusCode}]`
        : '';
  return `[${srcLabel} · ${catLabel}]${codePart}${targetPart}: ${shortMsg}`;
}

function loadGroupsRaw(): ErrorLogGroup[] {
  ensureInitialized();
  try {
    if (!fs.existsSync(ERROR_LOGS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(ERROR_LOGS_FILE, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as ErrorLogGroup[]) : [];
  } catch {
    return [];
  }
}

function saveGroupsRaw(groups: ErrorLogGroup[]): void {
  ensureInitialized();
  try {
    fs.writeFileSync(ERROR_LOGS_FILE, JSON.stringify(groups.slice(0, MAX_GROUPS), null, 2), 'utf-8');
  } catch {
    // never crash main operation due to error log persistence failure
  }
}

export function recordErrorLog(input: RecordErrorInput): ErrorLogGroup | null {
  try {
    const cleanMsg = String(input.message || '').replace(/\r/g, '').trim();
    if (!cleanMsg) return null;

    const cleanTarget = input.target ? String(input.target).trim().slice(0, 220) : undefined;
    const cleanTitle = input.title ? String(input.title).trim().slice(0, 120) : undefined;
    const cleanDetail = cleanDetailText(input.detail);
    const { category, severity, suggestedHint } = classifyError(input);
    const fpBase = `${input.source}|${category}|${normalizeForFingerprint(cleanTarget || '')}|${normalizeForFingerprint(cleanMsg)}`;
    const fingerprint = crypto.createHash('sha1').update(fpBase).digest('hex').slice(0, 16);

    const now = new Date().toISOString();
    const groups = loadGroupsRaw();
    const existingIdx = groups.findIndex((g) => g.fingerprint === fingerprint);

    if (existingIdx !== -1) {
      const existing = groups[existingIdx];
      const updated: ErrorLogGroup = {
        ...existing,
        count: existing.count + 1,
        lastSeenAt: now,
        severity: input.severity || severity,
        // Re-mark as 'new' if it was previously marked resolved or sent and keeps happening
        status: existing.status === 'new' ? 'new' : 'new',
        detail: cleanDetail || existing.detail,
        exitCode: input.exitCode ?? existing.exitCode,
        statusCode: input.statusCode ?? existing.statusCode,
        summary: buildAutoSummary(input, category, cleanMsg),
        suggestedHint,
      };
      groups.splice(existingIdx, 1);
      groups.unshift(updated);
      saveGroupsRaw(groups);
      return updated;
    }

    const created: ErrorLogGroup = {
      id: crypto.randomUUID(),
      fingerprint,
      source: input.source,
      category,
      severity: input.severity || severity,
      title: cleanTitle || `${SOURCE_LABELS[input.source]} · ${CATEGORY_LABELS[category]}`,
      message: cleanMsg.slice(0, 500),
      summary: buildAutoSummary(input, category, cleanMsg),
      suggestedHint,
      detail: cleanDetail || undefined,
      target: cleanTarget,
      exitCode: typeof input.exitCode === 'number' ? input.exitCode : undefined,
      statusCode: typeof input.statusCode === 'number' ? input.statusCode : undefined,
      count: 1,
      status: 'new',
      firstSeenAt: now,
      lastSeenAt: now,
    };

    groups.unshift(created);
    saveGroupsRaw(groups);
    return created;
  } catch {
    return null;
  }
}

export function listErrorLogs(): ErrorLogGroup[] {
  return loadGroupsRaw().sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}

export function getNewErrorLogCount(): number {
  return loadGroupsRaw().filter((g) => g.status === 'new').length;
}

export function updateErrorLogStatus(ids: string[], status: ErrorLogStatus): ErrorLogGroup[] {
  const idSet = new Set(ids);
  const now = new Date().toISOString();
  const groups = loadGroupsRaw().map((g) => {
    if (!idSet.has(g.id)) return g;
    return {
      ...g,
      status,
      ...(status === 'sent' ? { lastSentAt: now } : {}),
    };
  });
  saveGroupsRaw(groups);
  return groups;
}

export function deleteErrorLog(id: string): boolean {
  const groups = loadGroupsRaw();
  const next = groups.filter((g) => g.id !== id);
  if (next.length === groups.length) return false;
  saveGroupsRaw(next);
  return true;
}

export function clearErrorLogs(mode: 'all' | 'resolved' = 'all'): number {
  const groups = loadGroupsRaw();
  if (mode === 'resolved') {
    const next = groups.filter((g) => g.status !== 'resolved');
    saveGroupsRaw(next);
    return groups.length - next.length;
  }
  saveGroupsRaw([]);
  return groups.length;
}

export function buildIncrementalErrorDigest(options: {
  ids?: string[];
  markAsSent?: boolean;
}): ErrorLogDigestResponse {
  const groups = listErrorLogs();
  const hasExplicitIds = Array.isArray(options.ids) && options.ids.length > 0;
  const idSet = new Set(options.ids || []);

  const selected = hasExplicitIds
    ? groups.filter((g) => idSet.has(g.id))
    : groups.filter((g) => g.status === 'new');

  if (selected.length === 0) {
    return {
      digestText: '',
      groupIds: [],
      groupCount: 0,
      totalOccurrences: 0,
    };
  }

  const totalOccurrences = selected.reduce((sum, g) => sum + g.count, 0);
  const bySource = new Map<string, number>();
  for (const g of selected) {
    const label = SOURCE_LABELS[g.source] || g.source;
    bySource.set(label, (bySource.get(label) || 0) + g.count);
  }
  const sourceSummary = Array.from(bySource.entries())
    .map(([label, n]) => `${label}: ${n}`)
    .join(' · ');

  const lines: string[] = [
    `Faça uma análise detalhada deste resumo compacto de erros da soph_I.A (${selected.length} grupo(s) · ${totalOccurrences} ocorrência(s) · ${sourceSummary}). Explique a causa provável e a solução prática para cada item:`,
    '',
  ];

  // Cap digest to 15 groups max to keep token usage tiny
  const limited = selected.slice(0, 15);
  limited.forEach((g, idx) => {
    const srcLabel = SOURCE_LABELS[g.source] || g.source;
    const catLabel = CATEGORY_LABELS[g.category] || g.category;
    const codeTag =
      typeof g.exitCode === 'number' && g.exitCode !== 0
        ? ` | exit ${g.exitCode}`
        : typeof g.statusCode === 'number' && g.statusCode >= 400
          ? ` | HTTP ${g.statusCode}`
          : '';
    lines.push(`${idx + 1}. [${srcLabel} · ${catLabel}] (${g.count}x${codeTag}) ${g.message.slice(0, 260)}`);
    if (g.target) {
      lines.push(`   Alvo/Comando: ${g.target.slice(0, 160)}`);
    }
    if (g.detail) {
      const compactDetail = g.detail
        .split('\n')
        .slice(0, 4)
        .join(' | ')
        .slice(0, 320);
      if (compactDetail && compactDetail !== g.message) {
        lines.push(`   Detalhe: ${compactDetail}`);
      }
    }
  });

  if (selected.length > limited.length) {
    lines.push(`\n(+${selected.length - limited.length} grupo(s) adicionais omitidos para manter o resumo curto.)`);
  }

  const groupIds = selected.map((g) => g.id);
  if (options.markAsSent) {
    updateErrorLogStatus(groupIds, 'sent');
  }

  return {
    digestText: lines.join('\n'),
    groupIds,
    groupCount: selected.length,
    totalOccurrences,
  };
}
