import fs from 'fs';
import path from 'path';
import { CONFIG_DIR } from './storage.ts';
import { encryptApiKey, decryptApiKey } from './cryptoVault.ts';
import {
  VAULT_PROVIDER_PRESETS,
  type ApiFormat,
  type ApiKeyEntry,
  type VaultProviderId,
} from '../src/types.ts';

export type { ApiKeyEntry };

const VAULT_FILE = path.join(CONFIG_DIR, 'api-vault.json');

export function getProviderPreset(providerId: string) {
  return (
    VAULT_PROVIDER_PRESETS.find((p) => p.id === providerId) ||
    VAULT_PROVIDER_PRESETS[VAULT_PROVIDER_PRESETS.length - 1]
  );
}

export function resolveProviderLabel(provider: string, customLabel?: string): string {
  if (provider === 'custom' && customLabel && customLabel.trim()) {
    return customLabel.trim();
  }
  const preset = VAULT_PROVIDER_PRESETS.find((p) => p.id === provider);
  if (preset) return preset.name;
  if ((provider as string) === 'ollama') return 'Custom / Ollama / Local';
  return customLabel?.trim() || provider;
}

function normalizeEntry(
  raw: Omit<Partial<ApiKeyEntry>, 'provider'> & { provider?: string }
): ApiKeyEntry {
  const mappedProvider: VaultProviderId =
    raw.provider === 'ollama'
      ? 'custom'
      : VAULT_PROVIDER_PRESETS.some((p) => p.id === raw.provider)
        ? (raw.provider as VaultProviderId)
        : 'custom';

  const preset = getProviderPreset(mappedProvider);
  const apiFormat: ApiFormat =
    raw.apiFormat === 'gemini' || raw.apiFormat === 'anthropic' || raw.apiFormat === 'openai_compatible'
      ? raw.apiFormat
      : preset.apiFormat;

  const maxOutputChars =
    typeof raw.maxOutputChars === 'number' && Number.isFinite(raw.maxOutputChars) && raw.maxOutputChars > 0
      ? Math.round(raw.maxOutputChars)
      : 3500;

  const maxContextMessages =
    typeof raw.maxContextMessages === 'number' &&
    Number.isFinite(raw.maxContextMessages) &&
    raw.maxContextMessages > 0
      ? Math.round(raw.maxContextMessages)
      : 14;

  return {
    id: raw.id || 'entry-' + Date.now(),
    keyName: (raw.keyName || preset.name).trim(),
    provider: mappedProvider,
    providerLabel: resolveProviderLabel(mappedProvider, raw.providerLabel),
    apiFormat,
    endpointUrl: (raw.endpointUrl || preset.defaultEndpoint).trim(),
    modelName: (raw.modelName || preset.defaultModel).trim(),
    encryptedKey: raw.encryptedKey ?? '',
    maxOutputChars,
    maxContextMessages,
    extraHeaders: typeof raw.extraHeaders === 'string' ? raw.extraHeaders : '',
    isPrimary: Boolean(raw.isPrimary),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

const DEFAULT_SAMPLE_VAULT: ApiKeyEntry[] = [
  {
    id: 'sample-1',
    keyName: 'Gemini Principal',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    apiFormat: 'gemini',
    endpointUrl: 'https://generativelanguage.googleapis.com',
    modelName: 'gemini-4-hydrogen',
    encryptedKey: 'AIzaSyDemoKeyGeminiProduction2026',
    maxOutputChars: 3500,
    maxContextMessages: 14,
    extraHeaders: '',
    isPrimary: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-2',
    keyName: 'Groq Llama 3.3 70B',
    provider: 'groq',
    providerLabel: 'Groq',
    apiFormat: 'openai_compatible',
    endpointUrl: 'https://api.groq.com/openai/v1/chat/completions',
    modelName: 'llama-3.3-70b-versatile',
    encryptedKey: 'gsk_demoGroqKeySample2026',
    maxOutputChars: 3500,
    maxContextMessages: 14,
    extraHeaders: '',
    isPrimary: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-3',
    keyName: 'OpenAI GPT-4o Mini',
    provider: 'openai',
    providerLabel: 'OpenAI',
    apiFormat: 'openai_compatible',
    endpointUrl: 'https://api.openai.com/v1/chat/completions',
    modelName: 'gpt-4o-mini',
    encryptedKey: 'sk-proj-demoOpenAIKeySample998877',
    maxOutputChars: 3500,
    maxContextMessages: 14,
    extraHeaders: '',
    isPrimary: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-4',
    keyName: 'Anthropic Claude Sonnet',
    provider: 'anthropic',
    providerLabel: 'Anthropic Claude',
    apiFormat: 'anthropic',
    endpointUrl: 'https://api.anthropic.com/v1/messages',
    modelName: 'claude-3-5-sonnet-latest',
    encryptedKey: 'sk-ant-api03-demoAnthropicKeySample1122',
    maxOutputChars: 3500,
    maxContextMessages: 14,
    extraHeaders: '',
    isPrimary: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-5',
    keyName: 'Ollama Local',
    provider: 'custom',
    providerLabel: 'Custom / Ollama / Local',
    apiFormat: 'openai_compatible',
    endpointUrl: 'http://127.0.0.1:11434/v1/chat/completions',
    modelName: 'llama3.1',
    encryptedKey: '',
    maxOutputChars: 3500,
    maxContextMessages: 14,
    extraHeaders: '',
    isPrimary: false,
    updatedAt: new Date().toISOString(),
  },
];

const VAULT_BACKUP_FILE = `${VAULT_FILE}.bak`;
let lastValidRawVault: Array<Partial<ApiKeyEntry> & { provider?: string }> | null = null;

function readRawVaultFile(
  filePath: string
): Array<Partial<ApiKeyEntry> & { provider?: string }> | null {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (!raw.trim()) {
        throw new Error('empty vault file');
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as Array<Partial<ApiKeyEntry> & { provider?: string }>;
      }
      return null;
    } catch {
      const until = Date.now() + 30;
      while (Date.now() < until) {
        // wait briefly for concurrent write/lock release
      }
    }
  }
  return null;
}

function decryptVaultList(
  list: Array<Partial<ApiKeyEntry> & { provider?: string }>,
  masterPasscode?: string
): ApiKeyEntry[] {
  return list.map((item) => {
    const normalized = normalizeEntry(item);
    return {
      ...normalized,
      encryptedKey: normalized.encryptedKey
        ? decryptApiKey(normalized.encryptedKey, masterPasscode)
        : '',
    };
  });
}

export function loadVault(masterPasscode?: string): ApiKeyEntry[] {
  const hasMainFile = fs.existsSync(VAULT_FILE);
  const hasBackupFile = fs.existsSync(VAULT_BACKUP_FILE);

  // Only seed sample vault on true first run when neither main nor backup exists
  if (!hasMainFile && !hasBackupFile) {
    if (lastValidRawVault) {
      return decryptVaultList(lastValidRawVault, masterPasscode);
    }
    saveVault(DEFAULT_SAMPLE_VAULT, masterPasscode);
    return decryptVaultList(DEFAULT_SAMPLE_VAULT, masterPasscode);
  }

  const mainList = readRawVaultFile(VAULT_FILE);
  if (mainList) {
    lastValidRawVault = mainList;
    return decryptVaultList(mainList, masterPasscode);
  }

  // Fallback to last known good backup if main file is temporarily unreadable/corrupt
  const backupList = readRawVaultFile(VAULT_BACKUP_FILE);
  if (backupList) {
    lastValidRawVault = backupList;
    return decryptVaultList(backupList, masterPasscode);
  }

  // Never replace user's real vault with DEFAULT_SAMPLE_VAULT on transient disk error
  if (lastValidRawVault) {
    return decryptVaultList(lastValidRawVault, masterPasscode);
  }

  return decryptVaultList(DEFAULT_SAMPLE_VAULT, masterPasscode);
}

export function saveVault(entries: ApiKeyEntry[], masterPasscode?: string): ApiKeyEntry[] {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const normalizedList = entries.map((item) => normalizeEntry(item));
  const secured = normalizedList.map((item) => ({
    ...item,
    encryptedKey: item.encryptedKey ? encryptApiKey(item.encryptedKey, masterPasscode) : '',
  }));

  const serialized = JSON.stringify(secured, null, 2);
  const tmpPath = `${VAULT_FILE}.tmp.${process.pid}.${Date.now()}`;

  try {
    // Keep backup of last valid main vault before replacing
    if (fs.existsSync(VAULT_FILE)) {
      const existing = readRawVaultFile(VAULT_FILE);
      if (existing) {
        try {
          fs.copyFileSync(VAULT_FILE, VAULT_BACKUP_FILE);
        } catch {
          // ignore non-fatal backup copy issue
        }
      }
    }
    fs.writeFileSync(tmpPath, serialized, 'utf-8');
    fs.renameSync(tmpPath, VAULT_FILE);
    lastValidRawVault = secured;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  return normalizedList;
}

export function getPrimaryApiKey(provider?: string): ApiKeyEntry | undefined {
  const list = loadVault();
  if (provider) {
    const exact = list.find((item) => item.isPrimary && item.provider === provider);
    if (exact) return exact;
  }
  const primary = list.find((item) => item.isPrimary);
  if (primary) return primary;
  return provider ? list.find((item) => item.provider === provider) : list[0];
}

export function getVaultKeyById(id: string): ApiKeyEntry | undefined {
  const list = loadVault();
  return list.find((item) => item.id === id);
}

export function setPrimaryApiKey(id: string, masterPasscode?: string): ApiKeyEntry[] {
  const list = loadVault(masterPasscode);
  const updated = list.map((item) => ({
    ...item,
    isPrimary: item.id === id,
  }));
  saveVault(updated, masterPasscode);
  return updated;
}

export function isDemoPlaceholderKey(key: string): boolean {
  const trimmed = key.trim();
  return (
    trimmed.startsWith('AIzaSyDemoKey') ||
    trimmed.startsWith('sk-proj-demoOpenAIKey') ||
    trimmed.startsWith('sk-ant-api03-demoAnthropicKey') ||
    trimmed.startsWith('gsk_demoGroqKey')
  );
}
