export type PermissionAction = 'allow' | 'ask' | 'deny';
export type AccessScopeMode = 'sandbox' | 'custom' | 'full_pc';
export type RiskLevel = 'low' | 'medium' | 'high';

export type CapabilityKey =
  | 'listAndFind'
  | 'readFile'
  | 'createOrEditFile'
  | 'deleteFile'
  | 'runCli'
  | 'runMcpTool';

export interface PermissionPolicy {
  scopeMode: AccessScopeMode;
  allowedRoots: string[];
  blockedPaths: string[];
  protectedExtensions: string[];
  capabilities: Record<CapabilityKey, PermissionAction>;
  limits: {
    maxFileSizeKb: number;
    maxBatchDelete: number;
    softDeleteToTrash: boolean;
    cliMode: 'allowlist' | 'blocklist';
    cliAllowlist: string[];
    cliBlocklist: string[];
    cliTimeoutMs: number;
  };
}

export interface FileEntry {
  name: string;
  path: string;
  relativePath: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: string;
  extension: string;
  isProtected: boolean;
}

export interface SearchMatch {
  name: string;
  path: string;
  relativePath: string;
  type: 'file' | 'directory';
  size: number;
  lineNumber?: number;
  snippet?: string;
}

export interface TrashItem {
  id: string;
  originalPath: string;
  originalName: string;
  deletedAt: string;
  size: number;
  deletedBy: 'user' | 'agent';
  itemType?: 'file' | 'directory';
  recoverable?: boolean;
  source?: 'delete_tool' | 'files_ui' | 'cli';
}

export interface DownloadItem {
  id: string;
  url: string;
  finalUrl?: string;
  fileName: string;
  savedPath: string;
  folderPath: string;
  bytesDownloaded: number;
  totalBytes: number | null;
  status: 'downloading' | 'completed' | 'error';
  error?: string;
  startedAt: string;
  completedAt?: string;
}

export interface McpToolSpec {
  name: string;
  externalName?: string;
  description: string;
  capabilityKey: CapabilityKey;
  riskLevel: RiskLevel;
  inputSchema?: Record<string, unknown>;
}

export interface McpServerConfig {
  id: string;
  name: string;
  description: string;
  transport: 'builtin' | 'stdio' | 'http';
  commandOrUrl: string;
  enabled: boolean;
  builtin: boolean;
  tools: McpToolSpec[];
  lastSyncedAt?: string;
  lastError?: string;
}

export interface McpCatalogPreset {
  id: string;
  name: string;
  repo: string;
  transport: 'stdio' | 'http';
  commandOrUrl: string;
  description: string;
  requirementHint: string;
}

export const MCP_CATALOG_PRESETS: McpCatalogPreset[] = [
  {
    id: 'preset-windows-mcp',
    name: 'Windows-MCP (CursorTouch)',
    repo: 'CursorTouch/Windows-MCP',
    transport: 'stdio',
    commandOrUrl: 'uvx windows-mcp',
    description:
      'Automação nativa completa no Windows 10/11 via árvore de acessibilidade (janelas, cliques, atalhos e apps).',
    requirementHint: 'Requer Python + uv (uvx) no Windows',
  },
  {
    id: 'preset-playwright-mcp',
    name: 'Playwright MCP (Microsoft)',
    repo: 'microsoft/playwright-mcp',
    transport: 'stdio',
    commandOrUrl: 'npx -y @playwright/mcp@latest',
    description:
      'Automação de navegador leve com snapshots de acessibilidade (sem prints pesados), cliques e formulários.',
    requirementHint: 'Requer Node.js / npx instalado no PC',
  },
  {
    id: 'preset-markitdown-mcp',
    name: 'MarkItDown MCP (Microsoft)',
    repo: 'microsoft/markitdown',
    transport: 'stdio',
    commandOrUrl: 'uvx markitdown-mcp',
    description:
      'Converte PDF, Word (.docx), Excel (.xlsx), PPTX e imagens em Markdown enxuto para economizar tokens.',
    requirementHint: 'Requer Python + uv (uvx) no PC',
  },
];

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: 'user' | 'agent';
  action: string;
  target: string;
  status: 'allowed' | 'denied' | 'pending' | 'error';
  detail: string;
}

export interface PendingApproval {
  id: string;
  createdAt: string;
  toolName: string;
  capabilityKey: CapabilityKey;
  riskLevel: RiskLevel;
  summary: string;
  target: string;
  args: Record<string, unknown>;
  previewBefore?: string;
  previewAfter?: string;
}

export interface AgentTraceStep {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: 'executed' | 'denied' | 'awaiting_approval' | 'error';
  resultSummary: string;
  timestamp: string;
}

export interface AgentMediaItem {
  id: string;
  src: string;
  title: string;
  source: 'local' | 'url' | 'inline';
  path?: string;
  timestamp: string;
}

export interface AgentActivityEntry {
  id: string;
  label: string;
  status: 'running' | 'done' | 'error' | 'denied';
  timestamp: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  model?: string;
  traces?: AgentTraceStep[];
  media?: AgentMediaItem[];
  pendingApproval?: PendingApproval;
  stepWarning?: string;
  error?: string;
}

export type VaultProviderId =
  | 'xai'
  | 'groq'
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'deepseek'
  | 'openrouter'
  | 'mistral'
  | 'nvidia'
  | 'custom';

export type ApiFormat = 'openai_compatible' | 'gemini' | 'anthropic';

export interface ApiKeyEntry {
  id: string;
  keyName: string;
  provider: VaultProviderId;
  providerLabel?: string;
  apiFormat: ApiFormat;
  endpointUrl: string;
  modelName: string;
  encryptedKey: string;
  maxOutputChars: number;
  maxContextMessages: number;
  extraHeaders: string;
  isPrimary?: boolean;
  updatedAt: string;
}

export interface ProviderPreset {
  id: VaultProviderId;
  name: string;
  apiFormat: ApiFormat;
  formatLabel: string;
  defaultModel: string;
  suggestedModels: string[];
  defaultEndpoint: string;
  modelPlaceholder: string;
}

export const VAULT_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'xai',
    name: 'xAI Grok',
    apiFormat: 'openai_compatible',
    formatLabel: 'OpenAI Compatível',
    defaultModel: 'grok-3-mini',
    suggestedModels: ['grok-3-mini', 'grok-3', 'grok-3-fast', 'grok-2-latest'],
    defaultEndpoint: 'https://api.x.ai/v1/chat/completions',
    modelPlaceholder: 'ex: grok-3-mini, grok-3',
  },
  {
    id: 'groq',
    name: 'Groq',
    apiFormat: 'openai_compatible',
    formatLabel: 'OpenAI Compatível',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'mixtral-8x7b-32768',
      'qwen-qwq-32b',
    ],
    defaultEndpoint: 'https://api.groq.com/openai/v1/chat/completions',
    modelPlaceholder: 'ex: llama-3.3-70b-versatile',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    apiFormat: 'openai_compatible',
    formatLabel: 'OpenAI Compatível',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1', 'o4-mini'],
    defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
    modelPlaceholder: 'ex: gpt-4o-mini, gpt-4o',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    apiFormat: 'gemini',
    formatLabel: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: [
      'gemini-4-hydrogen',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-3.5-flash-lite',
    ],
    defaultEndpoint: 'https://generativelanguage.googleapis.com',
    modelPlaceholder: 'ex: gemini-2.5-flash, gemini-4-hydrogen',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    apiFormat: 'anthropic',
    formatLabel: 'Anthropic Claude',
    defaultModel: 'claude-3-5-sonnet-latest',
    suggestedModels: [
      'claude-3-5-sonnet-latest',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
      'claude-3-opus-latest',
    ],
    defaultEndpoint: 'https://api.anthropic.com/v1/messages',
    modelPlaceholder: 'ex: claude-3-5-sonnet-latest',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    apiFormat: 'openai_compatible',
    formatLabel: 'OpenAI Compatível',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    defaultEndpoint: 'https://api.deepseek.com/v1/chat/completions',
    modelPlaceholder: 'ex: deepseek-chat, deepseek-reasoner',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    apiFormat: 'openai_compatible',
    formatLabel: 'OpenAI Compatível',
    defaultModel: 'openai/gpt-4o-mini',
    suggestedModels: [
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-sonnet',
      'google/gemini-2.5-flash',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    defaultEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
    modelPlaceholder: 'ex: openai/gpt-4o-mini',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    apiFormat: 'openai_compatible',
    formatLabel: 'OpenAI Compatível',
    defaultModel: 'mistral-small-latest',
    suggestedModels: ['mistral-small-latest', 'mistral-large-latest', 'codestral-latest'],
    defaultEndpoint: 'https://api.mistral.ai/v1/chat/completions',
    modelPlaceholder: 'ex: mistral-small-latest',
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    apiFormat: 'openai_compatible',
    formatLabel: 'OpenAI Compatível',
    defaultModel: 'qwen/qwen4-35b-a3b',
    suggestedModels: [
      'qwen/qwen4-35b-a3b',
      'meta/llama-3.3-70b-instruct',
      'deepseek-ai/deepseek-r1',
      'nvidia/llama-3.1-nemotron-70b-instruct',
    ],
    defaultEndpoint: 'https://integrate.api.nvidia.com/v1/chat/completions',
    modelPlaceholder: 'ex: qwen/qwen4-35b-a3b, meta/llama-3.3-70b-instruct',
  },
  {
    id: 'custom',
    name: 'Custom / Ollama / Local',
    apiFormat: 'openai_compatible',
    formatLabel: 'OpenAI Compatível',
    defaultModel: 'llama3.1',
    suggestedModels: ['llama3.1', 'llama3:latest', 'qwen2.5-coder', 'mistral:latest'],
    defaultEndpoint: 'http://127.0.0.1:11434/v1/chat/completions',
    modelPlaceholder: 'ex: llama3.1, qwen2.5-coder',
  },
];

export interface ChatConversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ProviderStatus {
  id: string;
  label: string;
  model: string;
  configured: boolean;
  note: string;
}

export interface VaultKeySummary {
  id: string;
  keyName: string;
  provider: VaultProviderId;
  providerLabel: string;
  apiFormat: ApiFormat;
  endpointUrl: string;
  modelName: string;
  maxOutputChars: number;
  maxContextMessages: number;
  isPrimary: boolean;
  hasKey: boolean;
}

export type ApiHealthStatus = 'pending' | 'online' | 'error';

export interface ApiHealthResult {
  id: string;
  keyName: string;
  provider: VaultProviderId;
  providerLabel: string;
  modelName: string;
  status: ApiHealthStatus;
  latencyMs?: number;
  error?: string;
  testedAt: string;
}

export interface SystemStatus {
  appName: string;
  platform: string;
  hostname: string;
  workspaceRoot: string;
  providers: ProviderStatus[];
  policy: PermissionPolicy;
  primaryKey?: VaultKeySummary | null;
  vaultKeys?: VaultKeySummary[];
  stats: {
    totalFiles: number;
    trashCount: number;
    activeMcpServers: number;
    auditEvents: number;
    errorLogNewCount?: number;
  };
}

export type UpdatePhase =
  | 'idle'
  | 'unconfigured'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';

export interface UpdateStatus {
  phase: UpdatePhase;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  assetName?: string;
  assetSize?: number;
  downloadUrl?: string;
  savedPath?: string;
  repo: string;
  repoUrl: string;
  releasesUrl: string;
  platform: string;
  hasUpdate: boolean;
  bytesDownloaded: number;
  totalBytes: number | null;
  percent: number | null;
  checkedAt?: string;
  message?: string;
  error?: string;
}

export type LocalLlmBackend = 'vulkan' | 'cpu';

export type LocalLlmPhase =
  | 'stopped'
  | 'installing_engine'
  | 'starting'
  | 'running'
  | 'error';

export interface LocalLlmConfig {
  modelPath: string;
  enginePath?: string;
  hfRepo: string;
  useHfFallback: boolean;
  modelAlias: string;
  port: number;
  ctxSize: number;
  gpuLayers: number;
  backend: LocalLlmBackend;
  autoStart: boolean;
  activateInVault: boolean;
}

export interface LocalLlmDiscoveredEngine {
  name: string;
  path: string;
  kind: 'binary' | 'archive';
  sizeBytes: number;
  source: string;
}

export interface LocalLlmDiscoveredModel {
  name: string;
  path: string;
  sizeBytes: number;
  source: string;
  isNemotron: boolean;
}

export interface LocalLlmStatus {
  phase: LocalLlmPhase;
  config: LocalLlmConfig;
  engineInstalled: boolean;
  engineBinaryPath?: string;
  engineVersion?: string;
  engineBackend?: string;
  runningPort?: number;
  endpointUrl?: string;
  pid?: number;
  downloadBytes: number;
  downloadTotalBytes: number | null;
  downloadPercent: number | null;
  message?: string;
  error?: string;
  logs: string[];
  platform: string;
  arch: string;
  supportsEngineDownload: boolean;
}

export interface SophiaDesktopBridge {
  isElectron: boolean;
  platform: string;
  pickFolder: () => Promise<string | null>;
  pickGgufFile?: () => Promise<string | null>;
  pickEngineFile?: () => Promise<string | null>;
  notify?: (title: string, body: string) => Promise<boolean>;
  openExternal?: (url: string) => Promise<boolean>;
  quitForUpdate?: () => Promise<boolean>;
}

declare global {
  interface Window {
    sophiaDesktop?: SophiaDesktopBridge;
    kernoDesktop?: SophiaDesktopBridge;
  }
}

export type ErrorLogSource =
  | 'mcp'
  | 'cli'
  | 'agent'
  | 'updater'
  | 'server'
  | 'frontend';

export type ErrorLogCategory =
  | 'timeout'
  | 'http_auth'
  | 'not_found'
  | 'permission'
  | 'cli_exit'
  | 'mcp_tool'
  | 'network'
  | 'syntax_runtime'
  | 'update'
  | 'other';

export type ErrorLogSeverity = 'warning' | 'error' | 'critical';

export type ErrorLogStatus = 'new' | 'sent' | 'resolved';

export interface ErrorLogGroup {
  id: string;
  fingerprint: string;
  source: ErrorLogSource;
  category: ErrorLogCategory;
  severity: ErrorLogSeverity;
  title: string;
  message: string;
  summary: string;
  suggestedHint: string;
  detail?: string;
  target?: string;
  exitCode?: number;
  statusCode?: number;
  count: number;
  status: ErrorLogStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  lastSentAt?: string;
}

export interface ErrorLogDigestResponse {
  digestText: string;
  groupIds: string[];
  groupCount: number;
  totalOccurrences: number;
}

export type SophiaMode = 'idle' | 'chatting' | 'working';
export type AgentProfile = 'general' | 'social_browser';
export type CharacterEmotion =
  | 'neutral'
  | 'happy'
  | 'sad'
  | 'angry'
  | 'deny'
  | 'wave'
  | 'thinking'
  | 'celebrate'
  | 'look_up';
