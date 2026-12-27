import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Key,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Lock,
  ShieldCheck,
  Cpu,
  Star,
  Pencil,
  Play,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Globe,
} from 'lucide-react';
import {
  VAULT_PROVIDER_PRESETS,
  type ApiFormat,
  type ApiKeyEntry,
  type VaultProviderId,
} from '../types';
import { LocalModelCard } from './LocalModelCard';

interface ApiKeysViewProps {
  onWorkspaceMutated: () => void;
  onLocalActivated?: () => void;
}

interface FormState {
  id: string | null;
  provider: VaultProviderId;
  providerLabel: string;
  apiFormat: ApiFormat;
  keyName: string;
  endpointUrl: string;
  modelName: string;
  apiKey: string;
  maxOutputChars: number;
  maxContextMessages: number;
  extraHeaders: string;
  isPrimary: boolean;
}

function getPreset(provider: VaultProviderId) {
  return (
    VAULT_PROVIDER_PRESETS.find((p) => p.id === provider) ||
    VAULT_PROVIDER_PRESETS[VAULT_PROVIDER_PRESETS.length - 1]
  );
}

function createEmptyForm(provider: VaultProviderId = 'groq'): FormState {
  const preset = getPreset(provider);
  return {
    id: null,
    provider: preset.id,
    providerLabel: preset.name,
    apiFormat: preset.apiFormat,
    keyName: '',
    endpointUrl: preset.defaultEndpoint,
    modelName: preset.defaultModel,
    apiKey: '',
    maxOutputChars: 3500,
    maxContextMessages: 14,
    extraHeaders: '',
    isPrimary: false,
  };
}

function getFormatBadgeLabel(apiFormat: ApiFormat): string {
  if (apiFormat === 'gemini') return 'Google Gemini';
  if (apiFormat === 'anthropic') return 'Anthropic Claude';
  return 'OpenAI Compatível';
}

export function ApiKeysView({ onWorkspaceMutated, onLocalActivated }: ApiKeysViewProps) {
  const [entries, setEntries] = useState<ApiKeyEntry[]>([]);
  const [masterPasscode, setMasterPasscode] = useState('');
  const [showRowValues, setShowRowValues] = useState<Record<string, boolean>>({});

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => createEmptyForm('groq'));
  const [showFormKey, setShowFormKey] = useState(false);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const fetchVault = useCallback(
    async (passcode?: string) => {
      try {
        const res = await fetch('/api/vault', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPasscode: passcode ?? masterPasscode }),
        });
        const data = await res.json();
        if (res.ok) {
          setEntries(data.entries || []);
        }
      } catch {
        // ignore
      }
    },
    [masterPasscode]
  );

  useEffect(() => {
    fetchVault();
  }, [fetchVault]);

  function openNewForm() {
    setForm(createEmptyForm('groq'));
    setShowFormKey(false);
    setTestResult(null);
    setMessage(null);
    setIsFormOpen(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  function openEditForm(entry: ApiKeyEntry) {
    const preset = getPreset(entry.provider);
    setForm({
      id: entry.id,
      provider: entry.provider,
      providerLabel: entry.providerLabel || preset.name,
      apiFormat: entry.apiFormat || preset.apiFormat,
      keyName: entry.keyName || '',
      endpointUrl: entry.endpointUrl || preset.defaultEndpoint,
      modelName: entry.modelName || preset.defaultModel,
      apiKey: entry.encryptedKey || '',
      maxOutputChars: entry.maxOutputChars || 3500,
      maxContextMessages: entry.maxContextMessages || 14,
      extraHeaders: entry.extraHeaders || '',
      isPrimary: Boolean(entry.isPrimary),
    });
    setShowFormKey(false);
    setTestResult(null);
    setMessage(null);
    setIsFormOpen(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  function handleSelectProvider(providerId: VaultProviderId) {
    const preset = getPreset(providerId);
    setForm((prev) => ({
      ...prev,
      provider: preset.id,
      providerLabel: preset.id === 'custom' ? prev.providerLabel || preset.name : preset.name,
      apiFormat: preset.apiFormat,
      endpointUrl: preset.defaultEndpoint,
      modelName: preset.defaultModel,
    }));
    setTestResult(null);
  }

  function handleClearForm() {
    const preset = getPreset(form.provider);
    setForm((prev) => ({
      ...prev,
      keyName: '',
      endpointUrl: preset.defaultEndpoint,
      modelName: preset.defaultModel,
      apiKey: '',
      maxOutputChars: 3500,
      maxContextMessages: 14,
      extraHeaders: '',
      isPrimary: false,
    }));
    setTestResult(null);
  }

  async function handleSaveEntry(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    try {
      const preset = getPreset(form.provider);
      const entryId = form.id || crypto.randomUUID();
      const normalizedItem: ApiKeyEntry = {
        id: entryId,
        keyName: form.keyName.trim() || preset.name,
        provider: form.provider,
        providerLabel:
          form.provider === 'custom'
            ? form.providerLabel.trim() || 'Custom / Ollama / Local'
            : preset.name,
        apiFormat: form.apiFormat,
        endpointUrl: form.endpointUrl.trim() || preset.defaultEndpoint,
        modelName: form.modelName.trim() || preset.defaultModel,
        encryptedKey: form.apiKey.trim(),
        maxOutputChars: Math.max(100, Number(form.maxOutputChars) || 3500),
        maxContextMessages: Math.max(1, Number(form.maxContextMessages) || 14),
        extraHeaders: form.extraHeaders,
        isPrimary: form.isPrimary,
        updatedAt: new Date().toISOString(),
      };

      const exists = entries.some((item) => item.id === entryId);
      let updated = exists
        ? entries.map((item) => (item.id === entryId ? normalizedItem : item))
        : [...entries, normalizedItem];

      if (form.isPrimary) {
        updated = updated.map((item) => ({
          ...item,
          isPrimary: item.id === entryId,
        }));
      }

      const res = await fetch('/api/vault/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: updated, masterPasscode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar configuração no cofre.');

      setEntries(data.entries || updated);
      setIsFormOpen(false);
      setMessage({
        type: 'ok',
        text: exists
          ? `Configuração "${normalizedItem.keyName}" atualizada com sucesso!`
          : `API "${normalizedItem.keyName}" cadastrada com sucesso no cofre!`,
      });
      onWorkspaceMutated();
    } catch (err: unknown) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar chave.',
      });
    }
  }

  async function handleTestConnection(payload: {
    idKey: string;
    provider: VaultProviderId;
    providerLabel: string;
    apiFormat: ApiFormat;
    endpointUrl: string;
    modelName: string;
    apiKey: string;
    extraHeaders: string;
  }) {
    setTestingId(payload.idKey);
    setTestResult(null);
    try {
      const res = await fetch('/api/vault/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Falha no teste de conexão.');
      }
      setTestResult({
        ok: true,
        text: `Conexão aprovada (${data.latencyMs}ms) · Modelo ${data.modelName} respondeu: "${data.reply}"`,
      });
    } catch (err: unknown) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao testar API.',
      });
    } finally {
      setTestingId(null);
    }
  }

  async function handleSetPrimary(id: string) {
    setMessage(null);
    try {
      const res = await fetch('/api/vault/set-primary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, masterPasscode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao definir API ativa.');
      setEntries(data.entries || []);
      const target = data.entries?.find((e: ApiKeyEntry) => e.id === id);
      setMessage({
        type: 'ok',
        text: `API ativa alterada para "${target?.keyName || ''}" (${target?.modelName || ''}).`,
      });
      onWorkspaceMutated();
    } catch (err: unknown) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao definir API ativa.',
      });
    }
  }

  async function handleDelete(id: string) {
    const updated = entries.filter((item) => item.id !== id);
    try {
      const res = await fetch('/api/vault/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: updated, masterPasscode }),
      });
      if (res.ok) {
        setEntries(updated);
        if (form.id === id) setIsFormOpen(false);
        setMessage({ type: 'ok', text: 'Chave removida do cofre com sucesso.' });
        onWorkspaceMutated();
      }
    } catch {
      // ignore
    }
  }

  const activePreset = getPreset(form.provider);

  // Group entries by provider name
  const grouped: Record<string, ApiKeyEntry[]> = {};
  for (const item of entries) {
    const preset = getPreset(item.provider);
    const groupTitle =
      item.provider === 'custom' && item.providerLabel?.trim()
        ? item.providerLabel.trim()
        : preset.name;
    if (!grouped[groupTitle]) grouped[groupTitle] = [];
    grouped[groupTitle].push(item);
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Cofre de Chaves API & Modelos de IA
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Cadastre, teste e edite chaves, endpoints, modelos e limites de qualquer provedor com criptografia AES-256-GCM.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-[#111723]">
              <Lock className="h-3.5 w-3.5 text-blue-500" />
              <input
                type="password"
                value={masterPasscode}
                onChange={(e) => {
                  setMasterPasscode(e.target.value);
                  fetchVault(e.target.value);
                }}
                placeholder="Senha mestra do cofre"
                className="w-36 bg-transparent text-xs text-slate-900 focus:outline-none dark:text-slate-100"
              />
            </div>

            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Cadastrar API da IA
            </button>
          </div>
        </div>

        {/* Info banner */}
        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
          <Star className="mt-0.5 h-4 w-4 shrink-0 fill-amber-500 text-amber-500" />
          <div className="text-xs leading-relaxed text-blue-950 dark:text-blue-200">
            <span className="font-semibold text-blue-900 dark:text-blue-100">
              Totalmente editável e integrado:
            </span>{' '}
            Clique em <strong>Editar</strong> em qualquer chave salva para alterar o Token, Modelo, Endpoint URL, limites de contexto/saída ou cabeçalhos extras a qualquer momento. A chave marcada como{' '}
            <strong className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
              API Ativa
            </strong>{' '}
            é usada imediatamente pela soph_I.A.
          </div>
        </div>

        {/* Embedded Local LLM Panel (Nemotron / llama-server) */}
        <LocalModelCard
          onActivated={async () => {
            await fetchVault(masterPasscode);
            onWorkspaceMutated();
            onLocalActivated?.();
          }}
        />

        {message && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs ${
              message.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
            }`}
          >
            {message.text}
          </div>
        )}

        {/* Register / Edit Form */}
        {isFormOpen && (
          <form
            ref={formRef}
            onSubmit={handleSaveEntry}
            className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111723] space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {form.id ? `Editar API: ${form.keyName || activePreset.name}` : 'Cadastrar API da IA'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Fechar
              </button>
            </div>

            {/* Provedor / Formato de API */}
            <div>
              <label className="mb-2.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Provedor / Formato de API:
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {VAULT_PROVIDER_PRESETS.map((preset) => {
                  const selected = form.provider === preset.id;
                  return (
                    <label
                      key={preset.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                        selected
                          ? 'border-blue-500 bg-blue-50/70 dark:border-blue-500/80 dark:bg-blue-950/25'
                          : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0B0F17] dark:hover:border-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="vault-provider"
                        value={preset.id}
                        checked={selected}
                        onChange={() => handleSelectProvider(preset.id)}
                        className="mt-1 h-4 w-4 accent-blue-600"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {preset.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {preset.formatLabel} · {preset.defaultModel}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Custom provider extra options when Custom / Ollama / Local selected */}
            {form.provider === 'custom' && (
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#0B0F17] md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nome do Provedor (opcional)
                  </label>
                  <input
                    type="text"
                    value={form.providerLabel}
                    onChange={(e) => setForm({ ...form, providerLabel: e.target.value })}
                    placeholder="Ex: Ollama Local, LM Studio, Together AI"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Protocolo / Formato da API
                  </label>
                  <select
                    value={form.apiFormat}
                    onChange={(e) =>
                      setForm({ ...form, apiFormat: e.target.value as ApiFormat })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111723] dark:text-slate-100"
                  >
                    <option value="openai_compatible">OpenAI Compatível</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="anthropic">Anthropic Claude</option>
                  </select>
                </div>
              </div>
            )}

            {/* Main fields */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome / Rótulo
                </label>
                <input
                  type="text"
                  required
                  value={form.keyName}
                  onChange={(e) => setForm({ ...form, keyName: e.target.value })}
                  placeholder={`Ex: ${activePreset.name} Principal`}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Endpoint URL
                </label>
                <input
                  type="url"
                  required
                  value={form.endpointUrl}
                  onChange={(e) => setForm({ ...form, endpointUrl: e.target.value })}
                  placeholder={activePreset.defaultEndpoint}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Modelo ({activePreset.modelPlaceholder})
                </label>
                <input
                  type="text"
                  required
                  value={form.modelName}
                  onChange={(e) => setForm({ ...form, modelName: e.target.value })}
                  placeholder={activePreset.modelPlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {activePreset.suggestedModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setForm({ ...form, modelName: m })}
                      className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors ${
                        form.modelName === m
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  API Key / Token{' '}
                  {(form.provider === 'custom' ||
                    /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(
                      form.endpointUrl.trim()
                    )) &&
                    '(opcional para servidor local)'}
                </label>
                <div className="relative flex items-center">
                  <input
                    type={showFormKey ? 'text' : 'password'}
                    required={
                      form.provider !== 'custom' &&
                      !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(
                        form.endpointUrl.trim()
                      )
                    }
                    value={form.apiKey}
                    onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                    placeholder="Cole a API Key / Token aqui"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowFormKey((v) => !v)}
                    aria-label={showFormKey ? 'Ocultar token' : 'Mostrar token'}
                    className="absolute right-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showFormKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Máx chars saída
                </label>
                <input
                  type="number"
                  min={100}
                  max={50000}
                  value={form.maxOutputChars}
                  onChange={(e) =>
                    setForm({ ...form, maxOutputChars: Number(e.target.value) || 3500 })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Máx msgs contexto
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.maxContextMessages}
                  onChange={(e) =>
                    setForm({ ...form, maxContextMessages: Number(e.target.value) || 14 })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Cabeçalhos extras (Header: Valor)
                </label>
                <textarea
                  rows={3}
                  value={form.extraHeaders}
                  onChange={(e) => setForm({ ...form, extraHeaders: e.target.value })}
                  placeholder={'Ex:\nHTTP-Referer: https://meuapp.local\nX-Title: soph_I.A'}
                  className="w-full resize-y rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>
            </div>

            {/* Toggle: Definir como API ativa */}
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-slate-800 dark:bg-[#0B0F17]">
              <div className="flex items-center gap-2.5">
                <Star className="h-4 w-4 text-amber-500" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Definir como API ativa
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Usar esta configuração imediatamente como o motor principal da soph_I.A.
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.isPrimary}
                onClick={() => setForm({ ...form, isPrimary: !form.isPrimary })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  form.isPrimary ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    form.isPrimary ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Live test result */}
            {testResult && (
              <div
                className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
                  testResult.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{testResult.text}</span>
              </div>
            )}

            {/* Action buttons: Testar, Limpar, Cancelar, Salvar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testingId === 'form-test'}
                  onClick={() =>
                    handleTestConnection({
                      idKey: 'form-test',
                      provider: form.provider,
                      providerLabel: form.providerLabel,
                      apiFormat: form.apiFormat,
                      endpointUrl: form.endpointUrl,
                      modelName: form.modelName,
                      apiKey: form.apiKey,
                      extraHeaders: form.extraHeaders,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {testingId === 'form-test' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-blue-500" />
                  )}
                  Testar
                </button>

                <button
                  type="button"
                  onClick={handleClearForm}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Limpar
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Salvar
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Saved keys grouped by Provider */}
        {Object.keys(grouped).length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-[#111723]">
            <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-blue-500" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhuma chave cadastrada no cofre.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {Object.entries(grouped).map(([providerGroup, items]) => (
              <div
                key={providerGroup}
                className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <Key className="h-4 w-4 text-blue-500" />
                    {providerGroup}
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {items.length} chave(s)
                  </span>
                </div>

                <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                  {items.map((item) => {
                    const isVisible = showRowValues[item.id] ?? false;
                    return (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-4 py-3.5"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                            <span>{item.keyName}</span>
                            <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 font-mono text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                              <Cpu className="h-3 w-3" />
                              {item.modelName}
                            </span>
                            <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              {getFormatBadgeLabel(item.apiFormat)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1 font-mono truncate max-w-xs">
                              <Globe className="h-3 w-3 shrink-0" />
                              {item.endpointUrl}
                            </span>
                            <span>· Máx {item.maxOutputChars} chars</span>
                            <span>· {item.maxContextMessages} msgs</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {item.isPrimary ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                              <Star className="h-3.5 w-3.5 fill-emerald-500 text-emerald-500" />
                              API Ativa
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetPrimary(item.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-amber-400 hover:bg-amber-50/70 hover:text-amber-800 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-300 dark:hover:border-amber-500/50 dark:hover:bg-amber-950/20 dark:hover:text-amber-300 transition-colors"
                            >
                              <Star className="h-3.5 w-3.5 text-amber-500" />
                              Ativar
                            </button>
                          )}

                          <div className="w-40 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 truncate">
                            {item.encryptedKey
                              ? isVisible
                                ? item.encryptedKey
                                : '••••••••••••••••'
                              : '(sem token)'}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setShowRowValues((prev) => ({
                                ...prev,
                                [item.id]: !isVisible,
                              }))
                            }
                            aria-label={isVisible ? 'Ocultar chave' : 'Mostrar chave'}
                            title={isVisible ? 'Ocultar chave' : 'Mostrar chave'}
                            className="rounded p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditForm(item)}
                            aria-label={`Editar ${item.keyName}`}
                            title="Editar chave, modelo, endpoint e limites"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            aria-label={`Remover chave ${item.keyName}`}
                            title="Remover chave"
                            className="rounded p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
