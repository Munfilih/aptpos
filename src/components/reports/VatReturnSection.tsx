import React, { useMemo } from 'react';
import type { PurchaseEntry, Sale, SalesReturnVoucher } from '../../types/pos';

export interface VatReturnSummary {
  standardSalesAmount: number;
  standardSalesVat: number;
  zeroRatedSalesAmount: number;
  salesReturnsAmount: number;
  salesReturnsVat: number;
  netOutputBase: number;
  netOutputVat: number;
  standardPurchasesAmount: number;
  standardPurchasesVat: number;
  zeroRatedPurchasesAmount: number;
  netInputBase: number;
  netInputVat: number;
  netVatDue: number;
}

/**
 * Computes ZATCA-aligned Output VAT, Input VAT, and Net VAT Due for a period.
 */
export function computeVatReturnSummary(
  completedSales: Sale[],
  returns: SalesReturnVoucher[],
  purchases: PurchaseEntry[]
): VatReturnSummary {
  let standardSalesAmount = 0;
  let standardSalesVat = 0;
  let zeroRatedSalesAmount = 0;

  for (const sale of completedSales) {
    if (sale.taxAmount > 0) {
      standardSalesAmount += Math.max(0, sale.subtotal - sale.discountAmount);
      standardSalesVat += sale.taxAmount;
    } else {
      zeroRatedSalesAmount += Math.max(0, sale.subtotal - sale.discountAmount);
    }
  }

  let salesReturnsAmount = 0;
  let salesReturnsVat = 0;
  for (const voucher of returns) {
    salesReturnsVat += voucher.taxRefundAmount;
    salesReturnsAmount += Math.max(0, voucher.refundAmount - voucher.taxRefundAmount);
  }

  let standardPurchasesAmount = 0;
  let standardPurchasesVat = 0;
  let zeroRatedPurchasesAmount = 0;

  for (const purchase of purchases) {
    if (purchase.taxAmount > 0) {
      standardPurchasesAmount += purchase.subtotal;
      standardPurchasesVat += purchase.taxAmount;
    } else {
      zeroRatedPurchasesAmount += purchase.subtotal;
    }
  }

  const netOutputBase = standardSalesAmount + zeroRatedSalesAmount - salesReturnsAmount;
  const netOutputVat = standardSalesVat - salesReturnsVat;
  const netInputBase = standardPurchasesAmount + zeroRatedPurchasesAmount;
  const netInputVat = standardPurchasesVat;
  const netVatDue = netOutputVat - netInputVat;

  return {
    standardSalesAmount,
    standardSalesVat,
    zeroRatedSalesAmount,
    salesReturnsAmount,
    salesReturnsVat,
    netOutputBase,
    netOutputVat,
    standardPurchasesAmount,
    standardPurchasesVat,
    zeroRatedPurchasesAmount,
    netInputBase,
    netInputVat,
    netVatDue,
  };
}

interface VatReturnSectionProps {
  sales: Sale[];
  returns: SalesReturnVoucher[];
  purchases: PurchaseEntry[];
  currency: string;
  isRtl: boolean;
}

export const VatReturnSection: React.FC<VatReturnSectionProps> = ({
  sales,
  returns,
  purchases,
  currency,
  isRtl,
}) => {
  const vat = useMemo(
    () => computeVatReturnSummary(sales, returns, purchases),
    [sales, returns, purchases]
  );

  const fmt = (val: number) => `${currency}${val.toFixed(2)}`;

  return (
    <div className="space-y-4">
      {/* Output VAT (Sales) */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-emerald-50/70 px-4 py-2.5">
          <h2 className="text-xs font-bold text-emerald-950">
            {isRtl ? '1. ضريبة المخرجات (المبيعات)' : '1. Output VAT (Sales & Credit Notes)'}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-2.5">{isRtl ? 'البند' : 'Description'}</th>
                <th className="px-4 py-2.5 text-right">{isRtl ? 'المبلغ الخاضع للضريبة' : 'Taxable Amount (Excl. VAT)'}</th>
                <th className="px-4 py-2.5 text-right">{isRtl ? 'مبلغ الضريبة (VAT)' : 'VAT Amount'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-4 py-2.5 font-medium text-slate-800">
                  {isRtl ? 'المبيعات القياسية الخاضعة للضريبة' : 'Standard-rated Sales'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                  {fmt(vat.standardSalesAmount)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                  {fmt(vat.standardSalesVat)}
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-medium text-slate-800">
                  {isRtl ? 'المبيعات الصفرية / المعفاة' : 'Zero-rated / Exempt Sales'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                  {fmt(vat.zeroRatedSalesAmount)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                  {fmt(0)}
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-medium text-rose-700">
                  {isRtl ? 'ناقص: مرتجعات المبيعات / الإشعارات الدائنة' : 'Less: Sales Returns / Credit Notes'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-700">
                  -{fmt(vat.salesReturnsAmount)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-700">
                  -{fmt(vat.salesReturnsVat)}
                </td>
              </tr>
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
              <tr>
                <td className="px-4 py-2.5">
                  {isRtl ? 'إجمالي ضريبة المخرجات' : 'Total Output VAT'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                  {fmt(vat.netOutputBase)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                  {fmt(vat.netOutputVat)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Input VAT (Purchases) */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-blue-50/70 px-4 py-2.5">
          <h2 className="text-xs font-bold text-blue-950">
            {isRtl ? '2. ضريبة المدخلات (المشتريات)' : '2. Input VAT (Purchases)'}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-2.5">{isRtl ? 'البند' : 'Description'}</th>
                <th className="px-4 py-2.5 text-right">{isRtl ? 'المبلغ (قبل الضريبة)' : 'Amount (Excl. VAT)'}</th>
                <th className="px-4 py-2.5 text-right">{isRtl ? 'ضريبة المدخلات (VAT)' : 'Recoverable VAT'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-4 py-2.5 font-medium text-slate-800">
                  {isRtl ? 'المشتريات القياسية الخاضعة للضريبة' : 'Standard-rated Purchases'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                  {fmt(vat.standardPurchasesAmount)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                  {fmt(vat.standardPurchasesVat)}
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-medium text-slate-800">
                  {isRtl ? 'المشتريات الصفرية / المعفاة' : 'Zero-rated / Exempt Purchases'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                  {fmt(vat.zeroRatedPurchasesAmount)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                  {fmt(0)}
                </td>
              </tr>
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
              <tr>
                <td className="px-4 py-2.5">
                  {isRtl ? 'إجمالي ضريبة المدخلات' : 'Total Input VAT'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                  {fmt(vat.netInputBase)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-blue-700">
                  {fmt(vat.netInputVat)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Net VAT Due */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            {vat.netVatDue >= 0
              ? isRtl
                ? '3. صافي الضريبة المستحقة للدفع'
                : '3. Net VAT Payable (Output VAT − Input VAT)'
              : isRtl
                ? '3. صافي الرصيد الضريبي المسترد'
                : '3. Net VAT Recoverable / Credit'}
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {isRtl
              ? `ضريبة المخرجات (${fmt(vat.netOutputVat)}) − ضريبة المدخلات (${fmt(vat.netInputVat)})`
              : `Output VAT (${fmt(vat.netOutputVat)}) − Input VAT (${fmt(vat.netInputVat)})`}
          </p>
        </div>
        <div
          className={`font-mono text-2xl font-extrabold tabular-nums ${
            vat.netVatDue >= 0 ? 'text-blue-700' : 'text-emerald-700'
          }`}
        >
          {fmt(vat.netVatDue)}
        </div>
      </section>
    </div>
  );
};
