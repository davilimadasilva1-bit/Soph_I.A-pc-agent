import { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  Download,
  FolderOpen,
  Play,
  Square,
  Search,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type {
  LocalLlmBackend,
  LocalLlmConfig,
  LocalLlmDiscoveredEngine,
  LocalLlmDiscoveredModel,
  LocalLlmStatus,
} from '../types';

interface LocalModelCardProps {
  onActivated: () => Promise<void> | void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

export function LocalModelCard({ onActivated }: LocalModelCardProps) {
  const [status, setStatus] = useState<LocalLlmStatus | null>(null);
  const [draft, setDraft] = useState<LocalLlmConfig | null>(null);
  const [discovered, setDiscovered] = useState<LocalLlmDiscoveredModel[]>([]);
  const [discoveredEngines, setDiscoveredEngines] = useState<LocalLlmDiscoveredEngine[]>([]);
  const [enginePathInput, setEnginePathInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanningEngines, setScanningEngines] = useState(false);
  const [importingEngine, setImportingEngine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const fetchStatus = useCallback(async (syncDraft = false) => {
    try {
      const res = await fetch('/api/local-llm/status');
      if (!res.ok) return;
      const data = (await res.json()) as LocalLlmStatus;
      setStatus(data);
      if (syncDraft || !draft) {
        setDraft(data.config);
      }
    } catch {
      // ignore transient polling error
    }
  }, [draft]);

  const scanModels = useCallback(async () => {
    setScanning(true);
    try {
      const res = await fetch('/api/local-llm/discover');
      if (!res.ok) return;
      const data = (await res.json()) as { models?: LocalLlmDiscoveredModel[] };
      const list = data.models || [];
      setDiscovered(list);
      // Pre-fill Nemotron automatically if field is still empty
      if (list.length > 0) {
        const preferred = list.find((m) => m.isNemotron) || list[0];
        setDraft((prev) =>
          prev && !prev.modelPath ? { ...prev, modelPath: preferred.path } : prev
        );
      }
    } catch {
      // ignore
    } finally {
      setScanning(false);
    }
  }, []);

  const scanEngines = useCallback(async () => {
    setScanningEngines(true);
    try {
      const res = await fetch('/api/local-llm/discover-engine');
      if (!res.ok) return;
      const data = (await res.json()) as { engines?: LocalLlmDiscoveredEngine[] };
      setDiscoveredEngines(data.engines || []);
    } catch {
      // ignore
    } finally {
      setScanningEngines(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus(true);
    void scanModels();
    void scanEngines();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll live status while installing engine or starting model
  useEffect(() => {
    const activePhase =
      status?.phase === 'installing_engine' || status?.phase === 'starting';
    if (!activePhase) return;
    const timer = setInterval(() => {
      void fetchStatus(false);
    }, 900);
    return () => clearInterval(timer);
  }, [status?.phase, fetchStatus]);

  async function savePatch(patch: Partial<LocalLlmConfig>) {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    try {
      const res = await fetch('/api/local-llm/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = (await res.json()) as { status: LocalLlmStatus };
        setStatus(data.status);
      }
    } catch {
      // ignore
    }
  }

  async function handlePickFile() {
    setLocalError(null);
    const picker = window.sophiaDesktop?.pickGgufFile || window.kernoDesktop?.pickGgufFile;
    if (!picker) {
      setLocalError(
        'No navegador web, cole o caminho completo do arquivo .gguf ou clique em "Procurar no PC". No aplicativo Windows (.exe), o seletor abre o Explorer.'
      );
      return;
    }
    const chosen = await picker();
    if (chosen) {
      await savePatch({ modelPath: chosen, useHfFallback: false });
    }
  }

  async function handleImportEngine(filePath: string) {
    const trimmed = filePath.trim();
    if (!trimmed) {
      setLocalError('Informe o caminho do arquivo llama-server.exe ou do pacote .zip.');
      return;
    }
    setLocalError(null);
    setImportingEngine(true);
    try {
      const res = await fetch('/api/local-llm/import-engine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: trimmed }),
      });
      const data = (await res.json()) as LocalLlmStatus;
      setStatus(data);
      if (data.config) {
        setDraft(data.config);
      }
      if (!res.ok || data.phase === 'error') {
        setLocalError(data.error || 'Não foi possível usar este arquivo de motor.');
      } else {
        setEnginePathInput('');
      }
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Erro ao importar motor local.');
    } finally {
      setImportingEngine(false);
    }
  }

  async function handlePickEngineFile() {
    setLocalError(null);
    const picker = window.sophiaDesktop?.pickEngineFile || window.kernoDesktop?.pickEngineFile;
    if (!picker) {
      setLocalError(
        'No navegador web, cole o caminho do llama-server.exe (ou .zip) no campo abaixo ou clique em "Procurar no PC". No aplicativo Windows (.exe), o seletor abre o Explorer.'
      );
      return;
    }
    const chosen = await picker();
    if (chosen) {
      await handleImportEngine(chosen);
    }
  }

  async function handleInstallEngine() {
    setLocalError(null);
    try {
      const backend: LocalLlmBackend = draft?.backend || 'vulkan';
      const res = await fetch('/api/local-llm/install-engine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backend }),
      });
      const data = (await res.json()) as LocalLlmStatus;
      setStatus(data);
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Erro ao baixar motor.');
    }
  }

  async function handleStart() {
    if (!draft) return;
    setLocalError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/local-llm/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = (await res.json()) as LocalLlmStatus;
      setStatus(data);
      if (!res.ok || data.phase === 'error') {
        setLocalError(data.error || 'Não foi possível iniciar o modelo local.');
      } else if (data.phase === 'running' && draft.activateInVault) {
        await onActivated();
      }
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Erro ao iniciar motor local.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStop() {
    setLocalError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/local-llm/stop', { method: 'POST' });
      const data = (await res.json()) as LocalLlmStatus;
      setStatus(data);
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Erro ao parar motor local.');
    } finally {
      setBusy(false);
    }
  }

  const phase = status?.phase || 'stopped';
  const isRunning = phase === 'running';
  const isBusy = busy || phase === 'starting' || phase === 'installing_engine';
  const errorText = localError || status?.error;

  const phaseLabel =
    phase === 'running'
      ? `Rodando · 127.0.0.1:${status?.runningPort || draft?.port || 39281}`
      : phase === 'starting'
        ? status?.message || 'Carregando modelo...'
        : phase === 'installing_engine'
          ? status?.message || 'Baixando motor embutido...'
          : phase === 'error'
            ? 'Erro'
            : 'Parado';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Motor Local Embutido · Nemotron 3 Nano 4B
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Roda o modelo direto dentro da soph_I.A em segundo plano — sem abrir LM Studio nem Ollama.
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`font-medium ${
                  isRunning
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : phase === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : phase === 'starting' || phase === 'installing_engine'
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {phaseLabel}
              </span>
              {status?.engineInstalled && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Motor instalado
                    {status.engineVersion ? ` (${status.engineVersion})` : ''}
                    {status.engineBackend ? ` · ${status.engineBackend}` : ''}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isRunning ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleStop}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70 whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5" />
              Parar
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusy || !status?.engineInstalled}
              onClick={handleStart}
              title={
                !status?.engineInstalled
                  ? 'Instale o motor embutido abaixo antes de iniciar'
                  : 'Iniciar modelo diretamente pela soph_I.A'
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {phase === 'starting' || busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Iniciar na soph_I.A
            </button>
          )}
        </div>
      </div>

      {/* Step 1: Embedded Engine Installer */}
      {!status?.engineInstalled && (
        <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-[#0B0F17]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                1. Motor embutido (llama-server oficial)
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Baixe automaticamente ou selecione o arquivo llama-server.exe / .zip que você já baixou no PC.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={draft?.backend || 'vulkan'}
                onChange={(e) => {
                  const b = e.target.value as LocalLlmBackend;
                  void savePatch({ backend: b, gpuLayers: b === 'cpu' ? 0 : 99 });
                }}
                disabled={phase === 'installing_engine' || importingEngine}
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-200"
              >
                <option value="vulkan">GPU (Vulkan)</option>
                <option value="cpu">CPU</option>
              </select>
              <button
                type="button"
                disabled={phase === 'installing_engine' || importingEngine || status?.supportsEngineDownload === false}
                onClick={handleInstallEngine}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap"
              >
                {phase === 'installing_engine' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Baixar motor embutido
              </button>
              <button
                type="button"
                disabled={phase === 'installing_engine' || importingEngine}
                onClick={handlePickEngineFile}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {importingEngine ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5" />
                )}
                Escolher no PC
              </button>
              <button
                type="button"
                disabled={phase === 'installing_engine' || importingEngine || scanningEngines}
                onClick={scanEngines}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {scanningEngines ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                Procurar no PC
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={enginePathInput}
              onChange={(e) => setEnginePathInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && enginePathInput.trim()) {
                  void handleImportEngine(enginePathInput);
                }
              }}
              placeholder="Ou cole o caminho: C:\...\llama-server.exe ou llama-*.zip"
              className="min-w-[220px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
            />
            <button
              type="button"
              disabled={!enginePathInput.trim() || importingEngine || phase === 'installing_engine'}
              onClick={() => handleImportEngine(enginePathInput)}
              className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Usar
            </button>
          </div>

          {discoveredEngines.length > 0 && (
            <div className="space-y-1 rounded-md border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-[#111723]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Motores encontrados no seu PC:
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto">
                {discoveredEngines.map((eng) => (
                  <button
                    key={eng.path}
                    type="button"
                    disabled={importingEngine || phase === 'installing_engine'}
                    onClick={() => handleImportEngine(eng.path)}
                    className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <span className="truncate font-mono">{eng.name}</span>
                    <span className="shrink-0 text-slate-500 dark:text-slate-400">
                      {eng.source} · {eng.kind === 'binary' ? 'executável' : 'pacote'} · {formatBytes(eng.sizeBytes)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {phase === 'installing_engine' && (
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>{status?.message || 'Baixando...'}</span>
                <span className="tabular-nums">
                  {formatBytes(status?.downloadBytes || 0)}
                  {status?.downloadTotalBytes ? ` / ${formatBytes(status.downloadTotalBytes)}` : ''}
                  {status?.downloadPercent !== null && status?.downloadPercent !== undefined
                    ? ` (${status.downloadPercent}%)`
                    : ''}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full bg-sky-500 transition-all duration-300"
                  style={{ width: `${status?.downloadPercent ?? 25}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 2: Model File Selector */}
      {draft && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Arquivo do modelo (.gguf)
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => savePatch({ useHfFallback: !draft.useHfFallback })}
                className="text-[11px] font-medium text-sky-600 hover:underline dark:text-sky-400"
              >
                {draft.useHfFallback
                  ? 'Usar arquivo .gguf já baixado'
                  : 'Baixar automático do Hugging Face'}
              </button>
            </div>
          </div>

          {draft.useHfFallback ? (
            <input
              type="text"
              value={draft.hfRepo}
              onChange={(e) => setDraft({ ...draft, hfRepo: e.target.value })}
              onBlur={() => savePatch({ hfRepo: draft.hfRepo })}
              placeholder="nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF:Q4_K_M"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={draft.modelPath}
                onChange={(e) => setDraft({ ...draft, modelPath: e.target.value })}
                onBlur={() => savePatch({ modelPath: draft.modelPath })}
                placeholder="Ex: C:\Users\...\.lmstudio\models\...\nemotron-3-nano-4b-Q4_K_M.gguf"
                className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handlePickFile}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Escolher .gguf
              </button>
              <button
                type="button"
                onClick={scanModels}
                disabled={scanning}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {scanning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                Procurar no PC
              </button>
            </div>
          )}

          {/* Auto-discovered local GGUF files (including LM Studio cache!) */}
          {!draft.useHfFallback && discovered.length > 0 && (
            <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-[#0B0F17]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Modelos .gguf encontrados no seu PC:
              </div>
              <div className="max-h-32 space-y-1 overflow-y-auto">
                {discovered.map((m) => {
                  const selected = draft.modelPath === m.path;
                  return (
                    <button
                      key={m.path}
                      type="button"
                      onClick={() => savePatch({ modelPath: m.path, useHfFallback: false })}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                        selected
                          ? 'bg-blue-600/10 text-blue-700 ring-1 ring-blue-500/40 dark:bg-blue-500/15 dark:text-blue-200'
                          : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate font-mono">{m.name}</span>
                      <span className="shrink-0 text-slate-500 dark:text-slate-400">
                        {m.source} · {formatBytes(m.sizeBytes)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Toggles */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={draft.autoStart}
                onChange={(e) => savePatch({ autoStart: e.target.checked })}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
              />
              <span>Auto-iniciar ao abrir a soph_I.A</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={draft.activateInVault}
                onChange={(e) => savePatch({ activateInVault: e.target.checked })}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
              />
              <span>Ativar automaticamente como motor principal no Chat</span>
            </label>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            >
              {showAdvanced ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              Opções avançadas
            </button>
          </div>

          {showAdvanced && (
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-4 dark:border-slate-800 dark:bg-[#0B0F17]">
              <div>
                <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  Contexto (tokens)
                </label>
                <input
                  type="number"
                  min={512}
                  max={262144}
                  step={512}
                  value={draft.ctxSize}
                  onChange={(e) =>
                    setDraft({ ...draft, ctxSize: Number(e.target.value) || 8192 })
                  }
                  onBlur={() => savePatch({ ctxSize: draft.ctxSize })}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  Camadas GPU (-ngl)
                </label>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={draft.gpuLayers}
                  onChange={(e) =>
                    setDraft({ ...draft, gpuLayers: Number(e.target.value) })
                  }
                  onBlur={() => savePatch({ gpuLayers: draft.gpuLayers })}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  Porta local
                </label>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={draft.port}
                  onChange={(e) =>
                    setDraft({ ...draft, port: Number(e.target.value) || 39281 })
                  }
                  onBlur={() => savePatch({ port: draft.port })}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  Aceleração
                </label>
                <select
                  value={draft.backend}
                  onChange={(e) =>
                    savePatch({
                      backend: e.target.value as LocalLlmBackend,
                      gpuLayers: e.target.value === 'cpu' ? 0 : 99,
                    })
                  }
                  className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
                >
                  <option value="vulkan">GPU (Vulkan)</option>
                  <option value="cpu">Somente CPU</option>
                </select>
              </div>
              {status?.engineInstalled && (
                <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 sm:col-span-4 dark:border-slate-800">
                  <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {status.engineBinaryPath}
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      disabled={phase === 'installing_engine' || importingEngine}
                      onClick={handlePickEngineFile}
                      className="text-[11px] font-medium text-slate-600 hover:underline dark:text-slate-300"
                    >
                      Trocar motor no PC
                    </button>
                    <button
                      type="button"
                      disabled={phase === 'installing_engine' || importingEngine}
                      onClick={handleInstallEngine}
                      className="text-[11px] font-medium text-sky-600 hover:underline dark:text-sky-400"
                    >
                      Reinstalar / Atualizar motor
                    </button>
                  </div>
                </div>
              )}
              {status?.logs && status.logs.length > 0 && (
                <pre className="col-span-2 max-h-28 overflow-auto rounded-md border border-slate-200 bg-slate-950 p-2 font-mono text-[10px] text-slate-300 sm:col-span-4 dark:border-slate-800">
                  {status.logs.slice(-12).join('\n')}
                </pre>
              )}
            </div>
          )}

          {/* Feedback line */}
          {errorText && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="break-words">{errorText}</span>
            </div>
          )}
          {!errorText && isRunning && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>
                Nemotron 3 Nano 4B ativo diretamente na soph_I.A. Já pode abrir o Assistente IA e conversar.
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
