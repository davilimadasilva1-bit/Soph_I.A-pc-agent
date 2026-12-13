import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const DEFAULT_SECRET = 'soph-ia-secure-vault-master-key-2026';

function getMasterKey(masterPasscode?: string): Buffer {
  const secret = masterPasscode || process.env.SOPH_VAULT_SECRET || DEFAULT_SECRET;
  return crypto.createHash('sha256').update(secret).digest();
}

export interface EncryptedPayload {
  iv: string;
  encryptedData: string;
  tag: string;
}

export function encryptApiKey(plainText: string, masterPasscode?: string): string {
  if (!plainText) return '';
  const key = getMasterKey(masterPasscode);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    iv: iv.toString('hex'),
    encryptedData: encrypted,
    tag: tag.toString('hex'),
  });
}

export function decryptApiKey(cipherJson: string, masterPasscode?: string): string {
  if (!cipherJson) return '';
  try {
    const parsed = JSON.parse(cipherJson) as EncryptedPayload;
    if (!parsed.iv || !parsed.encryptedData || !parsed.tag) {
      // Fallback if stored in plain text
      return cipherJson;
    }
    const key = getMasterKey(masterPasscode);
    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      key,
      Buffer.from(parsed.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'hex'));
    let decrypted = decipher.update(parsed.encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    // If decryption fails or not JSON, return original string as fallback
    return cipherJson;
  }
}
