import type { CashbookEntry, CashbookOpeningBalance } from '../types/pos';

export type CashbookAccountKind = 'CASH' | 'BANK';

export interface CashbookAccountImpacts {
  CASH: number;
  BANK: number;
}

export function isCardTerminalPayment(value?: string | null): boolean {
  const normalized = value?.trim().toUpperCase() || '';
  if (!normalized) return false;
  return (
    normalized.includes('CARD') ||
    normalized.includes('MADA') ||
    normalized.includes('VISA') ||
    normalized.includes('MASTER') ||
    normalized.includes('POS') ||
    normalized.includes('GCC')
  );
}

export function getPaymentAccountKind(
  value?: string | null,
  bankAccountNames?: readonly string[]
): CashbookAccountKind | null {
  const normalized = value?.trim().toUpperCase() || '';
  if (!normalized) return null;
  if (normalized.includes('CASH')) return 'CASH';
  if (normalized.includes('BANK') || normalized.includes('TRANSFER')) {
    return 'BANK';
  }
  if (
    bankAccountNames?.some((name) => name.trim().toUpperCase() === normalized)
  ) {
    return 'BANK';
  }
  return null;
}

type CashbookEntryAccountingFields = Pick<
  CashbookEntry,
  'direction' | 'paymentType' | 'accountName' | 'category' | 'amount'
>;

export function getCashbookAccountImpacts(
  entry: CashbookEntryAccountingFields,
  bankAccountNames?: readonly string[]
): CashbookAccountImpacts {
  const impacts: CashbookAccountImpacts = { CASH: 0, BANK: 0 };
  const paymentType = getPaymentAccountKind(entry.paymentType, bankAccountNames);
  const rawAccount = (entry.accountName || entry.category || '').trim();
  const accountName = rawAccount.toUpperCase();
  const accountKind =
    accountName === 'CASH'
      ? 'CASH'
      : accountName === 'BANK' ||
          accountName.includes('BANK') ||
          bankAccountNames?.some((name) => name.trim().toUpperCase() === accountName)
        ? 'BANK'
        : null;
  const signedAmount = (entry.direction === 'IN' ? 1 : -1) * entry.amount;

  if (paymentType && accountKind && paymentType !== accountKind) {
    impacts[paymentType] += signedAmount;
    impacts[accountKind] -= signedAmount;
  } else if (paymentType) {
    impacts[paymentType] += signedAmount;
  } else if (accountKind) {
    impacts[accountKind] += signedAmount;
  }

  return impacts;
}

export function isCashbookOpeningBalanceInitial(
  openingBalance: CashbookOpeningBalance | null,
  _cashActivityDates: string[]
): boolean {
  return Boolean(openingBalance);
}
