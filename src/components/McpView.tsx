import { useState, useEffect, useCallback } from 'react';
import {
  Server,
  Plus,
  Trash2,
  Wrench,
  RefreshCw,
  Monitor,
  Globe,
  FileText,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { MCP_CATALOG_PRESETS, type McpCatalogPreset, type McpServerConfig } from '../types';

interface McpViewProps {
  onWorkspaceMutated: () => void;
}

export function McpView({ onWorkspaceMutated }: McpViewProps) {
  const [servers, setServers] = useState<McpServerConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [addingPresetId, setAddingPresetId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [name, setName] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'http'>('stdio');
  const [commandOrUrl, setCommandOrUrl] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fetchServers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/mcp');
      const data = await res.json();
      setServers(data.servers || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchServers();
  }, [fetchServers]);

  async function toggleServer(id: string, enabled: boolean) {
    const res = await fetch(`/api/mcp/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = await res.json();
    if (res.ok) {
      setServers(data.servers || []);
      onWorkspaceMutated();
    }
  }

  async function syncServer(id: string) {
    setSyncingId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/mcp/${encodeURIComponent(id)}/sync`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.servers) {
        setServers(data.servers);
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Falha ao sincronizar tools do servidor MCP.');
      }
      setFeedback({
        type: 'ok',
        text: `${data.server?.name || 'Servidor'} sincronizado (${data.server?.tools?.length || 0} ferramenta(s) descoberta(s)).`,
      });
      onWorkspaceMutated();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao sincronizar servidor MCP.',
      });
    } finally {
      setSyncingId(null);
    }
  }

  async function installPreset(preset: McpCatalogPreset) {
    setAddingPresetId(preset.id);
    setFeedback(null);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: preset.name,
          transport: preset.transport,
          commandOrUrl: preset.commandOrUrl,
          description: `${preset.description} (${preset.repo})`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao adicionar servidor MCP.');
      setServers(data.servers || []);
      onWorkspaceMutated();

      if (data.created?.id) {
        await syncServer(data.created.id);
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao instalar integração MCP.',
      });
    } finally {
      setAddingPresetId(null);
    }
  }

  async function addServer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, transport, commandOrUrl, description }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao adicionar servidor MCP.');
      setServers(data.servers || []);
      setName('');
      setCommandOrUrl('');
      setDescription('');
      setShowAdd(false);
      onWorkspaceMutated();

      if (data.created?.id) {
        await syncServer(data.created.id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar MCP.');
    }
  }

  async function deleteServer(id: string) {
    const res = await fetch(`/api/mcp/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (res.ok) {
      setServers(data.servers || []);
      onWorkspaceMutated();
    }
  }

  function getPresetIcon(id: string) {
    if (id.includes('windows')) return Monitor;
    if (id.includes('playwright')) return Globe;
    return FileText;
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Servidores MCP & Integrações Desktop
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Módulos nativos (Windows OS, Navegador Leve, Arquivos, CLI) e cliente MCP real para servidores externos via stdio/HTTP.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Adicionar servidor MCP
          </button>
        </div>

        {feedback && (
          <div
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Recommended GitHub Desktop & Browser MCP Presets */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Integrações Desktop & Navegador (Catálogo GitHub MCP)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Adicione servidores MCP externos com 1 clique via protocolo @modelcontextprotocol/sdk.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {MCP_CATALOG_PRESETS.map((preset) => {
              const Icon = getPresetIcon(preset.id);
              const alreadyAdded = servers.some(
                (s) => s.commandOrUrl.trim() === preset.commandOrUrl.trim()
              );
              const busy = addingPresetId === preset.id;
              return (
                <div
                  key={preset.id}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#0B0F17]"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {preset.name}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      {preset.description}
                    </p>
                    <div className="mt-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {preset.commandOrUrl}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-500">
                      {preset.requirementHint}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={alreadyAdded || busy}
                    onClick={() => installPreset(preset)}
                    className={`mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      alreadyAdded
                        ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 cursor-default'
                        : 'bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50'
                    }`}
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Conectando...
                      </>
                    ) : alreadyAdded ? (
                      'Adicionado na lista'
                    ) : (
                      'Adicionar & Sincronizar'
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {showAdd && (
          <form
            onSubmit={addServer}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Novo servidor MCP externo
            </h3>
            {error && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>
            )}
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome do servidor
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Git Local MCP"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Transporte
                </label>
                <select
                  value={transport}
                  onChange={(e) =>
                    setTransport(e.target.value === 'http' ? 'http' : 'stdio')
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                >
                  <option value="stdio">stdio (processo local)</option>
                  <option value="http">HTTP / SSE</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Comando ou URL
                </label>
                <input
                  type="text"
                  required
                  value={commandOrUrl}
                  onChange={(e) => setCommandOrUrl(e.target.value)}
                  placeholder={
                    transport === 'stdio'
                      ? 'npx -y @playwright/mcp@latest'
                      : 'http://127.0.0.1:4100/mcp'
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Descrição
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Descreva o objetivo deste servidor MCP"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Salvar servidor
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="text-xs text-slate-500">Carregando servidores MCP...</div>
        ) : (
          <div className="space-y-4">
            {servers.map((server) => {
              const isSyncing = syncingId === server.id;
              return (
                <div
                  key={server.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                        <Server className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {server.name}
                          </h3>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            · {server.transport.toUpperCase()} ·{' '}
                            {server.enabled ? 'Ativo' : 'Desativado'}
                          </span>
                          {server.lastSyncedAt && (
                            <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                              · Sincronizado em{' '}
                              {new Date(server.lastSyncedAt).toLocaleTimeString('pt-BR')}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          {server.description}
                        </p>
                        <div className="mt-1.5 font-mono text-xs text-slate-500 dark:text-slate-400 break-all">
                          {server.commandOrUrl}
                        </div>
                        {server.lastError && (
                          <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                            Último erro de conexão: {server.lastError}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!server.builtin && (
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() => syncServer(server.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                          />
                          {isSyncing ? 'Sincronizando...' : 'Sincronizar tools'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleServer(server.id, !server.enabled)}
                        className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          server.enabled
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {server.enabled ? 'Ativado' : 'Ativar'}
                      </button>

                      {!server.builtin && (
                        <button
                          type="button"
                          onClick={() => deleteServer(server.id)}
                          aria-label={`Remover ${server.name}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {server.tools.length > 0 && (
                    <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <Wrench className="h-3.5 w-3.5" />
                        <span>Ferramentas expostas ({server.tools.length})</span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {server.tools.map((tool) => (
                          <div
                            key={tool.name}
                            className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-[#0B0F17]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <code className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                {tool.externalName || tool.name}
                              </code>
                              <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                                Risco{' '}
                                {tool.riskLevel === 'high'
                                  ? 'alto'
                                  : tool.riskLevel === 'medium'
                                    ? 'médio'
                                    : 'baixo'}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                              {tool.description}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
