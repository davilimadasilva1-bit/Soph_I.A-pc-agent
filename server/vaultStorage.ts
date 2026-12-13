import fs from 'fs';
import path from 'path';
import { CONFIG_DIR } from './storage.ts';
import { encryptApiKey, decryptApiKey } from './cryptoVault.ts';

const VAULT_FILE = path.join(CONFIG_DIR, 'api-vault.json');

export interface ApiKeyEntry {
  id: string;
  keyName: string;
  provider: 'gemini' | 'openai' | 'anthropic' | 'ollama' | 'custom';
  providerLabel?: string;
  modelName: string;
  encryptedKey: string;
  isPrimary?: boolean;
  updatedAt: string;
}

export const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  ollama: 'Ollama Local',
  custom: 'Outro Provedor',
};

export function resolveProviderLabel(provider: string, customLabel?: string): string {
  if (provider === 'custom' && customLabel && customLabel.trim()) {
    return customLabel.trim();
  }
  return PROVIDER_DISPLAY_NAMES[provider] || customLabel?.trim() || provider;
}

const DEFAULT_SAMPLE_VAULT: ApiKeyEntry[] = [
  {
    id: 'sample-1',
    keyName: 'Gemini Pro Prod',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    modelName: 'gemini-4-hydrogen',
    encryptedKey: 'AIzaSyDemoKeyGeminiProduction2026',
    isPrimary: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-2',
    keyName: 'OpenAI GPT-4o Key',
    provider: 'openai',
    providerLabel: 'OpenAI',
    modelName: 'gpt-4o',
    encryptedKey: 'sk-proj-demoOpenAIKeySample998877',
    isPrimary: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-3',
    keyName: 'Claude Sonnet 3.5',
    provider: 'anthropic',
    providerLabel: 'Anthropic Claude',
    modelName: 'claude-3-5-sonnet',
    encryptedKey: 'sk-ant-api03-demoAnthropicKeySample1122',
    isPrimary: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-4',
    keyName: 'Ollama Llama3 Local',
    provider: 'ollama',
    providerLabel: 'Ollama Local',
    modelName: 'llama3:latest',
    encryptedKey: 'http://127.0.0.1:11434',
    isPrimary: false,
    updatedAt: new Date().toISOString(),
  },
];

export function loadVault(masterPasscode?: string): ApiKeyEntry[] {
  try {
    if (!fs.existsSync(VAULT_FILE)) {
      saveVault(DEFAULT_SAMPLE_VAULT, masterPasscode);
      return DEFAULT_SAMPLE_VAULT.map((item) => ({
        ...item,
        encryptedKey: decryptApiKey(item.encryptedKey, masterPasscode),
      }));
    }
    const raw = fs.readFileSync(VAULT_FILE, 'utf-8');
    const list = JSON.parse(raw) as Array<ApiKeyEntry & { companyOrTeam?: string }>;
    return list.map((item) => ({
      id: item.id,
      keyName: item.keyName,
      provider: item.provider,
      providerLabel: resolveProviderLabel(item.provider, item.providerLabel),
      modelName: item.modelName || 'gemini-4-hydrogen',
      isPrimary: Boolean(item.isPrimary),
      encryptedKey: decryptApiKey(item.encryptedKey, masterPasscode),
      updatedAt: item.updatedAt,
    }));
  } catch {
    return DEFAULT_SAMPLE_VAULT;
  }
}

export function saveVault(entries: ApiKeyEntry[], masterPasscode?: string): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const secured = entries.map((item) => ({
    id: item.id,
    keyName: item.keyName,
    provider: item.provider,
    providerLabel: resolveProviderLabel(item.provider, item.providerLabel),
    modelName: item.modelName || 'gemini-4-hydrogen',
    isPrimary: Boolean(item.isPrimary),
    encryptedKey: encryptApiKey(item.encryptedKey, masterPasscode),
    updatedAt: item.updatedAt,
  }));
  fs.writeFileSync(VAULT_FILE, JSON.stringify(secured, null, 2), 'utf-8');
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

export function setPrimaryApiKey(id: string, masterPasscode?: string): ApiKeyEntry[] {
  const list = loadVault(masterPasscode);
  const updated = list.map((item) => ({
    ...item,
    isPrimary: item.id === id,
  }));
  saveVault(updated, masterPasscode);
  return updated;
}
