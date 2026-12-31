import { useState, useEffect, useCallback, useRef, Fragment } from 'react';
import {
  Bot,
  FolderOpen,
  Server,
  Terminal,
  Shield,
  Key,
  Trash2,
  AlertTriangle,
  Sun,
  Moon,
  Plus,
  MessageSquare,
  Zap,
  Layers,
} from 'lucide-react';
import type { ApiHealthResult, ChatConversation, ChatMessage, SystemStatus } from './types';
import { AgentView } from './components/AgentView';
import { FilesView } from './components/FilesView';
import { McpView } from './components/McpView';
import { CliView } from './components/CliView';
import { SettingsView } from './components/SettingsView';
import { ApiKeysView } from './components/ApiKeysView';
import { TrashView } from './components/TrashView';
import { ErrorLogsView } from './components/ErrorLogsView';
import { DownloadsPopover } from './components/DownloadsPopover';
import { UpdateModal } from './components/UpdateModal';
import { preloadCharacterModels } from './components/characterGlb';

type TabId =
  | 'agent'
  | 'files'
  | 'mcp'
  | 'cli'
  | 'apikeys'
  | 'settings'
  | 'trash'
  | 'errorlogs';

const CONVERSATIONS_STORAGE_KEY = 'sophia_conversations';
const MAX_STORED_CONVERSATIONS = 20;
const VISIBLE_RECENT_CONVERSATIONS = 5;
const MAX_STEP_OPTIONS = [10, 20, 30, 40, 50, 60] as const;

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Bot }> = [
  { id: 'agent', label: 'Assistente IA', icon: Bot },
  { id: 'files', label: 'Arquivos do PC', icon: FolderOpen },
  { id: 'mcp', label: 'MCP & Ferramentas', icon: Server },
  { id: 'cli', label: 'Terminal CLI', icon: Terminal },
  { id: 'apikeys', label: 'Chaves de API', icon: Key },
  { id: 'settings', label: 'Permissões', icon: Shield },
  { id: 'trash', label: 'Lixeira', icon: Trash2 },
  { id: 'errorlogs', label: 'Logs de erros', icon: AlertTriangle },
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
  const [tokenSaver, setTokenSaver] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('sophia_token_saver');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [maxSteps, setMaxSteps] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('sophia_max_steps'));
      return MAX_STEP_OPTIONS.includes(saved as (typeof MAX_STEP_OPTIONS)[number]) ? saved : 20;
    } catch {
      return 20;
    }
  });
  const [filesTargetFolder, setFilesTargetFolder] = useState<string | null>(null);
  const [filesNavKey, setFilesNavKey] = useState(0);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [chatTriggerKey, setChatTriggerKey] = useState(0);
  const [chatPrefillText, setChatPrefillText] = useState<string | null>(null);
  const [chatPrefillKey, setChatPrefillKey] = useState(0);
  const [apiHealthResults, setApiHealthResults] = useState<ApiHealthResult[]>([]);
  const [apiHealthTesting, setApiHealthTesting] = useState(false);
  const startupApiTestDoneRef = useRef(false);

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
    setChatTriggerKey((k) => k + 1);
    setActiveTab('agent');
  }

  function handleSelectConversation(id: string) {
    const found = conversations.find((c) => c.id === id);
    if (!found) return;
    setActiveConversationId(found.id);
    setDraftMessages(found.messages);
    setChatTriggerKey((k) => k + 1);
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

  const testAllApis = useCallback(async () => {
    setApiHealthTesting(true);
    try {
      const res = await fetch('/api/vault/test-all', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as { results?: ApiHealthResult[] };
        if (Array.isArray(data.results)) {
          setApiHealthResults(data.results);
        }
        // Refresh error badge count in sidebar if any API failed
        loadStatus();
      }
    } catch {
      // ignore transient network errors
    } finally {
      setApiHealthTesting(false);
    }
  }, [loadStatus]);

  useEffect(() => {
    loadStatus();
    preloadCharacterModels();
  }, [loadStatus]);

  useEffect(() => {
    if (!status || startupApiTestDoneRef.current) return;
    startupApiTestDoneRef.current = true;
    if ((status.vaultKeys?.length || 0) > 0) {
      testAllApis();
    } else {
      setApiHealthResults([]);
    }
  }, [status, testAllApis]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  function formatWorkspaceShortName(fullPath?: string): string {
    if (!fullPath) return 'pc-workspace';
    const parts = fullPath.split(/[\\/]/).filter(Boolean);
    return parts.pop() || fullPath;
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
                  {item.id === 'errorlogs' && status && (status.stats.errorLogNewCount || 0) > 0 && (
                    <span
                      className={`tabular-nums rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {status.stats.errorLogNewCount}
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
            <button
              type="button"
              onClick={() => setUpdateModalOpen(true)}
              className="mt-2.5 text-left text-[11px] font-medium text-blue-600 transition-colors hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
            >
              procurar atualizações
            </button>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar: Clean unified header */}
        <header className="flex min-h-[56px] shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-2 dark:border-slate-800 dark:bg-[#0F1520]">
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </h1>
            <span
              title={status?.workspaceRoot || 'pc-workspace'}
              className="hidden sm:inline-flex max-w-[200px] items-center gap-1.5 truncate rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800/80 dark:text-slate-400"
            >
              <FolderOpen className="h-3 w-3 shrink-0 opacity-70" />
              <span className="truncate">{formatWorkspaceShortName(status?.workspaceRoot)}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {activeTab === 'agent' && (
              <>
                <div
                  role="group"
                  aria-label="Máximo de etapas por solicitação"
                  title="Máximo de etapas por solicitação (aplica a partir da próxima mensagem)"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
                >
                  <span className="inline-flex items-center gap-1 px-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    <Layers className="h-3 w-3" />
                    <span className="hidden md:inline">Etapas</span>
                  </span>
                  {MAX_STEP_OPTIONS.map((opt) => {
                    const selected = maxSteps === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setMaxSteps(opt);
                          try {
                            localStorage.setItem('sophia_max_steps', String(opt));
                          } catch {
                            // ignore
                          }
                        }}
                        className={`h-6 min-w-[28px] rounded-md px-2 text-[11px] font-semibold tabular-nums transition-all ${
                          selected
                            ? 'bg-white text-blue-600 shadow-sm dark:bg-[#0F1520] dark:text-blue-400'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const next = !tokenSaver;
                    setTokenSaver(next);
                    try {
                      localStorage.setItem('sophia_token_saver', String(next));
                    } catch {
                      // ignore
                    }
                  }}
                  title="Leitura fatiada por linhas, compactação de resultados antigos, filtro dinâmico de ferramentas e economia de raciocínio"
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    tokenSaver
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>Economia {tokenSaver ? 'Ativa' : 'Off'}</span>
                </button>

                <span className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
              </>
            )}

            <DownloadsPopover
              onOpenFolder={(folderPath) => {
                setFilesTargetFolder(folderPath);
                setFilesNavKey((k) => k + 1);
                setActiveTab('files');
              }}
            />

            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              aria-label="Alternar tema claro ou escuro"
              title={darkMode ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{darkMode ? 'Claro' : 'Escuro'}</span>
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="min-h-0 flex-1 overflow-hidden">
          {activeTab === 'agent' && status && (
            <AgentView
              conversationId={activeConversationId}
              chatTriggerKey={chatTriggerKey}
              prefillText={chatPrefillText}
              prefillKey={chatPrefillKey}
              onPrefillConsumed={() => setChatPrefillText(null)}
              providers={status.providers}
              primaryKey={status.primaryKey}
              vaultKeys={status.vaultKeys}
              apiHealthResults={apiHealthResults}
              apiHealthTesting={apiHealthTesting}
              onRetestApis={testAllApis}
              messages={activeMessages}
              tokenSaver={tokenSaver}
              maxSteps={maxSteps}
              onMessagesChange={handleMessagesChange}
              onWorkspaceMutated={loadStatus}
            />
          )}
          {activeTab === 'files' && status && (
            <FilesView
              workspaceRoot={status.workspaceRoot}
              targetFolder={filesTargetFolder}
              navigationKey={filesNavKey}
              onWorkspaceMutated={loadStatus}
            />
          )}
          {activeTab === 'trash' && (
            <TrashView onWorkspaceMutated={loadStatus} />
          )}
          {activeTab === 'errorlogs' && (
            <ErrorLogsView
              onLogsMutated={loadStatus}
              onSendDigestToChat={(digestText) => {
                setChatPrefillText(digestText);
                setChatPrefillKey((k) => k + 1);
                setChatTriggerKey((k) => k + 1);
                setActiveTab('agent');
              }}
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
            <ApiKeysView
              onWorkspaceMutated={loadStatus}
              onLocalActivated={testAllApis}
            />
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
      <UpdateModal open={updateModalOpen} onClose={() => setUpdateModalOpen(false)} />
    </div>
  );
}
