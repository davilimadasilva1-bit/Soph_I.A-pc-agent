import { useState, useEffect, useCallback } from 'react';
import { Server, Plus, Trash2, Wrench } from 'lucide-react';
import type { McpServerConfig } from '../types';

interface McpViewProps {
  onWorkspaceMutated: () => void;
}

export function McpView({ onWorkspaceMutated }: McpViewProps) {
  const [servers, setServers] = useState<McpServerConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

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

  async function addServer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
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

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Servidores MCP & Ferramentas do Agente
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Ative ou desative módulos do protocolo MCP expostos ao Gemini e registre servidores externos locais.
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
                      ? 'npx -y @modelcontextprotocol/server-filesystem C:\\Users\\MeuUsuario\\Docs'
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
            {servers.map((server) => (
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
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        {server.description}
                      </p>
                      <div className="mt-1.5 font-mono text-xs text-slate-500 dark:text-slate-400 break-all">
                        {server.commandOrUrl}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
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
                            <code className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                              {tool.name}
                            </code>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              Risco {tool.riskLevel === 'high' ? 'alto' : tool.riskLevel === 'medium' ? 'médio' : 'baixo'}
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
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
