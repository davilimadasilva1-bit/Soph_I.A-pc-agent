import { useState, useEffect, useCallback } from 'react';
import { Key, Eye, EyeOff, Plus, Trash2, Lock, ShieldCheck, Cpu, Star } from 'lucide-react';
import type { ApiKeyEntry } from '../../server/vaultStorage';

interface ApiKeysViewProps {
  onWorkspaceMutated: () => void;
}

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  ollama: 'Ollama Local',
  custom: 'Outro Provedor',
};

const MODEL_OPTIONS_MAP: Record<string, string[]> = {
  gemini: ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.5-flash-lite', 'gemini-4-carbon'],
  openai: ['gpt-4o', 'gpt-4.5-preview', 'gpt-4-turbo', 'gpt-3.5-turbo'],
  anthropic: ['claude-3-5-sonnet', 'claude-3-opus', 'claude-3-haiku'],
  ollama: ['llama3:latest', 'mistral:latest', 'codellama:latest', 'phi3:latest'],
  custom: ['custom-model-v1'],
};

function getProviderTitle(entry: ApiKeyEntry): string {
  if (entry.provider === 'custom' && entry.providerLabel?.trim()) {
    return entry.providerLabel.trim();
  }
  return PROVIDER_DISPLAY_NAMES[entry.provider] || entry.providerLabel || entry.provider;
}

export function ApiKeysView({ onWorkspaceMutated }: ApiKeysViewProps) {
  const [entries, setEntries] = useState<ApiKeyEntry[]>([]);
  const [masterPasscode, setMasterPasscode] = useState('');
  const [showValues, setShowValues] = useState<Record<string, boolean>>({});

  const [showAddModal, setShowAddModal] = useState(false);
  const [newProvider, setNewProvider] = useState<'gemini' | 'openai' | 'anthropic' | 'ollama' | 'custom'>('gemini');
  const [newCustomProviderName, setNewCustomProviderName] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [newModelName, setNewModelName] = useState('gemini-4-hydrogen');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [newIsPrimary, setNewIsPrimary] = useState(false);

  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const fetchVault = useCallback(async (passcode?: string) => {
    try {
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ masterPasscode: passcode || masterPasscode }),
      });
      const data = await res.json();
      if (res.ok) {
        setEntries(data.entries || []);
      }
    } catch {
      // ignore
    }
  }, [masterPasscode]);

  useEffect(() => {
    fetchVault();
  }, [fetchVault]);

  function handleProviderChange(prov: 'gemini' | 'openai' | 'anthropic' | 'ollama' | 'custom') {
    setNewProvider(prov);
    const defaults = MODEL_OPTIONS_MAP[prov] || ['default'];
    setNewModelName(defaults[0]);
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
      if (!res.ok) throw new Error(data.error || 'Erro ao definir chave principal.');
      setEntries(data.entries || []);
      const target = data.entries?.find((e: ApiKeyEntry) => e.id === id);
      const provTitle = target ? getProviderTitle(target) : '';
      setMessage({
        type: 'ok',
        text: `A chave "${target?.keyName || ''}" (${provTitle}) foi definida como a API Principal da soph_I.A!`,
      });
      onWorkspaceMutated();
    } catch (err: unknown) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao definir como principal.',
      });
    }
  }

  async function handleAddEntry(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      const newId = crypto.randomUUID();
      const resolvedLabel =
        newProvider === 'custom'
          ? newCustomProviderName.trim() || 'Provedor Personalizado'
          : PROVIDER_DISPLAY_NAMES[newProvider] || newProvider;

      let updated: ApiKeyEntry[] = [
        ...entries,
        {
          id: newId,
          keyName: newKeyName.trim() || 'Chave Principal',
          provider: newProvider,
          providerLabel: resolvedLabel,
          modelName: newModelName,
          encryptedKey: newKeyValue.trim(),
          isPrimary: newIsPrimary,
          updatedAt: new Date().toISOString(),
        },
      ];

      if (newIsPrimary) {
        updated = updated.map((item) => ({
          ...item,
          isPrimary: item.id === newId,
        }));
      }

      const res = await fetch('/api/vault/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: updated, masterPasscode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar chave no cofre.');

      setEntries(updated);
      setNewCustomProviderName('');
      setNewKeyName('');
      setNewKeyValue('');
      setNewIsPrimary(false);
      setShowAddModal(false);
      setMessage({
        type: 'ok',
        text: newIsPrimary
          ? 'Nova chave adicionada e definida como API Principal da soph_I.A com sucesso!'
          : 'Nova chave e modelo adicionados com sucesso ao cofre.',
      });
      onWorkspaceMutated();
    } catch (err: unknown) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar chave.',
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
        setMessage({ type: 'ok', text: 'Chave removida do cofre com sucesso.' });
        onWorkspaceMutated();
      }
    } catch {
      // ignore
    }
  }

  // Group entries by provider
  const grouped: Record<string, ApiKeyEntry[]> = {};
  for (const item of entries) {
    const providerGroup = getProviderTitle(item);
    if (!grouped[providerGroup]) grouped[providerGroup] = [];
    grouped[providerGroup].push(item);
  }

  const currentModelList = MODEL_OPTIONS_MAP[newProvider] || ['default'];

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Cofre Criptografado de Chaves & Modelos por Provedor
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Gerencie múltiplas chaves de API e selecione o modelo correspondente de cada provedor. Protegidas com AES-256-GCM.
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
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Adicionar chave / provedor
            </button>
          </div>
        </div>

        {/* Banner Explicativo sobre a API Principal */}
        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
          <Star className="mt-0.5 h-4 w-4 shrink-0 fill-amber-500 text-amber-500" />
          <div className="text-xs leading-relaxed text-blue-950 dark:text-blue-200">
            <span className="font-semibold text-blue-900 dark:text-blue-100">Como definir a API Principal:</span>{' '}
            Basta clicar no botão <strong className="font-semibold text-amber-600 dark:text-amber-400">"Definir como Principal"</strong> ao lado de qualquer chave. A chave com o selo verde <strong className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">API Principal</strong> é a chave ativa que a soph_I.A utilizará em todas as conversas, execuções MCP e comandos no PC.
          </div>
        </div>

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

        {showAddModal && (
          <form
            onSubmit={handleAddEntry}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Adicionar Nova Chave e Modelo de IA
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Provedor
                </label>
                <select
                  value={newProvider}
                  onChange={(e) =>
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    handleProviderChange(e.target.value as any)
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="ollama">Ollama Local</option>
                  <option value="custom">Outro Provedor</option>
                </select>
              </div>

              {newProvider === 'custom' ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nome do Provedor Personalizado
                  </label>
                  <input
                    type="text"
                    required
                    value={newCustomProviderName}
                    onChange={(e) => setNewCustomProviderName(e.target.value)}
                    placeholder="Ex: Groq, DeepSeek, Mistral AI"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Modelo de IA
                  </label>
                  <select
                    value={newModelName}
                    onChange={(e) => setNewModelName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                  >
                    {currentModelList.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome da Chave / Identificador
                </label>
                <input
                  type="text"
                  required
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Ex: Chave Principal, Testes GPT-4o"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              {newProvider === 'custom' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Modelo de IA
                  </label>
                  <input
                    type="text"
                    required
                    value={newModelName}
                    onChange={(e) => setNewModelName(e.target.value)}
                    placeholder="Ex: deepseek-coder, llama-3.3-70b"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                  />
                </div>
              )}

              <div className={newProvider === 'custom' ? 'md:col-span-2' : ''}>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Chave de API / Token
                </label>
                <input
                  type="password"
                  required
                  value={newKeyValue}
                  onChange={(e) => setNewKeyValue(e.target.value)}
                  placeholder="Cole a chave secreta aqui"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              <div className="md:col-span-2 flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="new-is-primary-cb"
                  checked={newIsPrimary}
                  onChange={(e) => setNewIsPrimary(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-700 dark:bg-[#0B0F17]"
                />
                <label
                  htmlFor="new-is-primary-cb"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer flex items-center gap-1.5"
                >
                  <Star className="h-3.5 w-3.5 text-amber-500" />
                  Definir esta chave como a API Principal da soph_I.A ao salvar
                </label>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Salvar no cofre
              </button>
            </div>
          </form>
        )}

        {Object.keys(grouped).length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-[#111723]">
            <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-blue-500" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhuma chave cadastrada no cofre.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {Object.entries(grouped).map(([providerGroup, items]) => (
              <div
                key={providerGroup}
                className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Key className="h-4 w-4 text-blue-500" />
                    {providerGroup}
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {items.length} chave(s)
                  </span>
                </div>

                <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                  {items.map((item) => {
                    const isVisible = showValues[item.id] ?? false;
                    return (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                            <span>{item.keyName}</span>
                            <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 font-mono text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                              <Cpu className="h-3 w-3" />
                              {item.modelName || 'gemini-4-hydrogen'}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Provedor: {getProviderTitle(item)}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          {item.isPrimary ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 shadow-xs">
                              <Star className="h-3.5 w-3.5 fill-emerald-500 text-emerald-500" />
                              API Principal
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetPrimary(item.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-amber-400 hover:bg-amber-50/70 hover:text-amber-800 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-300 dark:hover:border-amber-500/50 dark:hover:bg-amber-950/20 dark:hover:text-amber-300 transition-colors"
                              title="Tornar esta a chave principal ativa da soph_I.A"
                            >
                              <Star className="h-3.5 w-3.5 text-amber-500" />
                              Definir como Principal
                            </button>
                          )}

                          <div className="w-52 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 truncate">
                            {isVisible ? item.encryptedKey : '••••••••••••••••••••••••'}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setShowValues((prev) => ({
                                ...prev,
                                [item.id]: !isVisible,
                              }))
                            }
                            aria-label={isVisible ? 'Ocultar chave' : 'Mostrar chave'}
                            className="rounded p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            aria-label={`Remover chave ${item.keyName}`}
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
