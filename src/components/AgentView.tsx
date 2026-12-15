import { useState, useRef, useEffect } from 'react';
import {
  Send,
  ShieldAlert,
  Check,
  X,
  Wrench,
  ChevronDown,
  ChevronRight,
  Cpu,
  RotateCcw,
  Key,
  Zap,
} from 'lucide-react';
import type { ChatMessage, ProviderStatus, PermissionPolicy, SystemStatus } from '../types';

interface AgentViewProps {
  providers: ProviderStatus[];
  policy: PermissionPolicy;
  primaryKey?: SystemStatus['primaryKey'];
  vaultKeys?: SystemStatus['vaultKeys'];
  onWorkspaceMutated: () => void;
  onOpenSettings: () => void;
  onOpenApiKeys?: () => void;
}

export function AgentView({
  providers,
  policy,
  primaryKey,
  vaultKeys = [],
  onWorkspaceMutated,
  onOpenSettings,
  onOpenApiKeys,
}: AgentViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [selectedKeyId, setSelectedKeyId] = useState<string>('');
  const [tokenSaver, setTokenSaver] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('sophia_token_saver');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [loading, setLoading] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const effectiveKey =
    vaultKeys.find((k) => k.id === selectedKeyId) ||
    primaryKey ||
    vaultKeys[0] ||
    null;

  const anyApiReady =
    Boolean(effectiveKey?.hasKey || effectiveKey?.provider === 'custom') ||
    providers.some((p) => p.configured);

  async function sendPrompt() {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const historyPayload = nextMessages
        .filter((m) => !m.error && m.text.trim().length > 0)
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: historyPayload,
          apiKeyId: effectiveKey?.id,
          model: effectiveKey?.modelName,
          tokenSaver,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao consultar o agente.');
      }

      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        text:
          data.status === 'awaiting_approval'
            ? 'Solicitação pausada aguardando sua autorização para prosseguir:'
            : data.text || 'Concluído.',
        timestamp: new Date().toISOString(),
        model: data.model,
        traces: data.traces || [],
        pendingApproval: data.pendingApproval,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      onWorkspaceMutated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido.';
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: msg,
          timestamp: new Date().toISOString(),
          error: msg,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function handleApprovalDecision(
    messageId: string,
    actionId: string,
    decision: 'approve' | 'deny'
  ) {
    setResolvingId(actionId);
    try {
      const res = await fetch('/api/agent/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId, decision }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao processar decisão.');
      }

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          return {
            ...m,
            text:
              data.status === 'awaiting_approval'
                ? 'Ação anterior processada. Nova confirmação necessária:'
                : data.text || 'Operação finalizada.',
            traces: data.traces || m.traces,
            pendingApproval: data.pendingApproval,
          };
        })
      );
      onWorkspaceMutated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao confirmar operação.';
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: msg,
          timestamp: new Date().toISOString(),
          error: msg,
        },
      ]);
    } finally {
      setResolvingId(null);
    }
  }

  function formatCapabilityLabel(key: string): string {
    const map: Record<string, string> = {
      listAndFind: 'Busca',
      readFile: 'Leitura',
      createOrEditFile: 'Edição',
      deleteFile: 'Exclusão',
      runCli: 'CLI',
      runMcpTool: 'MCP',
    };
    return map[key] || key;
  }

  function formatPolicyState(val: string): string {
    if (val === 'allow') return 'Permitido';
    if (val === 'ask') return 'Confirmar';
    return 'Bloqueado';
  }

  return (
    <div className="flex h-full flex-col">
      {/* Sub-header toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
          {effectiveKey && (
            <button
              type="button"
              onClick={onOpenApiKeys}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
              title="Clique para editar chaves, modelos e limites"
            >
              <Key className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              <span>{effectiveKey.isPrimary ? 'API Ativa:' : 'API:'} {effectiveKey.keyName}</span>
              <span className="text-emerald-600/80 dark:text-emerald-400/80 font-normal">
                ({effectiveKey.providerLabel})
              </span>
            </button>
          )}
          <span className="font-medium text-slate-900 dark:text-slate-200">
            Política
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Edição: {formatPolicyState(policy.capabilities.createOrEditFile)}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Exclusão: {formatPolicyState(policy.capabilities.deleteFile)}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            CLI: {formatPolicyState(policy.capabilities.runCli)}
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="ml-1 text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap shrink-0"
          >
            Ajustar permissões
          </button>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <label
            htmlFor="agent-model-select"
            className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
          >
            <Cpu className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">API / Modelo</span>
          </label>
          <select
            id="agent-model-select"
            value={effectiveKey?.id || ''}
            onChange={(e) => setSelectedKeyId(e.target.value)}
            className="max-w-[260px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {vaultKeys.length > 0 ? (
              vaultKeys.map((vk) => (
                <option key={vk.id} value={vk.id}>
                  {vk.providerLabel} · {vk.modelName} {vk.isPrimary ? '(Ativa)' : ''}
                </option>
              ))
            ) : (
              <option value="">Google Gemini · gemini-4-hydrogen</option>
            )}
          </select>

          <button
            type="button"
            onClick={() => {
              const next = !tokenSaver;
              setTokenSaver(next);
              try {
                localStorage.setItem('sophia_token_saver', String(next));
              } catch {
                // ignore
              }
            }}
            title="Leitura fatiada por linhas, compactação de resultados antigos, filtro dinâmico de ferramentas e economia de raciocínio"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tokenSaver
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Economia: {tokenSaver ? 'Ativa' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => setMessages([])}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Nova conversa
          </button>
        </div>
      </div>

      {!anyApiReady && (
        <div className="border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          Nenhuma chave real ativa detectada. Configure sua chave na aba Chaves de API no menu lateral para ativar a assistente.
        </div>
      )}

      {/* Message stream */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-4xl space-y-6">

          {messages.map((msg) => {
            const hasTraces = Boolean(msg.traces && msg.traces.length > 0);
            const isTraceOpen = expandedTraces[msg.id] ?? true;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {msg.role === 'user' ? 'Você' : 'soph_I.A'}
                  </span>
                  {msg.model && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{msg.model}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {new Date(msg.timestamp).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                <div
                  className={`w-full max-w-3xl rounded-xl border px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'border-blue-600/30 bg-blue-600 text-white'
                      : msg.error
                        ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200'
                        : 'border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-[#111723] dark:text-slate-200'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{msg.text}</div>

                  {/* Tool Execution Trace */}
                  {hasTraces && msg.traces && (
                    <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTraces((prev) => ({
                            ...prev,
                            [msg.id]: !isTraceOpen,
                          }))
                        }
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        {isTraceOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        <Wrench className="h-3.5 w-3.5" />
                        <span>
                          {msg.traces.length} chamada(s) de ferramenta MCP/CLI
                        </span>
                      </button>

                      {isTraceOpen && (
                        <div className="mt-2 space-y-1.5">
                          {msg.traces.map((trace) => (
                            <div
                              key={trace.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-[#0B0F17]"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <code className="font-mono font-medium text-slate-900 dark:text-slate-100">
                                  {trace.toolName}
                                </code>
                                <span className="truncate font-mono text-slate-500 dark:text-slate-400">
                                  {JSON.stringify(trace.args)}
                                </span>
                              </div>
                              <span
                                className={`font-medium whitespace-nowrap shrink-0 ${
                                  trace.status === 'executed'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : trace.status === 'awaiting_approval'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {trace.resultSummary}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Interactive Approval Gate */}
                  {msg.pendingApproval && (
                    <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50/70 p-4 dark:border-amber-800/70 dark:bg-amber-950/20">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <div>
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Confirmação necessária ·{' '}
                              {formatCapabilityLabel(msg.pendingApproval.capabilityKey)}
                            </h4>
                            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                              {msg.pendingApproval.summary}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap">
                          Risco: {msg.pendingApproval.riskLevel === 'high' ? 'Alto' : 'Médio'}
                        </span>
                      </div>

                      <div className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-200 break-all">
                        {msg.pendingApproval.target}
                      </div>

                      {(msg.pendingApproval.previewBefore !== undefined ||
                        msg.pendingApproval.previewAfter !== undefined) && (
                        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                          {msg.pendingApproval.previewBefore !== undefined && (
                            <div>
                              <div className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                                Conteúdo atual
                              </div>
                              <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-700 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300">
                                {msg.pendingApproval.previewBefore || '(vazio)'}
                              </pre>
                            </div>
                          )}
                          {msg.pendingApproval.previewAfter !== undefined && (
                            <div>
                              <div className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                                Novo conteúdo proposto
                              </div>
                              <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-700 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300">
                                {msg.pendingApproval.previewAfter || '(vazio)'}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={resolvingId === msg.pendingApproval.id}
                          onClick={() =>
                            handleApprovalDecision(
                              msg.id,
                              msg.pendingApproval!.id,
                              'approve'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Aprovar e executar
                        </button>
                        <button
                          type="button"
                          disabled={resolvingId === msg.pendingApproval.id}
                          onClick={() =>
                            handleApprovalDecision(
                              msg.id,
                              msg.pendingApproval!.id,
                              'deny'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                        >
                          <X className="h-3.5 w-3.5" />
                          Recusar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex items-start">
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-[#111723] dark:text-slate-400">
                soph_I.A está analisando os arquivos e executando ferramentas permitidas...
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Prompt composer */}
      <div className="border-t border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-[#0F1520]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt();
          }}
          className="mx-auto flex max-w-4xl items-end gap-3"
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendPrompt();
              }
            }}
            placeholder="Peça à soph_I.A para encontrar, ler, editar, apagar arquivos ou rodar comandos CLI..."
            className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" />
            Enviar
          </button>
        </form>
      </div>
    </div>
  );
}
