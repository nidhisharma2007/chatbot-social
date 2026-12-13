import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';

export type ManagedKeyProviderId = 'gemini_custom' | 'openrouter' | 'groq' | 'cerebras';
export type BuiltInAiProviderId = 'gemini_default' | ManagedKeyProviderId;
export type CustomAiProviderId = `custom_${string}`;
export type AiProviderId = BuiltInAiProviderId | CustomAiProviderId;
export type CustomProviderApiFormat = 'openai_compatible' | 'gemini';

export interface StoredKeyRecord {
  iv: string;
  tag: string;
  ciphertext: string;
  masked: string;
  updatedAt: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
}

export interface CustomProviderRecord {
  id: CustomAiProviderId;
  name: string;
  apiFormat: CustomProviderApiFormat;
  baseUrl: string;
  defaultModelId: string;
  supportsVision: boolean;
  requiresKey: boolean;
  keyRecord?: StoredKeyRecord;
  createdAt: string;
  updatedAt: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
}

interface VaultDiskData {
  keys: Partial<Record<ManagedKeyProviderId, StoredKeyRecord>>;
  customProviders: Record<string, CustomProviderRecord>;
}

const PRIMARY_VAULT_DIR = path.resolve(process.cwd(), '.bloom-vault');
const FALLBACK_VAULT_DIR = path.join(os.tmpdir(), 'bloom-vault');

let resolvedVaultDir: string | null = null;
let diskPersistenceAvailable = true;
let cachedMasterKey: Buffer | null = null;
let memoryVault: VaultDiskData | null = null;

export function getServerGeminiKey(): string {
  return (
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    ''
  );
}

function getVaultPaths(): { dir: string; file: string; keyFile: string } | null {
  if (!diskPersistenceAvailable) return null;
  if (resolvedVaultDir) {
    return {
      dir: resolvedVaultDir,
      file: path.join(resolvedVaultDir, 'keys.enc.json'),
      keyFile: path.join(resolvedVaultDir, '.vault.key'),
    };
  }

  for (const candidate of [PRIMARY_VAULT_DIR, FALLBACK_VAULT_DIR]) {
    try {
      if (!fs.existsSync(candidate)) {
        fs.mkdirSync(candidate, { recursive: true, mode: 0o700 });
      }
      fs.accessSync(candidate, fs.constants.R_OK | fs.constants.W_OK);
      resolvedVaultDir = candidate;
      return {
        dir: candidate,
        file: path.join(candidate, 'keys.enc.json'),
        keyFile: path.join(candidate, '.vault.key'),
      };
    } catch {
      // Try next writable directory
    }
  }

  diskPersistenceAvailable = false;
  return null;
}

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;

  const envSecret = process.env.BLOOM_VAULT_SECRET?.trim();
  if (envSecret) {
    cachedMasterKey = crypto.createHash('sha256').update(envSecret).digest();
    return cachedMasterKey;
  }

  const paths = getVaultPaths();
  if (paths) {
    try {
      if (fs.existsSync(paths.keyFile)) {
        const rawHex = fs.readFileSync(paths.keyFile, 'utf8').trim();
        if (/^[0-9a-f]{64}$/i.test(rawHex)) {
          cachedMasterKey = Buffer.from(rawHex, 'hex');
          return cachedMasterKey;
        }
      }
      const fresh = crypto.randomBytes(32);
      fs.writeFileSync(paths.keyFile, fresh.toString('hex'), { mode: 0o600 });
      cachedMasterKey = fresh;
      return cachedMasterKey;
    } catch {
      // Fall back to in-memory ephemeral key if filesystem write fails
    }
  }

  cachedMasterKey = crypto.randomBytes(32);
  return cachedMasterKey;
}

function isValidKeyRecord(rec: unknown): rec is StoredKeyRecord {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return false;
  const r = rec as Record<string, unknown>;
  return (
    typeof r.iv === 'string' &&
    typeof r.tag === 'string' &&
    typeof r.ciphertext === 'string' &&
    typeof r.masked === 'string'
  );
}

function isValidCustomProviderRecord(rec: unknown): rec is CustomProviderRecord {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return false;
  const r = rec as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.startsWith('custom_') &&
    typeof r.name === 'string' &&
    (r.apiFormat === 'openai_compatible' || r.apiFormat === 'gemini') &&
    typeof r.baseUrl === 'string' &&
    typeof r.defaultModelId === 'string' &&
    (r.keyRecord === undefined || isValidKeyRecord(r.keyRecord))
  );
}

function readVault(): VaultDiskData {
  if (memoryVault) return memoryVault;
  try {
    const paths = getVaultPaths();
    if (!paths || !fs.existsSync(paths.file)) {
      memoryVault = { keys: {}, customProviders: {} };
      return memoryVault;
    }
    const raw = fs.readFileSync(paths.file, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    const cleanKeys: Partial<Record<ManagedKeyProviderId, StoredKeyRecord>> = {};
    const cleanCustom: Record<string, CustomProviderRecord> = {};

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      if (obj.keys && typeof obj.keys === 'object' && !Array.isArray(obj.keys)) {
        for (const [k, v] of Object.entries(obj.keys as Record<string, unknown>)) {
          if (isBuiltInManagedKeyProvider(k) && isValidKeyRecord(v)) {
            cleanKeys[k] = v;
          }
        }
      }
      if (
        obj.customProviders &&
        typeof obj.customProviders === 'object' &&
        !Array.isArray(obj.customProviders)
      ) {
        for (const [k, v] of Object.entries(obj.customProviders as Record<string, unknown>)) {
          if (k.startsWith('custom_') && isValidCustomProviderRecord(v)) {
            cleanCustom[k] = v;
          }
        }
      }
    }

    memoryVault = { keys: cleanKeys, customProviders: cleanCustom };
    return memoryVault;
  } catch {
    memoryVault = { keys: {}, customProviders: {} };
    return memoryVault;
  }
}

function writeVault(data: VaultDiskData): void {
  memoryVault = data;
  const paths = getVaultPaths();
  if (!paths) return;
  try {
    const tmpFile = `${paths.file}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmpFile, paths.file);
  } catch (err) {
    console.warn(
      'BLOOM vault disk persistence unavailable, keeping encrypted keys in server memory:',
      err instanceof Error ? err.message : 'write failed'
    );
  }
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  const prefix = trimmed.slice(0, 4);
  const suffix = trimmed.slice(-4);
  return `${prefix}••••${suffix}`;
}

function encryptSecret(plaintext: string): { iv: string; tag: string; ciphertext: string } {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

function decryptSecret(record: StoredKeyRecord): string {
  const key = getMasterKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(record.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(record.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function isBuiltInManagedKeyProvider(id: string): id is ManagedKeyProviderId {
  return id === 'gemini_custom' || id === 'openrouter' || id === 'groq' || id === 'cerebras';
}

export function isCustomProviderId(id: string): id is CustomAiProviderId {
  return typeof id === 'string' && /^custom_[a-z0-9_-]{3,64}$/i.test(id);
}

export function isManagedKeyProvider(id: string): id is ManagedKeyProviderId | CustomAiProviderId {
  return isBuiltInManagedKeyProvider(id) || isCustomProviderId(id);
}

export function validateCustomBaseUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Please enter an API Base URL (for example, https://api.openai.com/v1).');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('API Base URL must be a valid URL starting with https:// (or http://localhost).');
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalhost = host === 'localhost' || host === '127.0.0.1';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
    throw new Error('Remote API Base URLs must use https:// (http:// is allowed only for localhost).');
  }

  if (parsed.username || parsed.password) {
    throw new Error('API Base URL must not embed credentials.');
  }

  // Block cloud metadata & private LAN IPs (SSRF protection)
  if (!isLocalhost) {
    const ipType = net.isIP(host);
    if (ipType === 4) {
      const octets = host.split('.').map(Number);
      if (
        octets[0] === 0 ||
        octets[0] === 10 ||
        octets[0] === 127 ||
        (octets[0] === 169 && octets[1] === 254) ||
        (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
        (octets[0] === 192 && octets[1] === 168)
      ) {
        throw new Error('Private or metadata IP addresses are not permitted as an API Base URL.');
      }
    } else if (ipType === 6) {
      const lower = host.toLowerCase();
      if (lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
        throw new Error('Private or link-local IPv6 addresses are not permitted as an API Base URL.');
      }
    } else if (host === 'metadata.google.internal' || host.endsWith('.internal')) {
      throw new Error('Internal metadata hostnames are not permitted.');
    }
  }

  // Normalize trailing slashes and accidental /chat/completions suffix
  let normalized = parsed.toString().replace(/\/+$/, '');
  normalized = normalized.replace(/\/chat\/completions$/i, '');
  return normalized;
}

export function isLocalhostEndpoint(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

export function saveProviderKey(
  providerId: ManagedKeyProviderId | CustomAiProviderId,
  rawKey: string,
  testStatus?: { ok: boolean; message: string }
): { maskedKey: string; updatedAt: string } {
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length < 4) {
    throw new Error('API key appears too short or empty (minimum 4 characters).');
  }
  const encrypted = encryptSecret(trimmed);
  const updatedAt = new Date().toISOString();
  const vault = readVault();

  const record: StoredKeyRecord = {
    ...encrypted,
    masked: maskApiKey(trimmed),
    updatedAt,
    ...(testStatus
      ? {
          lastTestedAt: updatedAt,
          lastTestOk: testStatus.ok,
          lastTestMessage: redactSecrets(testStatus.message, [trimmed]),
        }
      : {}),
  };

  if (isCustomProviderId(providerId)) {
    const existing = vault.customProviders[providerId];
    if (!existing) {
      throw new Error('Custom AI provider record not found.');
    }
    vault.customProviders[providerId] = {
      ...existing,
      requiresKey: true,
      keyRecord: record,
      updatedAt,
      ...(testStatus
        ? {
            lastTestedAt: updatedAt,
            lastTestOk: testStatus.ok,
            lastTestMessage: redactSecrets(testStatus.message, [trimmed]),
          }
        : {}),
    };
  } else {
    vault.keys[providerId] = record;
  }

  writeVault(vault);
  return { maskedKey: maskApiKey(trimmed), updatedAt };
}

export function updateProviderTestResult(
  providerId: ManagedKeyProviderId | CustomAiProviderId,
  ok: boolean,
  message: string
): void {
  const vault = readVault();
  const now = new Date().toISOString();
  const cleanMsg = redactSecrets(message);

  if (isCustomProviderId(providerId)) {
    const existing = vault.customProviders[providerId];
    if (!existing) return;
    vault.customProviders[providerId] = {
      ...existing,
      lastTestedAt: now,
      lastTestOk: ok,
      lastTestMessage: cleanMsg,
      ...(existing.keyRecord
        ? {
            keyRecord: {
              ...existing.keyRecord,
              lastTestedAt: now,
              lastTestOk: ok,
              lastTestMessage: cleanMsg,
            },
          }
        : {}),
    };
    writeVault(vault);
    return;
  }

  const existing = vault.keys[providerId];
  if (!existing) return;
  vault.keys[providerId] = {
    ...existing,
    lastTestedAt: now,
    lastTestOk: ok,
    lastTestMessage: cleanMsg,
  };
  writeVault(vault);
}

export function getProviderKey(providerId: ManagedKeyProviderId | CustomAiProviderId): string | null {
  const vault = readVault();
  const record = isCustomProviderId(providerId)
    ? vault.customProviders[providerId]?.keyRecord
    : vault.keys[providerId];
  if (!record) return null;
  try {
    return decryptSecret(record);
  } catch {
    return null;
  }
}

export function removeProviderKey(providerId: ManagedKeyProviderId | CustomAiProviderId): boolean {
  const vault = readVault();
  if (isCustomProviderId(providerId)) {
    const existing = vault.customProviders[providerId];
    if (!existing || !existing.keyRecord) return false;
    delete existing.keyRecord;
    existing.updatedAt = new Date().toISOString();
    existing.lastTestOk = undefined;
    existing.lastTestMessage = undefined;
    writeVault(vault);
    return true;
  }
  if (!vault.keys[providerId]) return false;
  delete vault.keys[providerId];
  writeVault(vault);
  return true;
}

export function getProviderVaultMeta(providerId: ManagedKeyProviderId | CustomAiProviderId): {
  configured: boolean;
  maskedKey: string;
  updatedAt?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
} {
  const vault = readVault();
  if (isCustomProviderId(providerId)) {
    const custom = vault.customProviders[providerId];
    if (!custom) return { configured: false, maskedKey: '' };
    const rec = custom.keyRecord;
    return {
      configured: custom.requiresKey ? Boolean(rec) : true,
      maskedKey: rec ? rec.masked : custom.requiresKey ? '' : 'Local (No Key)',
      updatedAt: custom.updatedAt,
      lastTestedAt: custom.lastTestedAt ?? rec?.lastTestedAt,
      lastTestOk: custom.lastTestOk ?? rec?.lastTestOk,
      lastTestMessage: custom.lastTestMessage ?? rec?.lastTestMessage,
    };
  }

  const rec = vault.keys[providerId];
  if (!rec) {
    return { configured: false, maskedKey: '' };
  }
  return {
    configured: true,
    maskedKey: rec.masked,
    updatedAt: rec.updatedAt,
    lastTestedAt: rec.lastTestedAt,
    lastTestOk: rec.lastTestOk,
    lastTestMessage: rec.lastTestMessage,
  };
}

export function listCustomProviders(): CustomProviderRecord[] {
  const vault = readVault();
  return Object.values(vault.customProviders);
}

export function getCustomProvider(providerId: string): CustomProviderRecord | null {
  if (!isCustomProviderId(providerId)) return null;
  const vault = readVault();
  return vault.customProviders[providerId] || null;
}

export function upsertCustomProvider(input: {
  id?: string;
  name: string;
  apiFormat: CustomProviderApiFormat;
  baseUrl: string;
  defaultModelId: string;
  supportsVision?: boolean;
  requiresKey?: boolean;
  apiKey?: string;
  testStatus?: { ok: boolean; message: string };
}): CustomProviderRecord {
  const vault = readVault();
  const cleanName = String(input.name || '').trim().slice(0, 60);
  if (!cleanName) {
    throw new Error('Please enter a provider name.');
  }

  const cleanModel = String(input.defaultModelId || '').trim().slice(0, 140);
  if (!cleanModel) {
    throw new Error('Please enter a Model ID.');
  }

  const cleanBaseUrl =
    input.apiFormat === 'gemini' && !String(input.baseUrl || '').trim()
      ? 'https://generativelanguage.googleapis.com'
      : validateCustomBaseUrl(input.baseUrl);

  const requiresKey = input.requiresKey !== false || !isLocalhostEndpoint(cleanBaseUrl);
  const now = new Date().toISOString();

  let targetId: CustomAiProviderId;
  if (input.id && isCustomProviderId(input.id) && vault.customProviders[input.id]) {
    targetId = input.id;
  } else {
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'provider';
    targetId = `custom_${slug}_${crypto.randomBytes(3).toString('hex')}`;
  }

  const existing = vault.customProviders[targetId];
  let keyRecord = existing?.keyRecord;
  const extraSecrets: string[] = [];

  if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    const trimmedKey = input.apiKey.trim();
    if (trimmedKey.length < 4) {
      throw new Error('API key appears too short (minimum 4 characters).');
    }
    extraSecrets.push(trimmedKey);
    keyRecord = {
      ...encryptSecret(trimmedKey),
      masked: maskApiKey(trimmedKey),
      updatedAt: now,
    };
  } else if (requiresKey && !keyRecord) {
    throw new Error('Please enter an API key for this provider.');
  }

  const nextRecord: CustomProviderRecord = {
    id: targetId,
    name: cleanName,
    apiFormat: input.apiFormat === 'gemini' ? 'gemini' : 'openai_compatible',
    baseUrl: cleanBaseUrl,
    defaultModelId: cleanModel,
    supportsVision: Boolean(input.supportsVision),
    requiresKey,
    ...(keyRecord ? { keyRecord } : {}),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    ...(input.testStatus
      ? {
          lastTestedAt: now,
          lastTestOk: input.testStatus.ok,
          lastTestMessage: redactSecrets(input.testStatus.message, extraSecrets),
        }
      : {
          lastTestedAt: existing?.lastTestedAt,
          lastTestOk: existing?.lastTestOk,
          lastTestMessage: existing?.lastTestMessage,
        }),
  };

  vault.customProviders[targetId] = nextRecord;
  writeVault(vault);
  return nextRecord;
}

export function removeCustomProvider(providerId: CustomAiProviderId): boolean {
  const vault = readVault();
  if (!vault.customProviders[providerId]) return false;
  delete vault.customProviders[providerId];
  writeVault(vault);
  return true;
}

export function redactSecrets(input: string, extraKeys: string[] = []): string {
  let out = String(input || '');
  const secretsToRedact = new Set<string>(extraKeys.filter((k) => k && k.length >= 4));

  for (const envKey of [process.env.GEMINI_API_KEY, process.env.API_KEY, process.env.GOOGLE_API_KEY]) {
    if (envKey && envKey.trim().length >= 4) {
      secretsToRedact.add(envKey.trim());
    }
  }

  const vault = readVault();
  for (const pid of Object.keys(vault.keys) as ManagedKeyProviderId[]) {
    const rec = vault.keys[pid];
    if (rec) {
      try {
        const plain = decryptSecret(rec);
        if (plain && plain.length >= 4) secretsToRedact.add(plain);
      } catch {
        // Ignore decrypt error during redaction
      }
    }
  }

  for (const custom of Object.values(vault.customProviders)) {
    if (custom.keyRecord) {
      try {
        const plain = decryptSecret(custom.keyRecord);
        if (plain && plain.length >= 4) secretsToRedact.add(plain);
      } catch {
        // Ignore decrypt error during redaction
      }
    }
  }

  for (const secret of secretsToRedact) {
    if (out.includes(secret)) {
      out = out.split(secret).join('[REDACTED_KEY]');
    }
  }

  // Redact common API key token patterns if echoed by upstream errors
  out = out
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_GEMINI_KEY]')
    .replace(/\bsk-or-v1-[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_OPENROUTER_KEY]')
    .replace(/\bgsk_[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_GROQ_KEY]')
    .replace(/\bcsk-[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_CEREBRAS_KEY]')
    .replace(/\bsk-[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z._-]{8,}/gi, 'Bearer [REDACTED]');

  return out;
}
