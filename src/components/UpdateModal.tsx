import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Settings2,
  X,
  AlertCircle,
  ArrowUpCircle,
} from 'lucide-react';
import type { UpdateStatus } from '../types';

interface UpdateModalProps {
  open: boolean;
  onClose: () => void;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function UpdateModal({ open, onClose }: UpdateModalProps) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [repoInput, setRepoInput] = useState('');
  const [editingRepo, setEditingRepo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const autoInstallTriggeredRef = useRef(false);
  const didInitialCheckRef = useRef(false);

  const fetchStatus = useCallback(async (): Promise<UpdateStatus | null> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch('/api/updates/status', { signal: controller.signal });
      if (!res.ok) return null;
      const data = (await res.json()) as UpdateStatus;
      setStatus(data);
      return data;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  }, []);

  const handleInstall = useCallback(async () => {
    setBusy(true);
    setLocalError(null);
    setLocalNotice(null);
    try {
      const res = await fetch('/api/updates/install', { method: 'POST' });
      const data = (await res.json()) as {
        ok?: boolean;
        launched?: boolean;
        shouldQuit?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setLocalError(data.error || 'Falha ao iniciar o instalador.');
        return;
      }
      setLocalNotice(data.message || 'Atualização iniciada.');
      if (data.shouldQuit) {
        const desktop = window.sophiaDesktop || window.kernoDesktop;
        if (desktop?.quitForUpdate) {
          await desktop.quitForUpdate();
        }
      }
    } catch {
      setLocalError('Erro de conexão ao tentar instalar a atualização.');
    } finally {
      setBusy(false);
    }
  }, []);

  const handleCheck = useCallback(async (customRepo?: string) => {
    setBusy(true);
    setLocalError(null);
    setLocalNotice(null);
    autoInstallTriggeredRef.current = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch('/api/updates/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(customRepo ? { repo: customRepo } : {}),
        signal: controller.signal,
      });
      const data = (await res.json()) as UpdateStatus & { error?: string };
      if (!res.ok) {
        setLocalError(data.error || 'Não foi possível verificar atualizações.');
        return;
      }
      setStatus(data);
      if (data.repo) {
        setRepoInput(data.repo);
      }
      setEditingRepo(data.phase === 'unconfigured');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setLocalError(
          'A consulta ao GitHub demorou demais. Verifique sua internet ou se esta versão do .exe está desatualizada.'
        );
      } else {
        setLocalError('Erro de rede ao consultar o GitHub.');
      }
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  }, []);

  const handleDownloadAndUpdate = useCallback(async () => {
    setBusy(true);
    setLocalError(null);
    setLocalNotice(null);
    autoInstallTriggeredRef.current = false;
    try {
      const res = await fetch('/api/updates/download', { method: 'POST' });
      const data = (await res.json()) as UpdateStatus & { error?: string };
      if (!res.ok) {
        setLocalError(data.error || 'Falha ao iniciar o download da atualização.');
        return;
      }
      setStatus(data);
    } catch {
      setLocalError('Erro de rede ao iniciar o download.');
    } finally {
      setBusy(false);
    }
  }, []);

  // Open lifecycle: fetch current status and auto-check if configured
  useEffect(() => {
    if (!open) {
      didInitialCheckRef.current = false;
      return;
    }
    if (didInitialCheckRef.current) return;
    didInitialCheckRef.current = true;
    setLocalError(null);
    setLocalNotice(null);

    void (async () => {
      const current = await fetchStatus();
      if (!current) return;
      setRepoInput(current.repo || '');
      if (!current.repo) {
        setEditingRepo(true);
        return;
      }
      if (current.phase === 'downloading' || current.phase === 'ready' || current.phase === 'installing') {
        setEditingRepo(false);
        return;
      }
      setEditingRepo(false);
      await handleCheck();
    })();
  }, [open, fetchStatus, handleCheck]);

  // Poll live download progress
  useEffect(() => {
    if (!open || status?.phase !== 'downloading') return;
    const timer = window.setInterval(() => {
      void (async () => {
        const next = await fetchStatus();
        if (next && next.phase === 'ready' && !autoInstallTriggeredRef.current) {
          autoInstallTriggeredRef.current = true;
          if (next.platform === 'win32') {
            await handleInstall();
          }
        }
      })();
    }, 600);
    return () => window.clearInterval(timer);
  }, [open, status?.phase, fetchStatus, handleInstall]);

  // Allow closing with Escape (unless actively installing)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isChecking = status?.phase === 'checking' || (busy && !status);
  const isDownloading = status?.phase === 'downloading';
  const showRepoForm = editingRepo || status?.phase === 'unconfigured' || !status?.repo;
  const safeExternalUrl =
    status?.releaseUrl && /^https:\/\/github\.com\//i.test(status.releaseUrl)
      ? status.releaseUrl
      : status?.repoUrl && /^https:\/\/github\.com\//i.test(status.repoUrl)
        ? status.repoUrl
        : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sophia-update-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-[#111723]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ArrowUpCircle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2
              id="sophia-update-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Atualizações da soph_I.A
            </h2>
          </div>
          <div className="flex items-center gap-1">
            {status?.repo && (
              <button
                type="button"
                onClick={() => {
                  setRepoInput(status.repo);
                  setEditingRepo((v) => !v);
                }}
                title="Alterar repositório do GitHub"
                className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela de atualizações"
              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4 text-xs">
          {/* Version Row */}
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-900/70">
            <span className="text-slate-500 dark:text-slate-400">Versão instalada</span>
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              v{status?.currentVersion || '1.0.0'}
            </span>
          </div>

          {/* GitHub Repository Form */}
          {showRepoForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCheck(repoInput.trim());
              }}
              className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#0B0F17]"
            >
              <label
                htmlFor="sophia-github-repo-input"
                className="block font-medium text-slate-700 dark:text-slate-300"
              >
                Link do repositório no GitHub
              </label>
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Informe o endereço das releases da soph_I.A para baixar e instalar sempre a última versão do executável (.exe).
              </p>
              <input
                id="sophia-github-repo-input"
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="https://github.com/davilimadasilva1-bit/Soph_I.A-pc-agent"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
                autoFocus
              />
              <div className="flex items-center justify-end gap-2">
                {status?.repo && (
                  <button
                    type="button"
                    onClick={() => setEditingRepo(false)}
                    className="rounded-lg px-2.5 py-1.5 font-medium text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || !repoInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Salvar e verificar</span>
                </button>
              </div>
            </form>
          )}

          {/* Checking State */}
          {isChecking && !showRepoForm && (
            <div className="flex items-center gap-2.5 rounded-lg border border-slate-200/80 px-3 py-3 text-slate-600 dark:border-slate-800 dark:text-slate-300">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600 dark:text-blue-400" />
              <span>Procurando a última versão no GitHub...</span>
            </div>
          )}

          {/* Up to Date */}
          {!isChecking && status?.phase === 'up_to_date' && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-3 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">Tudo atualizado!</div>
                <div className="mt-0.5 text-[11px] opacity-90">
                  {status.message || `Você já está na versão mais recente (v${status.currentVersion}).`}
                </div>
              </div>
            </div>
          )}

          {/* Update Available */}
          {status?.phase === 'update_available' && (
            <div className="space-y-3 rounded-lg border border-blue-500/30 bg-blue-500/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-blue-700 dark:text-blue-300">
                  Nova versão disponível
                </span>
                <span className="rounded bg-blue-600 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                  v{status.latestVersion}
                </span>
              </div>
              {status.assetName && (
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  Arquivo: <span className="font-mono">{status.assetName}</span>
                  {status.assetSize ? ` (${formatBytes(status.assetSize)})` : ''}
                </div>
              )}
              {status.releaseNotes && (
                <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-200/80 bg-white/80 p-2 font-sans text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300">
                  {status.releaseNotes}
                </pre>
              )}
              {!status.downloadUrl && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                  Esta release não possui um arquivo <span className="font-mono">.exe</span> anexado. Abra no GitHub para baixar manualmente.
                </div>
              )}
            </div>
          )}

          {/* Downloading Progress */}
          {isDownloading && (
            <div className="space-y-2 rounded-lg border border-blue-500/30 bg-blue-500/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium text-blue-700 dark:text-blue-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="truncate">Baixando {status?.assetName || 'atualização'}...</span>
                </span>
                <span className="tabular-nums font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                  {status?.percent !== null && status?.percent !== undefined
                    ? `${status.percent}%`
                    : formatBytes(status?.bytesDownloaded)}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                {status?.percent !== null && status?.percent !== undefined ? (
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-300 dark:bg-blue-500"
                    style={{ width: `${Math.max(4, status.percent)}%` }}
                  />
                ) : (
                  <div className="h-full w-2/3 animate-pulse rounded-full bg-blue-500" />
                )}
              </div>
              <div className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {formatBytes(status?.bytesDownloaded)}
                {status?.totalBytes ? ` de ${formatBytes(status.totalBytes)}` : ''}
              </div>
            </div>
          )}

          {/* Ready / Installing */}
          {(status?.phase === 'ready' || status?.phase === 'installing') && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-3 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {status.phase === 'installing'
                    ? 'Instalador iniciado!'
                    : 'Atualização pronta para instalar'}
                </div>
                <div className="text-[11px] opacity-90">
                  {localNotice || status.message}
                </div>
              </div>
            </div>
          )}

          {/* Error Notice */}
          {(localError || status?.error) && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-red-700 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{localError || status?.error}</span>
            </div>
          )}

          {/* Non-error informational notice */}
          {localNotice && status?.phase !== 'ready' && status?.phase !== 'installing' && (
            <div className="rounded-lg bg-slate-100 px-3 py-2 text-[11px] text-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
              {localNotice}
            </div>
          )}

          {/* Repo link footnote */}
          {status?.repo && !showRepoForm && (
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span className="truncate font-mono">{status.repo}</span>
              {safeExternalUrl && (
                <a
                  href={safeExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    const desktop = window.sophiaDesktop || window.kernoDesktop;
                    if (desktop?.openExternal) {
                      e.preventDefault();
                      void desktop.openExternal(safeExternalUrl);
                    }
                  }}
                  className="inline-flex shrink-0 items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                >
                  <span>GitHub</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          {status?.phase === 'update_available' && status.downloadUrl && (
            <button
              type="button"
              onClick={() => void handleDownloadAndUpdate()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Baixar e atualizar</span>
            </button>
          )}

          {status?.phase === 'ready' && (
            <>
              {status.platform !== 'win32' && (
                <a
                  href="/api/updates/download-file"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Salvar instalador</span>
                </a>
              )}
              {status.platform === 'win32' && (
                <button
                  type="button"
                  onClick={() => void handleInstall()}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                >
                  <ArrowUpCircle className="h-3.5 w-3.5" />
                  <span>Instalar agora</span>
                </button>
              )}
            </>
          )}

          {status?.repo && !isDownloading && (
            <button
              type="button"
              onClick={() => void handleCheck()}
              disabled={busy || isChecking}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span>Verificar novamente</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-2 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
