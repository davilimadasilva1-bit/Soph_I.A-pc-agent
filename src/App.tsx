import { useState, useEffect, useCallback } from 'react';
import {
  Bot,
  FolderOpen,
  Server,
  Terminal,
  Shield,
  Key,
  Package,
  Sun,
  Moon,
  Lock,
} from 'lucide-react';
import type { SystemStatus } from './types';
import { AgentView } from './components/AgentView';
import { FilesView } from './components/FilesView';
import { McpView } from './components/McpView';
import { CliView } from './components/CliView';
import { SettingsView } from './components/SettingsView';
import { ApiKeysView } from './components/ApiKeysView';
import { ExeBuildView } from './components/ExeBuildView';

type TabId = 'agent' | 'files' | 'mcp' | 'cli' | 'settings' | 'apikeys' | 'exe';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Bot }> = [
  { id: 'agent', label: 'Assistente IA', icon: Bot },
  { id: 'files', label: 'Arquivos do PC', icon: FolderOpen },
  { id: 'mcp', label: 'MCP & Ferramentas', icon: Server },
  { id: 'cli', label: 'Terminal CLI', icon: Terminal },
  { id: 'apikeys', label: 'Chaves de API', icon: Key },
  { id: 'settings', label: 'Permissões', icon: Shield },
  { id: 'exe', label: 'Compilar .EXE', icon: Package },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('agent');
  const [darkMode, setDarkMode] = useState(true);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [iconFailed, setIconFailed] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/status');
      if (res.ok) {
        const data: SystemStatus = await res.json();
        setStatus(data);
      }
    } catch {
      // ignore transient startup fetch errors
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  async function enableSafeLock() {
    if (!status) return;
    const locked = {
      ...status.policy,
      scopeMode: 'sandbox' as const,
      capabilities: {
        ...status.policy.capabilities,
        createOrEditFile: 'ask' as const,
        deleteFile: 'deny' as const,
        runCli: 'deny' as const,
      },
    };
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(locked),
    });
    loadStatus();
  }

  function formatScopeLabel(mode?: string): string {
    if (mode === 'full_pc') return 'Controle amplo';
    if (mode === 'custom') return 'Pastas escolhidas';
    return 'Workspace seguro';
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0F1520]">
        <div className="flex h-14 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
          {!iconFailed ? (
            <img
              src="/src/assets/images/sophia_app_icon_1797185865132.jpg"
              alt="soph_I.A"
              referrerPolicy="no-referrer"
              onError={() => setIconFailed(true)}
              className="h-7 w-7 rounded-lg object-cover"
            />
          ) : (
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
              S
            </div>
          )}
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            soph_I.A
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Quiet unboxed workspace posture summary */}
        {status && (
          <div className="border-t border-slate-200 p-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <div className="font-medium text-slate-700 dark:text-slate-300">
              {formatScopeLabel(status.policy.scopeMode)}
            </div>
            <div className="mt-1 tabular-nums">
              {status.stats.totalFiles} arquivos · {status.stats.activeMcpServers} MCPs ·{' '}
              {status.stats.trashCount} na lixeira
            </div>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb on left, concise controls on right */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-slate-200 bg-white px-6 dark:border-slate-800 dark:bg-[#0F1520]">
          <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-900 dark:text-slate-200 whitespace-nowrap">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </span>
            <span aria-hidden="true">/</span>
            <span className="truncate font-mono">
              {status?.workspaceRoot || 'pc-workspace'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              aria-label="Alternar tema claro ou escuro"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{darkMode ? 'Claro' : 'Escuro'}</span>
            </button>

            <button
              type="button"
              onClick={enableSafeLock}
              title="Restringe imediatamente para modo seguro (bloqueia exclusão e CLI)"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Trava segura</span>
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="min-h-0 flex-1 overflow-hidden">
          {activeTab === 'agent' && status && (
            <AgentView
              providers={status.providers}
              policy={status.policy}
              primaryKey={status.primaryKey}
              vaultKeys={status.vaultKeys}
              onWorkspaceMutated={loadStatus}
              onOpenSettings={() => setActiveTab('settings')}
              onOpenApiKeys={() => setActiveTab('apikeys')}
            />
          )}
          {activeTab === 'files' && status && (
            <FilesView
              workspaceRoot={status.workspaceRoot}
              onWorkspaceMutated={loadStatus}
            />
          )}
          {activeTab === 'mcp' && (
            <McpView onWorkspaceMutated={loadStatus} />
          )}
          {activeTab === 'cli' && status && (
            <CliView
              workspaceRoot={status.workspaceRoot}
              policy={status.policy}
              onWorkspaceMutated={loadStatus}
              onOpenSettings={() => setActiveTab('settings')}
            />
          )}
          {activeTab === 'apikeys' && (
            <ApiKeysView onWorkspaceMutated={loadStatus} />
          )}
          {activeTab === 'settings' && (
            <SettingsView onPolicyUpdated={loadStatus} />
          )}
          {activeTab === 'exe' && status && (
            <ExeBuildView
              providers={status.providers}
              platform={status.platform}
            />
          )}
          {!status && (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              Conectando ao servidor local da soph_I.A...
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
