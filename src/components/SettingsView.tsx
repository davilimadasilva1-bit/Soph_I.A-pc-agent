import { useState, useEffect, useCallback } from 'react';
import {
  Shield,
  FolderPlus,
  Trash2,
  Save,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import type {
  AccessScopeMode,
  AuditEntry,
  CapabilityKey,
  PermissionAction,
  PermissionPolicy,
} from '../types';

declare global {
  interface Window {
    sophiaDesktop?: {
      isElectron: boolean;
      platform: string;
      pickFolder: () => Promise<string | null>;
    };
    kernoDesktop?: {
      isElectron: boolean;
      platform: string;
      pickFolder: () => Promise<string | null>;
    };
  }
}

interface SettingsViewProps {
  onPolicyUpdated: () => void;
}

const CAPABILITY_ROWS: Array<{
  key: CapabilityKey;
  title: string;
  description: string;
}> = [
  {
    key: 'listAndFind',
    title: 'Listar e encontrar arquivos',
    description: 'Explorar diretórios, buscar por nome ou procurar texto dentro de arquivos.',
  },
  {
    key: 'readFile',
    title: 'Ler conteúdo de arquivos',
    description: 'Permitir que o agente abra e analise arquivos de texto, código e CSV.',
  },
  {
    key: 'createOrEditFile',
    title: 'Criar e editar arquivos',
    description: 'Gravar novos arquivos, substituir trechos ou restaurar itens da lixeira.',
  },
  {
    key: 'deleteFile',
    title: 'Apagar arquivos',
    description: 'Remover arquivos ou enviá-los para a lixeira recuperável.',
  },
  {
    key: 'runCli',
    title: 'Executar comandos no CLI',
    description: 'Rodar comandos do sistema dentro das pastas autorizadas.',
  },
  {
    key: 'runMcpTool',
    title: 'Executar ferramentas MCP',
    description: 'Controle global para chamadas do protocolo MCP feitas pelo agente.',
  },
];

const DEFAULT_FALLBACK_POLICY: PermissionPolicy = {
  scopeMode: 'sandbox',
  allowedRoots: ['pc-workspace'],
  blockedPaths: ['C:\\Windows', '/etc'],
  protectedExtensions: ['.exe', '.env'],
  capabilities: {
    listAndFind: 'allow',
    readFile: 'allow',
    createOrEditFile: 'ask',
    deleteFile: 'ask',
    runCli: 'ask',
    runMcpTool: 'allow',
  },
  limits: {
    maxFileSizeKb: 1024,
    maxBatchDelete: 5,
    softDeleteToTrash: true,
    cliMode: 'blocklist',
    cliAllowlist: ['ls', 'dir', 'pwd', 'node', 'npm'],
    cliBlocklist: ['rm', 'del', 'format'],
    cliTimeoutMs: 8000,
  },
};

export function SettingsView({ onPolicyUpdated }: SettingsViewProps) {
  const [policy, setPolicy] = useState<PermissionPolicy>(DEFAULT_FALLBACK_POLICY);
  const [defaultRoot, setDefaultRoot] = useState('pc-workspace');
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [newRoot, setNewRoot] = useState('');
  const [newBlockedPath, setNewBlockedPath] = useState('');
  const [newProtectedExt, setNewProtectedExt] = useState('');
  const [cliAllowText, setCliAllowText] = useState('ls, dir, pwd, node, npm');
  const [cliBlockText, setCliBlockText] = useState('rm, del, format');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const [settingsRes, auditRes] = await Promise.all([
        fetch('/api/settings'),
        fetch('/api/audit'),
      ]);
      if (settingsRes.ok) {
        const settingsData = await settingsRes.json();
        const p: PermissionPolicy = settingsData.policy || DEFAULT_FALLBACK_POLICY;
        setPolicy(p);
        setDefaultRoot(settingsData.defaultWorkspaceRoot || 'pc-workspace');
        setCliAllowText((p.limits?.cliAllowlist || []).join(', '));
        setCliBlockText((p.limits?.cliBlocklist || []).join(', '));
      }
      if (auditRes.ok) {
        const auditData = await auditRes.json();
        setAuditLogs(auditData.entries || []);
      }
    } catch {
      // keep fallback
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function handleSave() {
    if (!policy) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updatedPolicy: PermissionPolicy = {
        ...policy,
        limits: {
          ...policy.limits,
          cliAllowlist: cliAllowText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          cliBlocklist: cliBlockText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
      };
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedPolicy),
      });
      const rawText = await res.text();
      let data: { policy?: PermissionPolicy; error?: string } = {};
      try {
        data = rawText ? (JSON.parse(rawText) as typeof data) : {};
      } catch {
        throw new Error(`Resposta inválida do servidor (HTTP ${res.status}).`);
      }
      if (!res.ok || !data.policy) throw new Error(data.error || 'Erro ao salvar configurações.');
      setPolicy(data.policy);
      setFeedback({
        type: 'ok',
        text: 'Políticas de permissão e limitações aplicadas no servidor.',
      });
      onPolicyUpdated();
      const auditRes = await fetch('/api/audit');
      if (auditRes.ok) {
        const auditData = await auditRes.json();
        setAuditLogs(auditData.entries || []);
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao gravar política.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handlePickNativeFolder() {
    const desktop = window.sophiaDesktop || window.kernoDesktop;
    if (!desktop?.pickFolder) return;
    const picked = await desktop.pickFolder();
    if (picked && policy) {
      if (!policy.allowedRoots.includes(picked)) {
        setPolicy({
          ...policy,
          scopeMode: policy.scopeMode === 'sandbox' ? 'custom' : policy.scopeMode,
          allowedRoots: [...policy.allowedRoots, picked],
        });
      }
    }
  }

  async function handleClearAudit() {
    await fetch('/api/audit', { method: 'DELETE' });
    setAuditLogs([]);
  }

  function setCapability(key: CapabilityKey, value: PermissionAction) {
    setPolicy((prev) =>
      prev
        ? {
            ...prev,
            capabilities: {
              ...prev.capabilities,
              [key]: value,
            },
          }
        : prev
    );
  }

  function applyPreset(preset: 'strict' | 'balanced' | 'autonomous') {
    if (!policy) return;
    if (preset === 'strict') {
      setPolicy({
        ...policy,
        scopeMode: 'sandbox',
        capabilities: {
          listAndFind: 'allow',
          readFile: 'allow',
          createOrEditFile: 'deny',
          deleteFile: 'deny',
          runCli: 'deny',
          runMcpTool: 'ask',
        },
        limits: { ...policy.limits, softDeleteToTrash: true, cliMode: 'allowlist' },
      });
    } else if (preset === 'balanced') {
      setPolicy({
        ...policy,
        capabilities: {
          listAndFind: 'allow',
          readFile: 'allow',
          createOrEditFile: 'ask',
          deleteFile: 'ask',
          runCli: 'ask',
          runMcpTool: 'allow',
        },
        limits: { ...policy.limits, softDeleteToTrash: true, cliMode: 'blocklist' },
      });
    } else {
      setPolicy({
        ...policy,
        capabilities: {
          listAndFind: 'allow',
          readFile: 'allow',
          createOrEditFile: 'allow',
          deleteFile: 'ask',
          runCli: 'allow',
          runMcpTool: 'allow',
        },
        limits: { ...policy.limits, softDeleteToTrash: true, cliMode: 'blocklist' },
      });
    }
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Header + Save */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Permissões, Controle e Limitações
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Defina exatamente o que a soph_I.A pode fazer sozinha, o que exige sua confirmação e o que é bloqueado.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => applyPreset('strict')}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Modo Somente Leitura
            </button>
            <button
              type="button"
              onClick={() => applyPreset('balanced')}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Modo Equilibrado
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Salvando...' : 'Salvar políticas'}
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Scope Mode */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Escopo de Pastas no PC
            </h3>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {(
              [
                {
                  id: 'sandbox',
                  label: 'Workspace Seguro',
                  desc: 'Restringe a assistente apenas à pasta padrão configurada.',
                },
                {
                  id: 'custom',
                  label: 'Pastas Autorizadas',
                  desc: 'Libera somente os diretórios do PC adicionados abaixo.',
                },
                {
                  id: 'full_pc',
                  label: 'Controle Total do PC',
                  desc: 'Permite navegar por qualquer pasta (mantendo caminhos de sistema bloqueados).',
                },
              ] as Array<{ id: AccessScopeMode; label: string; desc: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPolicy({ ...policy, scopeMode: opt.id })}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  policy.scopeMode === opt.id
                    ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/60'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {opt.label}
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {opt.desc}
                </p>
              </button>
            ))}
          </div>

          {policy.scopeMode === 'full_pc' && (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Modo Controle Total ativo: recomendamos manter &quot;Apagar arquivos&quot; e &quot;CLI&quot; definidos como &quot;Confirmar antes&quot; para evitar exclusões acidentais fora do workspace.
              </span>
            </div>
          )}

          {/* Allowed Roots list */}
          <div className="mt-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Pastas autorizadas
              </span>
              {(window.sophiaDesktop?.isElectron || window.kernoDesktop?.isElectron) && (
                <button
                  type="button"
                  onClick={handlePickNativeFolder}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Escolher pasta do PC
                </button>
              )}
            </div>

            <div className="space-y-2">
              {(policy.allowedRoots || []).map((root) => (
                <div
                  key={root}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-[#0B0F17]"
                >
                  <code className="truncate font-mono text-xs text-slate-800 dark:text-slate-200">
                    {root}
                  </code>
                  {(policy.allowedRoots || []).length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPolicy({
                          ...policy,
                          allowedRoots: policy.allowedRoots.filter((r) => r !== root),
                        })
                      }
                      className="text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-2.5 flex gap-2">
              <input
                type="text"
                value={newRoot}
                onChange={(e) => setNewRoot(e.target.value)}
                placeholder={`Adicionar caminho (ex: C:\\Users\\SeuNome\\Documentos ou ${defaultRoot})`}
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  const val = newRoot.trim();
                  if (!val || policy.allowedRoots.includes(val)) return;
                  setPolicy({
                    ...policy,
                    allowedRoots: [...policy.allowedRoots, val],
                  });
                  setNewRoot('');
                }}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Adicionar pasta
              </button>
            </div>
          </div>
        </section>

        {/* Capability Matrix */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Permissões por Ação da Assistente
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Escolha se a soph_I.A executa automaticamente, pede aprovação no chat ou bloqueia a ferramenta.
          </p>

          <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {CAPABILITY_ROWS.map((row) => {
              const current = policy.capabilities?.[row.key] || 'ask';
              return (
                <div
                  key={row.key}
                  className="flex flex-wrap items-center justify-between gap-4 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {row.title}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {row.description}
                    </div>
                  </div>

                  <div className="flex items-center rounded-lg bg-slate-100 p-1 dark:bg-slate-900 shrink-0">
                    {(
                      [
                        { val: 'allow', label: 'Permitir' },
                        { val: 'ask', label: 'Perguntar' },
                        { val: 'deny', label: 'Bloquear' },
                      ] as Array<{ val: PermissionAction; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setCapability(row.key, opt.val)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          current === opt.val
                            ? opt.val === 'deny'
                              ? 'bg-red-600 text-white shadow-sm'
                              : opt.val === 'ask'
                                ? 'bg-amber-600 text-white shadow-sm'
                                : 'bg-emerald-600 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Limits & Safety Guardrails */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Limitações, Proteções e Regras CLI
          </h3>

          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <div>
                <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                  Lixeira segura ao apagar
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Move arquivos apagados para uma pasta recuperável em vez de destruir.
                </div>
              </div>
              <input
                type="checkbox"
                checked={policy.limits?.softDeleteToTrash ?? true}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    limits: {
                      ...policy.limits,
                      softDeleteToTrash: e.target.checked,
                    },
                  })
                }
                className="h-4 w-4 accent-blue-600"
              />
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <label className="block text-xs font-medium text-slate-900 dark:text-slate-100">
                Tamanho máximo por arquivo (KB)
              </label>
              <input
                type="number"
                min={64}
                max={20480}
                value={policy.limits?.maxFileSizeKb || 1024}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    limits: {
                      ...policy.limits,
                      maxFileSizeKb: Number(e.target.value) || 1024,
                    },
                  })
                }
                className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
              />
            </div>

            <div className="md:col-span-2">
              <div className="mb-2 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Modo de filtragem do Terminal CLI
                </label>
                <div className="flex items-center rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() =>
                      setPolicy({
                        ...policy,
                        limits: { ...policy.limits, cliMode: 'blocklist' },
                      })
                    }
                    className={`rounded-md px-3 py-1 text-xs font-medium ${
                      policy.limits?.cliMode === 'blocklist'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-500'
                    }`}
                  >
                    Bloquear perigosos
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPolicy({
                        ...policy,
                        limits: { ...policy.limits, cliMode: 'allowlist' },
                      })
                    }
                    className={`rounded-md px-3 py-1 text-xs font-medium ${
                      policy.limits?.cliMode === 'allowlist'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-500'
                    }`}
                  >
                    Somente permitidos (Estrito)
                  </button>
                </div>
              </div>

              {policy.limits?.cliMode === 'allowlist' ? (
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                    Comandos CLI permitidos (separados por vírgula)
                  </label>
                  <textarea
                    rows={2}
                    value={cliAllowText}
                    onChange={(e) => setCliAllowText(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                    Comandos CLI bloqueados (separados por vírgula)
                  </label>
                  <textarea
                    rows={2}
                    value={cliBlockText}
                    onChange={(e) => setCliBlockText(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                  />
                </div>
              )}
            </div>

            {/* Protected extensions */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Extensões protegidas (somente leitura)
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(policy.protectedExtensions || []).map((ext) => (
                  <button
                    key={ext}
                    type="button"
                    onClick={() =>
                      setPolicy({
                        ...policy,
                        protectedExtensions: policy.protectedExtensions.filter(
                          (e) => e !== ext
                        ),
                      })
                    }
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-700 hover:border-red-400 hover:text-red-600 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-300"
                    title="Clique para remover proteção"
                  >
                    {ext} ×
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newProtectedExt}
                  onChange={(e) => setNewProtectedExt(e.target.value)}
                  placeholder="ex: .db"
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const ext = newProtectedExt.trim();
                    if (!ext || policy.protectedExtensions.includes(ext)) return;
                    setPolicy({
                      ...policy,
                      protectedExtensions: [...policy.protectedExtensions, ext],
                    });
                    setNewProtectedExt('');
                  }}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Adicionar
                </button>
              </div>
            </div>

            {/* Blocked paths */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Caminhos e pastas sempre bloqueados
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(policy.blockedPaths || []).map((bp) => (
                  <button
                    key={bp}
                    type="button"
                    onClick={() =>
                      setPolicy({
                        ...policy,
                        blockedPaths: policy.blockedPaths.filter((x) => x !== bp),
                      })
                    }
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-700 hover:border-red-400 hover:text-red-600 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-300"
                    title="Clique para remover"
                  >
                    {bp} ×
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newBlockedPath}
                  onChange={(e) => setNewBlockedPath(e.target.value)}
                  placeholder="ex: C:\\Windows\\System32"
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const bp = newBlockedPath.trim();
                    if (!bp || policy.blockedPaths.includes(bp)) return;
                    setPolicy({
                      ...policy,
                      blockedPaths: [...policy.blockedPaths, bp],
                    });
                    setNewBlockedPath('');
                  }}
                  className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Adicionar
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Audit Log */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Registro de Auditoria ({auditLogs.length})
            </h3>
            {auditLogs.length > 0 && (
              <button
                type="button"
                onClick={handleClearAudit}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 dark:text-slate-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Limpar registro
              </button>
            )}
          </div>

          {auditLogs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Nenhuma ação registrada ainda.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-4 font-medium">Horário</th>
                    <th className="py-2 pr-4 font-medium">Origem</th>
                    <th className="py-2 pr-4 font-medium">Ação</th>
                    <th className="py-2 pr-4 font-medium">Alvo</th>
                    <th className="py-2 font-medium text-right">Resultado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {auditLogs.slice(0, 40).map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2 pr-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {new Date(entry.timestamp).toLocaleTimeString('pt-BR')}
                      </td>
                      <td className="py-2 pr-4 text-slate-700 dark:text-slate-300">
                        {entry.actor === 'agent' ? 'soph_I.A' : 'Usuário'}
                      </td>
                      <td className="py-2 pr-4 font-mono text-slate-900 dark:text-slate-100">
                        {entry.action}
                      </td>
                      <td className="max-w-xs truncate py-2 pr-4 font-mono text-slate-600 dark:text-slate-400">
                        {entry.target}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <span
                          className={
                            entry.status === 'allowed'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : entry.status === 'pending'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {entry.detail}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
