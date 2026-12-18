import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Trash2,
  RotateCcw,
  RefreshCw,
  Search,
  FileText,
  Folder,
  Bot,
  User,
  AlertTriangle,
  X,
} from 'lucide-react';
import type { TrashItem } from '../types';

interface TrashViewProps {
  onWorkspaceMutated: () => void;
}

type ActorFilter = 'all' | 'agent' | 'user';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function TrashView({ onWorkspaceMutated }: TrashViewProps) {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ActorFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    content: string;
    truncated: boolean;
    binary: boolean;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/trash');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar lixeira.');
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar lixeira.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTrash();
  }, [loadTrash]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.deletedBy !== filter) return false;
      if (!q) return true;
      return (
        item.originalName.toLowerCase().includes(q) ||
        item.originalPath.toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) || null,
    [items, selectedId]
  );

  const stats = useMemo(() => {
    let byAgent = 0;
    let byUser = 0;
    let totalBytes = 0;
    for (const it of items) {
      if (it.deletedBy === 'agent') byAgent += 1;
      else byUser += 1;
      totalBytes += it.size || 0;
    }
    return { total: items.length, byAgent, byUser, totalBytes };
  }, [items]);

  async function handleSelect(item: TrashItem) {
    setSelectedId(item.id);
    setConfirmDeleteId(null);
    setPreview(null);
    setPreviewLoading(true);
    try {
      const res = await fetch(`/api/trash/${encodeURIComponent(item.id)}/preview`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar prévia.');
      setPreview({
        content: data.content || '',
        truncated: Boolean(data.truncated),
        binary: Boolean(data.binary),
      });
    } catch (err: unknown) {
      setPreview({
        content: err instanceof Error ? err.message : 'Não foi possível carregar a prévia.',
        truncated: false,
        binary: false,
      });
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleRestore(id: string) {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch('/api/trash/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao restaurar item.');
      setFeedback({
        type: 'ok',
        text: `Restaurado: ${data.restored?.originalPath || 'item restaurado'}.`,
      });
      if (selectedId === id) {
        setSelectedId(null);
        setPreview(null);
      }
      await loadTrash();
      onWorkspaceMutated();
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao restaurar item.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteForever(id: string) {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/trash/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao remover item da lixeira.');
      setConfirmDeleteId(null);
      setFeedback({
        type: 'ok',
        text: `Removido permanentemente: ${data.deleted?.originalName || 'item'}.`,
      });
      if (selectedId === id) {
        setSelectedId(null);
        setPreview(null);
      }
      await loadTrash();
      onWorkspaceMutated();
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao remover item da lixeira.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleEmptyTrash() {
    setEmptying(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/trash/empty', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao esvaziar a lixeira.');
      setConfirmEmpty(false);
      setSelectedId(null);
      setPreview(null);
      setFeedback({
        type: 'ok',
        text: `Lixeira esvaziada (${data.removed || 0} item(ns) removido(s)).`,
      });
      await loadTrash();
      onWorkspaceMutated();
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao esvaziar a lixeira.',
      });
    } finally {
      setEmptying(false);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Lixeira do App
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Itens apagados pela soph_I.A ou por você. Restaure para o caminho original ou remova definitivamente.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadTrash}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>

          {items.length > 0 && !confirmEmpty && (
            <button
              type="button"
              onClick={() => setConfirmEmpty(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Esvaziar lixeira
            </button>
          )}

          {confirmEmpty && (
            <div className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 dark:border-red-800 dark:bg-red-950/40">
              <span className="text-xs font-medium text-red-700 dark:text-red-300 whitespace-nowrap">
                Apagar tudo?
              </span>
              <button
                type="button"
                disabled={emptying}
                onClick={handleEmptyTrash}
                className="rounded bg-red-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {emptying ? 'Limpando...' : 'Sim'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmEmpty(false)}
                className="rounded px-1.5 py-0.5 text-xs text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Não
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Filters & summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-6 py-2.5 dark:border-slate-800 dark:bg-[#0D131D]">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'all', label: `Todos (${stats.total})` },
              { id: 'agent', label: `Apagados pela IA (${stats.byAgent})` },
              { id: 'user', label: `Apagados por você (${stats.byUser})` },
            ] as Array<{ id: ActorFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            {formatBytes(stats.totalBytes)}
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar por nome ou caminho..."
              className="w-56 rounded-lg border border-slate-200 bg-white py-1 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
            />
            {query && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`mx-6 mt-3 flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
            aria-label="Fechar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main split */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
        {/* Left: deleted items list */}
        <div className="overflow-y-auto border-b border-slate-200 lg:col-span-6 lg:border-b-0 lg:border-r dark:border-slate-800">
          {loading && items.length === 0 ? (
            <div className="flex h-full items-center justify-center p-8 text-xs text-slate-500">
              Carregando lixeira...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-10 text-center">
              <Trash2 className="h-8 w-8 text-slate-300 dark:text-slate-700" />
              <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                {items.length === 0 ? 'A lixeira está vazia' : 'Nenhum item corresponde ao filtro'}
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                {items.length === 0
                  ? 'Sempre que a soph_I.A ou você apagar um arquivo ou pasta vazia, ele aparecerá aqui.'
                  : 'Tente mudar o filtro de origem ou limpar o campo de busca.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredItems.map((item) => {
                const isSelected = selectedId === item.id;
                const isDir = item.itemType === 'directory';
                const canRestore = item.recoverable !== false;
                const isBusy = busyId === item.id;
                const isConfirming = confirmDeleteId === item.id;

                return (
                  <div
                    key={item.id}
                    onClick={() => handleSelect(item)}
                    className={`cursor-pointer px-5 py-3.5 transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/25'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {isDir ? (
                          <Folder className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        ) : (
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {item.originalName}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium shrink-0 ${
                                item.deletedBy === 'agent'
                                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {item.deletedBy === 'agent' ? (
                                <>
                                  <Bot className="h-2.5 w-2.5" />
                                  IA
                                </>
                              ) : (
                                <>
                                  <User className="h-2.5 w-2.5" />
                                  Você
                                </>
                              )}
                            </span>
                            {!canRestore && (
                              <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400 shrink-0">
                                Somente registro
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {item.originalPath}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                            {isDir ? 'Pasta vazia' : formatBytes(item.size)} ·{' '}
                            {new Date(item.deletedAt).toLocaleString('pt-BR')}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canRestore && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRestore(item.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Restaurar
                          </button>
                        )}

                        {!isConfirming ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(item.id)}
                            title="Remover permanentemente da lixeira"
                            aria-label="Remover permanentemente"
                            className="rounded-lg border border-transparent p-1.5 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:hover:border-red-900/60 dark:hover:bg-red-950/30 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteForever(item.id)}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              Apagar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-1 text-[11px] text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              Cancelar
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: preview panel */}
        <div className="flex min-h-0 flex-col overflow-hidden bg-white lg:col-span-6 dark:bg-[#0F1520]">
          {!selectedItem ? (
            <div className="flex h-full flex-col items-center justify-center p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              <FileText className="h-8 w-8 text-slate-300 dark:text-slate-700" />
              <p className="mt-3">
                Selecione um item da lista para ver os detalhes e o conteúdo antes de restaurar.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {selectedItem.originalName}
                  </div>
                  <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedItem.originalPath}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {selectedItem.recoverable !== false && (
                    <button
                      type="button"
                      disabled={busyId === selectedItem.id}
                      onClick={() => handleRestore(selectedItem.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restaurar item
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-200 bg-slate-50/70 px-5 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-[#0D131D] dark:text-slate-400">
                <span>
                  Origem:{' '}
                  <strong className="font-medium text-slate-800 dark:text-slate-200">
                    {selectedItem.deletedBy === 'agent' ? 'Apagado pela soph_I.A' : 'Apagado por você'}
                  </strong>
                </span>
                <span>
                  Data:{' '}
                  <strong className="font-medium text-slate-800 dark:text-slate-200">
                    {new Date(selectedItem.deletedAt).toLocaleString('pt-BR')}
                  </strong>
                </span>
                <span className="tabular-nums">
                  Tamanho:{' '}
                  <strong className="font-medium text-slate-800 dark:text-slate-200">
                    {selectedItem.itemType === 'directory' ? 'Pasta vazia' : formatBytes(selectedItem.size)}
                  </strong>
                </span>
              </div>

              <div className="min-h-0 flex-1 overflow-auto p-5">
                {previewLoading ? (
                  <div className="text-xs text-slate-500">Carregando prévia...</div>
                ) : preview ? (
                  <div className="space-y-3">
                    {preview.truncated && (
                      <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>Mostrando apenas os primeiros 128 KB deste arquivo.</span>
                      </div>
                    )}
                    <pre className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-200">
                      {preview.content || '(arquivo vazio)'}
                    </pre>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
