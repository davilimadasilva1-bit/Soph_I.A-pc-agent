import { useState, useEffect, useRef, useCallback } from 'react';
import {
  FolderDown,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import type { DownloadItem } from '../types';

interface DownloadsPopoverProps {
  onOpenFolder: (folderPath: string, filePath?: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function DownloadsPopover({ onOpenFolder }: DownloadsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<DownloadItem[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchDownloads = useCallback(async () => {
    try {
      const res = await fetch('/api/downloads');
      if (!res.ok) return;
      const data = await res.json();
      setItems(Array.isArray(data.items) ? data.items : []);
      setActiveCount(Number(data.activeCount || 0));
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    fetchDownloads();
  }, [fetchDownloads]);

  useEffect(() => {
    const intervalMs = open || activeCount > 0 ? 1000 : 4000;
    const id = window.setInterval(fetchDownloads, intervalMs);
    return () => window.clearInterval(id);
  }, [open, activeCount, fetchDownloads]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  async function handleClearHistory() {
    try {
      await fetch('/api/downloads/clear', { method: 'POST' });
      fetchDownloads();
    } catch {
      // ignore
    }
  }

  async function handleRemoveOne(id: string) {
    try {
      await fetch(`/api/downloads/${encodeURIComponent(id)}`, { method: 'DELETE' });
      fetchDownloads();
    } catch {
      // ignore
    }
  }

  async function handleClickItem(item: DownloadItem) {
    const folder = item.folderPath || '';
    if (!folder) return;
    setOpen(false);
    try {
      await fetch('/api/downloads/open-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderPath: folder,
          filePath: item.savedPath || undefined,
        }),
      });
    } catch {
      // still navigate inside Arquivos do PC even if OS reveal isn't available
    }
    onOpenFolder(folder, item.savedPath || undefined);
  }

  const hasHistory = items.some((i) => i.status !== 'downloading');

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          fetchDownloads();
        }}
        title={
          activeCount > 0
            ? `${activeCount} download(s) em andamento`
            : 'Downloads feitos pela soph_I.A'
        }
        aria-label="Abrir pasta de downloads da IA"
        className={`relative inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
          open
            ? 'border-blue-500/50 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
            : activeCount > 0
              ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 hover:bg-blue-500/15 dark:text-blue-300'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-800'
        }`}
      >
        <FolderDown className="h-3.5 w-3.5" />
        {activeCount > 0 && (
          <span className="tabular-nums text-[11px] font-semibold">{activeCount}</span>
        )}
        {activeCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-blue-500 animate-pulse" />
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-10 z-50 w-96 max-w-[90vw] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#0F1520]">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <FolderDown className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Downloads da soph_I.A
              </span>
              {activeCount > 0 && (
                <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400 tabular-nums">
                  {activeCount} ativo{activeCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {hasHistory && (
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar downloads"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <FolderOpen className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-700" />
                <p className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  Nenhum download ainda
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Quando a soph_I.A baixar arquivos da web, o progresso e o atalho da pasta aparecerão aqui.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {items.map((item) => {
                  const isDownloading = item.status === 'downloading';
                  const isError = item.status === 'error';
                  const hasTotal = typeof item.totalBytes === 'number' && item.totalBytes > 0;
                  const pct =
                    isDownloading && hasTotal
                      ? Math.min(100, Math.round((item.bytesDownloaded / item.totalBytes!) * 100))
                      : null;

                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (item.folderPath) {
                          handleClickItem(item);
                        }
                      }}
                      title={
                        item.folderPath
                          ? `Clique para abrir a pasta: ${item.folderPath}`
                          : item.url
                      }
                      className={`group px-4 py-3 transition-colors ${
                        item.folderPath
                          ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-start gap-2">
                          {isDownloading ? (
                            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-blue-500" />
                          ) : isError ? (
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                          ) : (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {item.fileName}
                            </div>
                            {item.folderPath && (
                              <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {item.folderPath}
                              </div>
                            )}
                            {isError && item.error && (
                              <div className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                {item.error}
                              </div>
                            )}
                          </div>
                        </div>

                        {!isDownloading && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveOne(item.id);
                            }}
                            title="Remover do histórico"
                            aria-label="Remover do histórico"
                            className="shrink-0 rounded p-1 text-slate-400 opacity-70 hover:bg-red-50 hover:text-red-600 hover:opacity-100 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      {isDownloading && (
                        <div className="mt-2 space-y-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                            {pct !== null ? (
                              <div
                                className="h-full rounded-full bg-blue-500 transition-all duration-300"
                                style={{ width: `${pct}%` }}
                              />
                            ) : (
                              <div className="h-full w-1/3 rounded-full bg-blue-500 animate-pulse" />
                            )}
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                            <span>
                              {formatBytes(item.bytesDownloaded)}
                              {hasTotal ? ` / ${formatBytes(item.totalBytes!)}` : ''}
                            </span>
                            <span>{pct !== null ? `${pct}%` : 'baixando...'}</span>
                          </div>
                        </div>
                      )}

                      {!isDownloading && !isError && (
                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
                          <span>
                            {formatBytes(item.bytesDownloaded)} ·{' '}
                            {new Date(item.completedAt || item.startedAt).toLocaleString('pt-BR')}
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-blue-600 group-hover:underline dark:text-blue-400">
                            <FolderOpen className="h-2.5 w-2.5" />
                            Abrir pasta
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
