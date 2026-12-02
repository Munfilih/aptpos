import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WINDOWS_IDENTITY_KEY = 'HKCU\\Software\\aptPOS';
const WINDOWS_INSTALLATION_ID_VALUE = 'InstallationId';
const WINDOWS_SYSTEM_CODE_VALUE = 'SystemCode';
const IDENTITY_FILE_NAME = 'installation-identity.json';
const SYSTEM_CODE_FILE_NAME = 'system-code.txt';
const NUMERIC_SYSTEM_CODE_PATTERN = /^\d{12}$/;
const LEGACY_SYSTEM_CODE_PATTERN = /^(?:\d{10}|APT(?:-[A-Z0-9]{4}){5})$/;

export interface LocalSystemIdentity {
  installationId: string;
  systemCode: string;
  preferPersistedSystemCode: boolean;
  needsMigration: boolean;
}

function isValidInstallationId(value: string): boolean {
  return /^[0-9A-F]{8}-[0-9A-F]{4}-[1-8][0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/i.test(value);
}

export function createSystemCodeFromInstallationId(installationId: string): string {
  if (!isValidInstallationId(installationId)) {
    throw new Error('The saved aptPOS installation ID is invalid.');
  }
  const hash = createHash('sha256')
    .update('aptPOS-system-code-v2:')
    .update(installationId.toUpperCase())
    .digest('hex');
  return (BigInt(`0x${hash}`) % 1_000_000_000_000n).toString().padStart(12, '0');
}

function normalizeIdentity(value: unknown): LocalSystemIdentity {
  if (typeof value !== 'object' || value === null) {
    throw new Error('The saved aptPOS installation identity is invalid.');
  }
  const record = value as Record<string, unknown>;
  const installationId =
    typeof record.installationId === 'string' ? record.installationId.trim().toUpperCase() : '';
  const savedCode =
    typeof record.systemCode === 'string' ? record.systemCode.trim().toUpperCase() : '';
  if (!isValidInstallationId(installationId)) {
    throw new Error('The saved aptPOS installation ID is invalid.');
  }
  const isNumericSystemCode = NUMERIC_SYSTEM_CODE_PATTERN.test(savedCode);
  const systemCode = isNumericSystemCode
    ? savedCode
    : LEGACY_SYSTEM_CODE_PATTERN.test(savedCode)
      ? createSystemCodeFromInstallationId(installationId)
      : '';
  if (!systemCode) throw new Error('The saved aptPOS System Code is invalid.');
  return {
    installationId,
    systemCode,
    preferPersistedSystemCode: true,
    needsMigration: !isNumericSystemCode,
  };
}

function readWindowsRegistryValue(valueName: string): string | null {
  let output: string;
  try {
    output = execFileSync(
      'reg.exe',
      ['query', WINDOWS_IDENTITY_KEY, '/v', valueName],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
    );
  } catch (error) {
    const status = (error as NodeJS.ErrnoException & { status?: number }).status;
    if (status === 1) return null;
    const detail = error instanceof Error ? ` ${error.message}` : ` ${String(error)}`;
    throw new Error(`Could not read the aptPOS installation identity from the Windows Registry.${detail}`);
  }
  const line = output.split(/\r?\n/).find((entry) =>
    new RegExp(`^\\s*${valueName}\\s+REG_SZ\\s+`, 'i').test(entry)
  );
  const match = line?.match(
    new RegExp(`^\\s*${valueName}\\s+REG_SZ\\s+(.+?)\\s*$`, 'i')
  );
  if (!match) throw new Error(`The aptPOS ${valueName} value is missing from the Windows Registry.`);
  return match[1];
}

function readWindowsSystemIdentity(): LocalSystemIdentity | null {
  const installationId = readWindowsRegistryValue(WINDOWS_INSTALLATION_ID_VALUE);
  const systemCode = readWindowsRegistryValue(WINDOWS_SYSTEM_CODE_VALUE);
  if (installationId === null && systemCode === null) return null;
  if (installationId === null || systemCode === null) {
    throw new Error('The aptPOS installation identity is incomplete in the Windows Registry.');
  }
  return normalizeIdentity({ installationId, systemCode });
}

function readPersistentIdentity(userDataDir: string): LocalSystemIdentity | null {
  if (process.platform === 'win32') return readWindowsSystemIdentity();
  try {
    return normalizeIdentity(
      JSON.parse(fs.readFileSync(path.join(userDataDir, IDENTITY_FILE_NAME), 'utf8'))
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function writePersistentIdentity(userDataDir: string, identity: LocalSystemIdentity): void {
  const values = {
    installationId: identity.installationId,
    systemCode: identity.systemCode,
  };
  if (process.platform === 'win32') {
    for (const [valueName, value] of [
      [WINDOWS_INSTALLATION_ID_VALUE, values.installationId],
      [WINDOWS_SYSTEM_CODE_VALUE, values.systemCode],
    ]) {
      execFileSync(
        'reg.exe',
        ['add', WINDOWS_IDENTITY_KEY, '/v', valueName, '/t', 'REG_SZ', '/d', value, '/f'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
      );
    }
    return;
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(path.join(userDataDir, IDENTITY_FILE_NAME), JSON.stringify(values), 'utf8');
}

function readCachedNumericSystemCode(userDataDir: string): string | null {
  try {
    const code = fs.readFileSync(path.join(userDataDir, SYSTEM_CODE_FILE_NAME), 'utf8')
      .trim()
      .toUpperCase();
    return NUMERIC_SYSTEM_CODE_PATTERN.test(code) ? code : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function saveLocalSystemCode(
  userDataDir: string,
  code: string,
  installationId: string
): void {
  const systemCode = code.trim();
  if (!NUMERIC_SYSTEM_CODE_PATTERN.test(systemCode) || !isValidInstallationId(installationId)) {
    throw new Error('Cannot save an invalid aptPOS installation identity.');
  }
  const identity = {
    installationId: installationId.toUpperCase(),
    systemCode,
    preferPersistedSystemCode: true,
    needsMigration: false,
  };
  writePersistentIdentity(userDataDir, identity);
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(path.join(userDataDir, SYSTEM_CODE_FILE_NAME), systemCode, 'utf8');
}

export function readOrCreateLocalSystemIdentity(userDataDir: string): LocalSystemIdentity {
  const stored = readPersistentIdentity(userDataDir);
  if (stored) {
    if (
      stored.needsMigration ||
      readCachedNumericSystemCode(userDataDir) !== stored.systemCode
    ) {
      saveLocalSystemCode(userDataDir, stored.systemCode, stored.installationId);
    }
    return stored;
  }

  const installationId = randomUUID().toUpperCase();
  const systemCode =
    readCachedNumericSystemCode(userDataDir) || createSystemCodeFromInstallationId(installationId);
  saveLocalSystemCode(userDataDir, systemCode, installationId);
  return {
    installationId,
    systemCode,
    preferPersistedSystemCode: true,
    needsMigration: false,
  };
}

