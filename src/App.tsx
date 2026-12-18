import { useState, useEffect, useCallback, useRef, Fragment } from 'react';
import {
  Bot,
  FolderOpen,
  Server,
  Terminal,
  Shield,
  Key,
  Trash2,
  Sun,
  Moon,
  Lock,
  Plus,
  MessageSquare,
} from 'lucide-react';
import type { ChatConversation, ChatMessage, SystemStatus } from './types';
import { AgentView } from './components/AgentView';
import { FilesView } from './components/FilesView';
import { McpView } from './components/McpView';
import { CliView } from './components/CliView';
import { SettingsView } from './components/SettingsView';
import { ApiKeysView } from './components/ApiKeysView';
import { TrashView } from './components/TrashView';

type TabId = 'agent' | 'files' | 'mcp' | 'cli' | 'apikeys' | 'settings' | 'trash';

const CONVERSATIONS_STORAGE_KEY = 'sophia_conversations';
const MAX_STORED_CONVERSATIONS = 20;
const VISIBLE_RECENT_CONVERSATIONS = 5;

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Bot }> = [
  { id: 'agent', label: 'Assistente IA', icon: Bot },
  { id: 'files', label: 'Arquivos do PC', icon: FolderOpen },
  { id: 'mcp', label: 'MCP & Ferramentas', icon: Server },
  { id: 'cli', label: 'Terminal CLI', icon: Terminal },
  { id: 'apikeys', label: 'Chaves de API', icon: Key },
  { id: 'settings', label: 'Permissões', icon: Shield },
  { id: 'trash', label: 'Lixeira', icon: Trash2 },
];

function loadStoredConversations(): ChatConversation[] {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is ChatConversation =>
        Boolean(c && typeof c.id === 'string' && Array.isArray(c.messages))
    );
  } catch {
    return [];
  }
}

function buildConversationTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.text.trim().length > 0);
  if (!firstUser) return 'Nova conversa';
  const clean = firstUser.text.replace(/\s+/g, ' ').trim();
  return clean.length > 36 ? `${clean.slice(0, 36)}…` : clean;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('agent');
  const [darkMode, setDarkMode] = useState(true);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [iconFailed, setIconFailed] = useState(false);

  const [conversations, setConversations] = useState<ChatConversation[]>(() =>
    loadStoredConversations()
  );
  const [activeConversationId, setActiveConversationId] = useState<string>(() =>
    crypto.randomUUID()
  );
  const [draftMessages, setDraftMessages] = useState<ChatMessage[]>([]);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;
  const activeMessages = activeConversation ? activeConversation.messages : draftMessages;
  const recentConversations = conversations.slice(0, VISIBLE_RECENT_CONVERSATIONS);

  const activeMessagesRef = useRef<ChatMessage[]>(activeMessages);
  const activeConversationIdRef = useRef<string>(activeConversationId);
  useEffect(() => {
    activeMessagesRef.current = activeMessages;
  }, [activeMessages]);
  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    try {
      localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify(conversations));
    } catch {
      // ignore storage quota errors
    }
  }, [conversations]);

  const handleMessagesChange = useCallback(
    (updater: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => {
      const targetId = activeConversationIdRef.current;
      const nextMessages =
        typeof updater === 'function' ? updater(activeMessagesRef.current) : updater;
      activeMessagesRef.current = nextMessages;
      setDraftMessages(nextMessages);

      if (nextMessages.length > 0) {
        const now = new Date().toISOString();
        const title = buildConversationTitle(nextMessages);
        setConversations((prevConvs) => {
          const updated: ChatConversation = {
            id: targetId,
            title,
            updatedAt: now,
            messages: nextMessages,
          };
          const rest = prevConvs.filter((c) => c.id !== targetId);
          return [updated, ...rest].slice(0, MAX_STORED_CONVERSATIONS);
        });
      }
    },
    []
  );

  function handleNewConversation() {
    setActiveConversationId(crypto.randomUUID());
    setDraftMessages([]);
    setActiveTab('agent');
  }

  function handleSelectConversation(id: string) {
    const found = conversations.find((c) => c.id === id);
    if (!found) return;
    setActiveConversationId(found.id);
    setDraftMessages(found.messages);
    setActiveTab('agent');
  }

  function handleDeleteConversation(id: string) {
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(crypto.randomUUID());
      setDraftMessages([]);
      activeMessagesRef.current = [];
    }
  }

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

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <Fragment key={item.id}>
                <button
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="flex-1 text-left">{item.label}</span>
                  {item.id === 'trash' && status && status.stats.trashCount > 0 && (
                    <span
                      className={`tabular-nums text-[11px] font-medium ${
                        active ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {status.stats.trashCount}
                    </span>
                  )}
                </button>

                {item.id === 'agent' && (
                  <div className="mb-2 space-y-1 pl-3 pt-1">
                    <button
                      type="button"
                      onClick={handleNewConversation}
                      className="flex w-full items-center gap-2 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-400 hover:bg-blue-50/60 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-blue-500/60 dark:hover:bg-blue-950/30 dark:hover:text-blue-300 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span>Nova conversa</span>
                    </button>

                    {recentConversations.length > 0 && (
                      <div className="space-y-0.5 pt-0.5">
                        {recentConversations.map((conv) => {
                          const isCurrent =
                            activeTab === 'agent' && conv.id === activeConversationId;
                          return (
                            <div
                              key={conv.id}
                              className={`flex w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-xs transition-colors ${
                                isCurrent
                                  ? 'bg-slate-200/80 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleSelectConversation(conv.id)}
                                title={conv.title}
                                className="flex min-w-0 flex-1 items-center gap-2 px-1 py-1 text-left"
                              >
                                <MessageSquare className="h-3 w-3 shrink-0 opacity-70" />
                                <span className="truncate">{conv.title}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteConversation(conv.id)}
                                title="Apagar conversa"
                                aria-label={`Apagar conversa ${conv.title}`}
                                className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </Fragment>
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
              primaryKey={status.primaryKey}
              vaultKeys={status.vaultKeys}
              messages={activeMessages}
              onMessagesChange={handleMessagesChange}
              onWorkspaceMutated={loadStatus}
            />
          )}
          {activeTab === 'files' && status && (
            <FilesView
              workspaceRoot={status.workspaceRoot}
              onWorkspaceMutated={loadStatus}
            />
          )}
          {activeTab === 'trash' && (
            <TrashView onWorkspaceMutated={loadStatus} />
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
