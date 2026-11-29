import os from 'node:os';

export interface LocalLanAddress {
  interfaceName: string;
  address: string;
  cidr: string | null;
  mac: string;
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
