import type { PurchaseEntry, Sale } from '../types/pos';

export function getSaleAppliedPayment(
  sale: Pick<Sale, 'total' | 'amountTendered'>
): number {
  const total = Number.isFinite(sale.total) ? Math.max(0, sale.total) : 0;
  const tendered = Number.isFinite(sale.amountTendered)
    ? Math.max(0, sale.amountTendered)
    : 0;
  return Math.min(total, tendered);
}

export function getSaleBalanceDue(
  sale: Pick<Sale, 'total' | 'amountTendered' | 'returnedTotal' | 'cashbookSettledAmount'>
): number {
  const total = Number.isFinite(sale.total) ? Math.max(0, sale.total) : 0;
  const returned = Number.isFinite(sale.returnedTotal)
    ? Math.max(0, sale.returnedTotal ?? 0)
    : 0;
  const settled = Number.isFinite(sale.cashbookSettledAmount)
    ? Math.max(0, sale.cashbookSettledAmount ?? 0)
    : 0;
  return Math.max(
    0,
    Number((total - getSaleAppliedPayment(sale) - returned - settled).toFixed(2))
  );
}

export function getPurchaseEffectivePaid(
  purchase: Pick<PurchaseEntry, 'paidAmount' | 'cashbookSettledAmount'>
): number {
  const direct = Number.isFinite(purchase.paidAmount) ? Math.max(0, purchase.paidAmount) : 0;
  const settled = Number.isFinite(purchase.cashbookSettledAmount)
    ? Math.max(0, purchase.cashbookSettledAmount ?? 0)
    : 0;
  return Number((direct + settled).toFixed(2));
}

export function getPurchaseEffectiveBalanceDue(
  purchase: Pick<PurchaseEntry, 'total' | 'paidAmount' | 'cashbookSettledAmount'>,
  returnedTotal = 0
): number {
  const total = Number.isFinite(purchase.total) ? Math.max(0, purchase.total) : 0;
  const ret = Number.isFinite(returnedTotal) ? Math.max(0, returnedTotal) : 0;
  return Math.max(
    0,
    Number((total - getPurchaseEffectivePaid(purchase) - ret).toFixed(2))
  );
}

export function getPurchaseEffectiveStatus(
  purchase: Pick<PurchaseEntry, 'total' | 'paidAmount' | 'cashbookSettledAmount' | 'paymentStatus'>,
  returnedTotal = 0
): 'PAID' | 'PARTIAL' | 'PENDING' {
  const paid = getPurchaseEffectivePaid(purchase);
  const due = getPurchaseEffectiveBalanceDue(purchase, returnedTotal);
  if (due <= 0.005) return 'PAID';
  if (paid > 0.005) return 'PARTIAL';
  return 'PENDING';
}

export function allocatePaymentAcrossServices(amount: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const amountCents = Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100)) : 0;
  const weightsCents = weights.map((weight) =>
    Number.isFinite(weight) ? Math.max(0, Math.round(weight * 100)) : 0
  );
  const totalWeightCents = weightsCents.reduce((sum, weight) => sum + weight, 0);
  if (totalWeightCents === 0) {
    const eachAmount = Math.floor(amountCents / weights.length);
    const remainingCents = amountCents % weights.length;
    return weights.map((_, index) => (eachAmount + (index < remainingCents ? 1 : 0)) / 100);
  }

  const allocations = weightsCents.map((weight, index) => {
    const exactCents = (amountCents * weight) / totalWeightCents;
    return { index, cents: Math.floor(exactCents), fraction: exactCents % 1 };
  });
  const remainingCents = amountCents - allocations.reduce((sum, item) => sum + item.cents, 0);
  const remainderOrder = [...allocations].sort((left, right) =>
    right.fraction - left.fraction || left.index - right.index
  );
  for (let index = 0; index < remainingCents; index += 1) {
    allocations[remainderOrder[index % remainderOrder.length].index].cents += 1;
  }
  return allocations
    .sort((left, right) => left.index - right.index)
    .map((item) => item.cents / 100);
}
