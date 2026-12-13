import fs from 'fs';
import path from 'path';
import { CONFIG_DIR } from './storage.ts';
import { encryptApiKey, decryptApiKey } from './cryptoVault.ts';

const VAULT_FILE = path.join(CONFIG_DIR, 'api-vault.json');

export interface ApiKeyEntry {
  id: string;
  keyName: string;
  provider: 'gemini' | 'openai' | 'anthropic' | 'ollama' | 'custom';
  modelName: string;
  companyOrTeam: string;
  encryptedKey: string;
  updatedAt: string;
}

const DEFAULT_SAMPLE_VAULT: ApiKeyEntry[] = [
  {
    id: 'sample-1',
    companyOrTeam: 'Startup Inovação LTDA',
    keyName: 'Gemini Pro Prod',
    provider: 'gemini',
    modelName: 'gemini-4-hydrogen',
    encryptedKey: 'AIzaSyDemoKeyGeminiProduction2026',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-2',
    companyOrTeam: 'Startup Inovação LTDA',
    keyName: 'OpenAI GPT-4o Key',
    provider: 'openai',
    modelName: 'gpt-4o',
    encryptedKey: 'sk-proj-demoOpenAIKeySample998877',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-3',
    companyOrTeam: 'Cliente Alpha Corp',
    keyName: 'Claude Sonnet 3.5',
    provider: 'anthropic',
    modelName: 'claude-3-5-sonnet',
    encryptedKey: 'sk-ant-api03-demoAnthropicKeySample1122',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-4',
    companyOrTeam: 'Laboratório Local',
    keyName: 'Ollama Llama3 Local',
    provider: 'ollama',
    modelName: 'llama3:latest',
    encryptedKey: 'http://127.0.0.1:11434',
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
    const list = JSON.parse(raw) as ApiKeyEntry[];
    return list.map((item) => ({
      ...item,
      modelName: item.modelName || 'gemini-4-hydrogen',
      encryptedKey: decryptApiKey(item.encryptedKey, masterPasscode),
    }));
  } catch {
    return DEFAULT_SAMPLE_VAULT;
  }
}

export function saveVault(entries: ApiKeyEntry[], masterPasscode?: string): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const secured = entries.map((item) => ({
    ...item,
    encryptedKey: encryptApiKey(item.encryptedKey, masterPasscode),
  }));
  fs.writeFileSync(VAULT_FILE, JSON.stringify(secured, null, 2), 'utf-8');
}
