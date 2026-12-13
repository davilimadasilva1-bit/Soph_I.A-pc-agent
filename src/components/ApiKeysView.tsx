import { useState, useEffect, useCallback } from 'react';
import { Key, Eye, EyeOff, Plus, Trash2, Lock, ShieldCheck, Cpu } from 'lucide-react';
import type { ApiKeyEntry } from '../../server/vaultStorage';

interface ApiKeysViewProps {
  onWorkspaceMutated: () => void;
}

const MODEL_OPTIONS_MAP: Record<string, string[]> = {
  gemini: ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.5-flash-lite', 'gemini-4-carbon'],
  openai: ['gpt-4o', 'gpt-4.5-preview', 'gpt-4-turbo', 'gpt-3.5-turbo'],
  anthropic: ['claude-3-5-sonnet', 'claude-3-opus', 'claude-3-haiku'],
  ollama: ['llama3:latest', 'mistral:latest', 'codellama:latest', 'phi3:latest'],
  custom: ['custom-model-v1'],
};

export function ApiKeysView({ onWorkspaceMutated }: ApiKeysViewProps) {
  const [entries, setEntries] = useState<ApiKeyEntry[]>([]);
  const [masterPasscode, setMasterPasscode] = useState('');
  const [showValues, setShowValues] = useState<Record<string, boolean>>({});

  const [showAddModal, setShowAddModal] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [newProvider, setNewProvider] = useState<'gemini' | 'openai' | 'anthropic' | 'ollama' | 'custom'>('gemini');
  const [newModelName, setNewModelName] = useState('gemini-4-hydrogen');
  const [newKeyValue, setNewKeyValue] = useState('');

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

  async function handleAddEntry(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      const updated = [
        ...entries,
        {
          id: crypto.randomUUID(),
          companyOrTeam: newCompanyName.trim() || 'Empresa Principal',
          keyName: newKeyName.trim() || 'Chave Principal',
          provider: newProvider,
          modelName: newModelName,
          encryptedKey: newKeyValue.trim(),
          updatedAt: new Date().toISOString(),
        },
      ];

      const res = await fetch('/api/vault/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: updated, masterPasscode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar chave no cofre.');

      setEntries(updated);
      setNewCompanyName('');
      setNewKeyName('');
      setNewKeyValue('');
      setShowAddModal(false);
      setMessage({ type: 'ok', text: 'Nova chave e modelo adicionados com sucesso ao cofre.' });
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

  // Group entries by company
  const grouped: Record<string, ApiKeyEntry[]> = {};
  for (const item of entries) {
    const comp = item.companyOrTeam || 'Geral';
    if (!grouped[comp]) grouped[comp] = [];
    grouped[comp].push(item);
  }

  const currentModelList = MODEL_OPTIONS_MAP[newProvider] || ['default'];

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Cofre Criptografado de Chaves & Modelos por Empresa
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Gerencie múltiplas chaves e selecione o modelo de IA correspondente por empresa. Protegidas com AES-256-GCM.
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
              Adicionar chave / empresa
            </button>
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
                  Empresa / Cliente
                </label>
                <input
                  type="text"
                  required
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  placeholder="Ex: Empresa A, Startup XPTO"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome da Chave / Identificador
                </label>
                <input
                  type="text"
                  required
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Ex: Produção Gemini, Testes GPT-4o"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
              </div>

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

              <div className="md:col-span-2">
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
            {Object.entries(grouped).map(([company, items]) => (
              <div
                key={company}
                className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Key className="h-4 w-4 text-blue-500" />
                    {company}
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
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 uppercase">
                            Provedor: {item.provider}
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="w-56 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 truncate">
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
