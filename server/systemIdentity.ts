import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createSystemCodeFromInstallationId,
  readOrCreateLocalSystemIdentity,
} from '../electron/installationIdentity';

export interface LocalLanAddress {
  interfaceName: string;
  address: string;
  cidr: string | null;
  mac: string;
}

let cachedPersistentSystemCode: string | null = null;

function resolveDefaultUserDataDir(dataDir: string): string {
  if (process.env.POS_DATA_DIR) {
    return path.dirname(dataDir);
  }
  if (process.platform === 'win32' && process.env.APPDATA) {
    const aptPosDir = path.join(process.env.APPDATA, 'aptPOS');
    const legacyDir = path.join(process.env.APPDATA, 'Counterline POS');
    if (fs.existsSync(aptPosDir) || !fs.existsSync(legacyDir)) {
      return aptPosDir;
    }
    return legacyDir;
  }
  return path.dirname(dataDir);
}

export function createFallbackSystemCode(): string {
  return createSystemCodeFromInstallationId(randomUUID().toUpperCase());
}

export function readPersistentSystemCode(dataDir: string): string {
  if (cachedPersistentSystemCode) return cachedPersistentSystemCode;
  const userDataDir = resolveDefaultUserDataDir(dataDir);
  cachedPersistentSystemCode = readOrCreateLocalSystemIdentity(userDataDir).systemCode;
  return cachedPersistentSystemCode;
}

/**
 * Returns non-internal IPv4 addresses, prioritizing common private LAN ranges.
 */
export function getLocalLanAddresses(): LocalLanAddress[] {
  const interfaces = os.networkInterfaces();
  const addresses: LocalLanAddress[] = [];

  for (const [interfaceName, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue;
      addresses.push({
        interfaceName,
        address: entry.address,
        cidr: entry.cidr ?? null,
        mac: entry.mac,
      });
    }
  }

  const rank = (ip: string): number => {
    if (ip.startsWith('192.168.')) return 0;
    if (ip.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    return 3;
  };

  return addresses.sort(
    (left, right) => rank(left.address) - rank(right.address) ||
      left.interfaceName.localeCompare(right.interfaceName)
  );
}
