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
}

export interface McpToolSpec {
  name: string;
  description: string;
  capabilityKey: CapabilityKey;
  riskLevel: RiskLevel;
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
}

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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  model?: string;
  traces?: AgentTraceStep[];
  pendingApproval?: PendingApproval;
  error?: string;
}

export interface ProviderStatus {
  id: string;
  label: string;
  model: string;
  configured: boolean;
  note: string;
}

export interface SystemStatus {
  appName: string;
  platform: string;
  hostname: string;
  workspaceRoot: string;
  providers: ProviderStatus[];
  policy: PermissionPolicy;
  primaryKey?: {
    id: string;
    keyName: string;
    provider: string;
    providerLabel: string;
    modelName: string;
  } | null;
  stats: {
    totalFiles: number;
    trashCount: number;
    activeMcpServers: number;
    auditEvents: number;
  };
}
