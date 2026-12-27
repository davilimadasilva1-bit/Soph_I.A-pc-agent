import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  RefreshCw,
  Send,
  Trash2,
  Check,
  Terminal,
  Server,
  Bot,
  Download,
  Cpu,
  Monitor,
} from 'lucide-react';
import type {
  ErrorLogDigestResponse,
  ErrorLogGroup,
  ErrorLogSource,
} from '../types';

interface ErrorLogsViewProps {
  onSendDigestToChat: (digestText: string) => void;
  onLogsMutated: () => void;
}

type FilterId = 'all' | 'new' | ErrorLogSource;

const FILTER_TABS: Array<{ id: FilterId; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'new', label: 'Novos' },
  { id: 'mcp', label: 'MCP' },
  { id: 'cli', label: 'CLI' },
  { id: 'agent', label: 'Agente / API' },
  { id: 'updater', label: 'Atualizador' },
  { id: 'server', label: 'Servidor' },
  { id: 'frontend', label: 'Interface' },
];

const SOURCE_META: Record<
  ErrorLogSource,
  { label: string; icon: typeof Server }
> = {
  mcp: { label: 'MCP', icon: Server },
  cli: { label: 'CLI', icon: Terminal },
  agent: { label: 'Agente / API', icon: Bot },
  updater: { label: 'Atualizador', icon: Download },
  server: { label: 'Servidor', icon: Cpu },
  frontend: { label: 'Interface', icon: Monitor },
};

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function ErrorLogsView({
  onSendDigestToChat,
  onLogsMutated,
}: ErrorLogsViewProps) {
  const [groups, setGroups] = useState<ErrorLogGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterId>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/error-logs');
      if (!res.ok) return;
      const data = (await res.json()) as { groups?: ErrorLogGroup[] };
      const list = data.groups || [];
      setGroups(list);
      setSelectedIds((prev) => {
        const valid = new Set(list.map((g) => g.id));
        const next = new Set<string>();
        prev.forEach((id) => {
          if (valid.has(id)) next.add(id);
        });
        return next;
      });
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const showToast = (text: string) => {
    setFeedback(text);
    setTimeout(() => {
      setFeedback((curr) => (curr === text ? null : curr));
    }, 3200);
  };

  const stats = useMemo(() => {
    const newGroups = groups.filter((g) => g.status === 'new').length;
    const sentGroups = groups.filter((g) => g.status === 'sent').length;
    const resolvedGroups = groups.filter((g) => g.status === 'resolved').length;
    const totalOccurrences = groups.reduce((s, g) => s + g.count, 0);
    return { newGroups, sentGroups, resolvedGroups, totalOccurrences };
  }, [groups]);

  const filteredGroups = useMemo(() => {
    if (filter === 'all') return groups;
    if (filter === 'new') return groups.filter((g) => g.status === 'new');
    return groups.filter((g) => g.source === filter);
  }, [groups, filter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSendForAnalysis = async (explicitIds?: string[]) => {
    const targetIds =
      explicitIds && explicitIds.length > 0
        ? explicitIds
        : selectedIds.size > 0
          ? Array.from(selectedIds)
          : undefined;

    setBusy(true);
    try {
      const res = await fetch('/api/error-logs/digest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targetIds, markAsSent: true }),
      });
      if (!res.ok) return;
      const digest = (await res.json()) as ErrorLogDigestResponse;
      if (!digest.digestText || digest.groupCount === 0) {
        showToast('Nenhum erro novo pendente para enviar.');
        return;
      }
      setSelectedIds(new Set());
      await fetchLogs();
      onLogsMutated();
      onSendDigestToChat(digest.digestText);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyDigest = async () => {
    const targetIds = selectedIds.size > 0 ? Array.from(selectedIds) : undefined;
    try {
      const res = await fetch('/api/error-logs/digest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targetIds, markAsSent: false }),
      });
      if (!res.ok) return;
      const digest = (await res.json()) as ErrorLogDigestResponse;
      if (!digest.digestText) {
        showToast('Nenhum erro novo para copiar.');
        return;
      }
      await navigator.clipboard.writeText(digest.digestText);
      showToast(`Resumo copiado (${digest.groupCount} grupo(s)).`);
    } catch {
      showToast('Não foi possível copiar o resumo.');
    }
  };

  const handleUpdateStatus = async (
    ids: string[],
    status: 'new' | 'sent' | 'resolved'
  ) => {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/error-logs/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, status }),
      });
      if (res.ok) {
        const data = (await res.json()) as { groups?: ErrorLogGroup[] };
        setGroups(data.groups || []);
        onLogsMutated();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteOne = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/error-logs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const data = (await res.json()) as { groups?: ErrorLogGroup[] };
        setGroups(data.groups || []);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        onLogsMutated();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async (mode: 'resolved' | 'all') => {
    setBusy(true);
    try {
      const res = await fetch('/api/error-logs/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      if (res.ok) {
        const data = (await res.json()) as { groups?: ErrorLogGroup[] };
        setGroups(data.groups || []);
        setSelectedIds(new Set());
        onLogsMutated();
        showToast(mode === 'resolved' ? 'Erros resolvidos removidos.' : 'Lista de logs limpa.');
      }
    } finally {
      setBusy(false);
    }
  };

  const sendButtonCount = selectedIds.size > 0 ? selectedIds.size : stats.newGroups;
  const sendButtonLabel =
    selectedIds.size > 0
      ? `Enviar ${selectedIds.size} selecionado(s) para análise detalhada`
      : stats.newGroups > 0
        ? `Enviar para análise detalhada (${stats.newGroups} novo${stats.newGroups > 1 ? 's' : ''})`
        : 'Enviar para análise detalhada';

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-50 dark:bg-[#0B0F17]">
      {/* Header & Primary Action */}
      <div className="shrink-0 border-b border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-[#0F1520]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Logs de erros
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Agrupamento e resumo feitos 100% por script (zero IA e zero peso na CPU). Só envia os erros novos ou selecionados quando você clicar abaixo.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs tabular-nums">
              <span className="font-medium text-amber-600 dark:text-amber-400">
                {stats.newGroups} novo(s)
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {stats.totalOccurrences} ocorrência(s) agrupadas
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {stats.sentGroups} já enviado(s)
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {stats.resolvedGroups} resolvido(s)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy || sendButtonCount === 0}
              onClick={() => void handleSendForAnalysis()}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendButtonLabel}</span>
            </button>
            <button
              type="button"
              disabled={busy || sendButtonCount === 0}
              onClick={() => void handleCopyDigest()}
              title="Copiar resumo compacto para a área de transferência"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copiar resumo</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchLogs()}
              title="Atualizar lista"
              aria-label="Atualizar lista de erros"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-white/15 dark:text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {stats.resolvedGroups > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClear('resolved')}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap"
              >
                Limpar resolvidos
              </button>
            )}
            {groups.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClear('all')}
                className="text-[11px] font-medium text-red-600 hover:underline dark:text-red-400 whitespace-nowrap"
              >
                Limpar tudo
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
            {feedback}
          </div>
        )}
      </div>

      {/* Grouped Error List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {loading && groups.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-xs text-slate-500">
            Carregando logs...
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white/60 px-6 text-center dark:border-slate-800 dark:bg-[#0F1520]/60">
            <CheckCircle2 className="h-7 w-7 text-emerald-500" />
            <div className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              {groups.length === 0
                ? 'Nenhum erro registrado'
                : 'Nenhum erro neste filtro'}
            </div>
            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              Qualquer falha de comando CLI, ferramenta MCP, atualizador, servidor ou interface aparecerá aqui agrupada automaticamente.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredGroups.map((g) => {
              const src = SOURCE_META[g.source] || SOURCE_META.server;
              const SrcIcon = src.icon;
              const isSelected = selectedIds.has(g.id);
              const isExpanded = expandedIds.has(g.id);

              const statusLabel =
                g.status === 'new'
                  ? 'Novo'
                  : g.status === 'sent'
                    ? 'Enviado'
                    : 'Resolvido';
              const statusColor =
                g.status === 'new'
                  ? 'text-amber-700 bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300'
                  : g.status === 'sent'
                    ? 'text-blue-700 bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-emerald-700 bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300';

              return (
                <div
                  key={g.id}
                  className={`rounded-xl border bg-white transition-colors dark:bg-[#111723] ${
                    isSelected
                      ? 'border-blue-500/60 ring-1 ring-blue-500/20'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start gap-3 p-3.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(g.id)}
                      aria-label={`Selecionar ${g.title}`}
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-blue-600"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          <SrcIcon className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                          {src.label}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                          {g.title}
                        </span>
                        <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {g.count}x
                        </span>
                        {typeof g.exitCode === 'number' && g.exitCode !== 0 && (
                          <span className="rounded px-1.5 py-0.5 font-mono text-[10px] bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300">
                            exit {g.exitCode}
                          </span>
                        )}
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${statusColor}`}>
                          {statusLabel}
                        </span>
                        <span className="ml-auto text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                          {formatTime(g.lastSeenAt)}
                        </span>
                      </div>

                      <p className="mt-1.5 break-words text-xs font-medium text-slate-800 dark:text-slate-200">
                        {g.message}
                      </p>

                      {g.target && (
                        <div className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Alvo: {g.target}
                        </div>
                      )}

                      <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" />
                        <span>{g.suggestedHint}</span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px]">
                        {g.detail && (
                          <button
                            type="button"
                            onClick={() => toggleExpand(g.id)}
                            className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            <span>{isExpanded ? 'Ocultar detalhe' : 'Ver detalhe limpo'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSendForAnalysis([g.id])}
                          className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          <Send className="h-3 w-3" />
                          <span>Enviar este para análise</span>
                        </button>
                        {g.status !== 'resolved' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdateStatus([g.id], 'resolved')}
                            className="inline-flex items-center gap-1 font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                          >
                            <Check className="h-3 w-3" />
                            <span>Marcar resolvido</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteOne(g.id)}
                          className="ml-auto inline-flex items-center gap-1 text-slate-400 hover:text-red-600 dark:text-slate-500 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remover</span>
                        </button>
                      </div>

                      {isExpanded && g.detail && (
                        <pre className="mt-2.5 max-h-52 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200 dark:border-slate-800">
                          {g.detail}
                        </pre>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
