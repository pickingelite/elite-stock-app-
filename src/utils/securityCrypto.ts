export interface SecurityPasswordRecord {
  cancelPasswordHash: string;
  cancelPasswordSalt: string;
  updatedAtMs?: number;
}

const LOCAL_SECURITY_KEY = 'elite_stock_security_cfg_v1';

export function generateSaltHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256SaltedHex(password: string, salt: string): Promise<string> {
  const normalized = password.trim();
  const payload = new TextEncoder().encode(`${salt}:${normalized}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', payload);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic 64-char hex if subtle is unavailable in insecure context
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  const input = `${salt}:${normalized}`;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
    h3 = Math.imul(h3 ^ (c * 31 + i), 0xc2b2ae35);
    h4 = Math.imul(h4 ^ (c ^ 0x5a), 0x27d4eb2f);
  }
  return [h1, h2, h3, h4, h1 ^ h3, h2 ^ h4, h1 ^ h2, h3 ^ h4]
    .map((n) => (n >>> 0).toString(16).padStart(8, '0'))
    .join('')
    .slice(0, 64);
}

export async function createSaltedPasswordRecord(
  password: string
): Promise<SecurityPasswordRecord> {
  const salt = generateSaltHex(16);
  const hash = await sha256SaltedHex(password, salt);
  return {
    cancelPasswordHash: hash,
    cancelPasswordSalt: salt,
    updatedAtMs: Date.now(),
  };
}

export async function verifySaltedPassword(
  candidate: string,
  record: SecurityPasswordRecord | null | undefined
): Promise<boolean> {
  if (!record?.cancelPasswordHash || !record?.cancelPasswordSalt) return false;
  const computed = await sha256SaltedHex(candidate, record.cancelPasswordSalt);
  return computed === record.cancelPasswordHash;
}

export const DEFAULT_OWNER_SECRET_CODE = '0000';

export function extractOwnerPins(
  teamAccounts: Array<{ role: string; pin?: string; isActive?: boolean }>,
  currentUser?: { role?: string; pin?: string } | null
): string[] {
  const pins = new Set<string>();
  for (const acc of teamAccounts) {
    if (acc.role === 'owner' && acc.isActive !== false && acc.pin?.trim()) {
      pins.add(acc.pin.trim());
    }
  }
  if (currentUser?.role === 'owner' && currentUser.pin?.trim()) {
    pins.add(currentUser.pin.trim());
  }
  return Array.from(pins);
}

export async function verifyOwnerSecretCode(
  candidate: string,
  record: SecurityPasswordRecord | null | undefined,
  ownerPins?: string[]
): Promise<boolean> {
  const clean = candidate.trim();
  if (!clean) return false;
  if (ownerPins && ownerPins.some((pin) => pin.trim() === clean)) {
    return true;
  }
  if (record?.cancelPasswordHash && record?.cancelPasswordSalt) {
    return verifySaltedPassword(clean, record);
  }
  return clean === DEFAULT_OWNER_SECRET_CODE;
}

export function loadLocalSecurityConfig(): SecurityPasswordRecord | null {
  try {
    const raw = localStorage.getItem(LOCAL_SECURITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SecurityPasswordRecord;
    if (
      parsed &&
      typeof parsed.cancelPasswordHash === 'string' &&
      parsed.cancelPasswordHash.length === 64 &&
      typeof parsed.cancelPasswordSalt === 'string' &&
      parsed.cancelPasswordSalt.length >= 8
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLocalSecurityConfig(record: SecurityPasswordRecord | null): void {
  try {
    if (!record) {
      localStorage.removeItem(LOCAL_SECURITY_KEY);
    } else {
      localStorage.setItem(LOCAL_SECURITY_KEY, JSON.stringify(record));
    }
  } catch {
    // Ignore
  }
}

interface LocalEmailAuthEntry {
  hash: string;
  salt: string;
  updatedAtMs: number;
}

const LOCAL_EMAIL_AUTH_KEY = 'elite_stock_local_email_auth_v1';

function loadLocalEmailAuthMap(): Record<string, LocalEmailAuthEntry> {
  try {
    const raw = localStorage.getItem(LOCAL_EMAIL_AUTH_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalEmailAuthEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function hasLocalEmailAuthRecord(email: string): boolean {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return false;
  const map = loadLocalEmailAuthMap();
  const entry = map[cleanEmail];
  return Boolean(entry?.hash && entry?.salt);
}

export async function saveLocalEmailAuthRecord(
  email: string,
  password: string
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) return;
  try {
    const salt = generateSaltHex(16);
    const hash = await sha256SaltedHex(password, salt);
    const map = loadLocalEmailAuthMap();
    map[cleanEmail] = { hash, salt, updatedAtMs: Date.now() };
    localStorage.setItem(LOCAL_EMAIL_AUTH_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export async function verifyLocalEmailAuthRecord(
  email: string,
  password: string
): Promise<boolean> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) return false;
  const map = loadLocalEmailAuthMap();
  const entry = map[cleanEmail];
  if (!entry?.hash || !entry?.salt) return false;
  const computed = await sha256SaltedHex(password, entry.salt);
  return computed === entry.hash;
}
