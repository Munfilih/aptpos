import React from 'react';
import { CheckCircle2, Info } from 'lucide-react';
import type { FinancialStatementsBundle } from './financialStatements';

interface FinancialStatementsSectionProps {
  activeReport: 'TRIAL_BALANCE' | 'PROFIT_AND_LOSS' | 'BALANCE_SHEET';
  currency: string;
  isRtl: boolean;
  data: FinancialStatementsBundle;
}

const fmt = (currency: string, val: number) =>
  `${val < 0 ? '-' : ''}${currency}${Math.abs(val).toFixed(2)}`;

export const FinancialStatementsSection: React.FC<FinancialStatementsSectionProps> = ({
  activeReport,
  currency,
  isRtl,
  data,
}) => {
  if (activeReport === 'TRIAL_BALANCE') {
    const { rows, totalDebit, totalCredit, isBalanced } = data.trialBalance;
    return (
      <div className="space-y-4">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isRtl ? 'ميزان المراجعة' : 'Trial Balance'}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isRtl
                  ? 'الأرصدة المدينة والدائنة لجميع الحسابات'
                  : 'Debit and credit balances across all active accounts'}
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                isBalanced
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isBalanced
                  ? isRtl
                    ? 'متوازن (المدين = الدائن)'
                    : 'Balanced (Dr = Cr)'
                  : isRtl
                    ? 'غير متوازن'
                    : 'Out of Balance'}
              </span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table
              className={`w-full min-w-[640px] border-collapse text-xs ${
                isRtl ? 'text-right' : 'text-left'
              }`}
            >
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="px-4 py-2.5">{isRtl ? 'الرمز' : 'Code'}</th>
                  <th className="px-4 py-2.5">{isRtl ? 'الحساب' : 'Account'}</th>
                  <th className="px-4 py-2.5">{isRtl ? 'التصنيف' : 'Category'}</th>
                  <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                    {isRtl ? 'مدين (Dr)' : 'Debit (Dr)'}
                  </th>
                  <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                    {isRtl ? 'دائن (Cr)' : 'Credit (Cr)'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length > 0 ? (
                  rows.map((row) => (
                    <tr key={`${row.code}-${row.account}`} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {row.code}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-800">
                        {isRtl ? row.accountAr : row.account}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {isRtl ? row.groupAr : row.group}
                        </span>
                      </td>
                      <td
                        className={`px-4 py-2.5 font-mono font-semibold tabular-nums text-slate-900 ${
                          isRtl ? 'text-left' : 'text-right'
                        }`}
                      >
                        {row.debit > 0 ? fmt(currency, row.debit) : '—'}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-mono font-semibold tabular-nums text-slate-900 ${
                          isRtl ? 'text-left' : 'text-right'
                        }`}
                      >
                        {row.credit > 0 ? fmt(currency, row.credit) : '—'}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-500">
                      {isRtl
                        ? 'لا توجد أرصدة حسابات لعرضها.'
                        : 'No account balances available for this period.'}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-extrabold text-slate-900">
                <tr>
                  <td colSpan={3} className="px-4 py-3">
                    {isRtl ? 'الإجمالي' : 'TOTAL'}
                  </td>
                  <td
                    className={`px-4 py-3 font-mono tabular-nums ${
                      isRtl ? 'text-left' : 'text-right'
                    }`}
                  >
                    {fmt(currency, totalDebit)}
                  </td>
                  <td
                    className={`px-4 py-3 font-mono tabular-nums ${
                      isRtl ? 'text-left' : 'text-right'
                    }`}
                  >
                    {fmt(currency, totalCredit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>
    );
  }

  if (activeReport === 'PROFIT_AND_LOSS') {
    const pl = data.profitAndLoss;
    return (
      <div className="space-y-4">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isRtl ? 'قائمة الدخل (الأرباح والخسائر)' : 'Profit & Loss Account (Income Statement)'}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isRtl
                  ? 'صافي الإيرادات وتكلفة المبيعات والمصروفات التشغيلية (باستثناء الضريبة)'
                  : 'Revenue, Cost of Goods Sold, Operating Expenses & Net Profit (excl. VAT)'}
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 font-mono text-xs font-extrabold ${
                pl.netProfit >= 0
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              {pl.netProfit >= 0
                ? isRtl
                  ? 'صافي الربح:'
                  : 'Net Profit:'
                : isRtl
                  ? 'صافي الخسارة:'
                  : 'Net Loss:'}{' '}
              {fmt(currency, pl.netProfit)} ({pl.netMarginPct.toFixed(1)}%)
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            {/* Revenue */}
            <div className="p-4">
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {isRtl ? 'أولاً: الإيرادات (المبيعات)' : 'I. Revenue'}
              </h4>
              <div className="space-y-1.5">
                <div className="flex justify-between py-1">
                  <span className="text-slate-700">
                    {isRtl ? 'إجمالي المبيعات (بدون ضريبة)' : 'Gross Sales (excl. VAT)'}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {fmt(currency, pl.grossSales)}
                  </span>
                </div>
                <div className="flex justify-between py-1 text-rose-700">
                  <span>{isRtl ? '(-) الخصومات الممنوحة' : '(-) Less: Discounts Allowed'}</span>
                  <span className="font-mono tabular-nums">
                    ({fmt(currency, pl.discounts)})
                  </span>
                </div>
                <div className="flex justify-between py-1 text-rose-700">
                  <span>
                    {isRtl ? '(-) مرتجعات المبيعات (بدون ضريبة)' : '(-) Less: Sales Returns (excl. VAT)'}
                  </span>
                  <span className="font-mono tabular-nums">
                    ({fmt(currency, pl.salesReturns)})
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
                  <span>{isRtl ? 'صافي إيرادات المبيعات' : 'Net Sales Revenue'}</span>
                  <span className="font-mono tabular-nums">{fmt(currency, pl.netSales)}</span>
                </div>
              </div>
            </div>

            {/* Cost of Goods Sold */}
            <div className="p-4">
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {isRtl ? 'ثانياً: تكلفة المبيعات وإجمالي الربح' : 'II. Cost of Goods Sold & Gross Profit'}
              </h4>
              <div className="space-y-1.5">
                <div className="flex justify-between py-1">
                  <span className="text-slate-700">
                    {isRtl
                      ? 'تكلفة البضاعة المباعة (حسب سعر التكلفة)'
                      : 'Cost of Goods Sold (COGS at Product Cost)'}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {fmt(currency, pl.cogs)}
                  </span>
                </div>
                <div className="flex justify-between py-1 text-[11px] text-slate-500">
                  <span>
                    {isRtl
                      ? 'مرجع: فواتير المشتريات المسجلة (بدون ضريبة)'
                      : 'Memo: Purchases Invoiced in Period (excl. VAT)'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {fmt(currency, pl.purchasesExclVat)}
                  </span>
                </div>
                <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 font-bold text-slate-900">
                  <span>
                    {isRtl ? 'إجمالي الربح' : 'Gross Profit'} ({pl.grossMarginPct.toFixed(1)}%)
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      pl.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {fmt(currency, pl.grossProfit)}
                  </span>
                </div>
              </div>
            </div>

            {/* Other Income & Operating Expenses */}
            <div className="grid divide-y divide-slate-100 md:grid-cols-2 md:divide-x md:divide-y-0 rtl:md:divide-x-reverse">
              <div className="p-4">
                <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {isRtl ? 'ثالثاً: إيرادات أخرى' : 'III. Other Income'}
                </h4>
                {pl.otherIncome.length > 0 ? (
                  <div className="space-y-1.5">
                    {pl.otherIncome.map((item) => (
                      <div key={item.account} className="flex justify-between py-0.5">
                        <span className="text-slate-700">{item.account}</span>
                        <span className="font-mono tabular-nums text-emerald-700">
                          {fmt(currency, item.amount)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
                      <span>{isRtl ? 'إجمالي الإيرادات الأخرى' : 'Total Other Income'}</span>
                      <span className="font-mono tabular-nums text-emerald-700">
                        {fmt(currency, pl.totalOtherIncome)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="py-3 text-slate-400">
                    {isRtl ? 'لا توجد إيرادات أخرى مسجلة.' : 'No other income recorded.'}
                  </p>
                )}
              </div>

              <div className="p-4">
                <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {isRtl ? 'رابعاً: المصروفات التشغيلية' : 'IV. Operating Expenses'}
                </h4>
                {pl.operatingExpenses.length > 0 ? (
                  <div className="space-y-1.5">
                    {pl.operatingExpenses.map((item) => (
                      <div key={item.account} className="flex justify-between py-0.5">
                        <span className="text-slate-700">{item.account}</span>
                        <span className="font-mono tabular-nums text-rose-700">
                          {fmt(currency, item.amount)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
                      <span>{isRtl ? 'إجمالي المصروفات' : 'Total Operating Expenses'}</span>
                      <span className="font-mono tabular-nums text-rose-700">
                        {fmt(currency, pl.totalOperatingExpenses)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="py-3 text-slate-400">
                    {isRtl
                      ? 'لا توجد مصروفات تشغيلية مسجلة في دفتر النقدية.'
                      : 'No operating expenses recorded in cashbook.'}
                  </p>
                )}
              </div>
            </div>

            {/* Net Profit Footer */}
            <div
              className={`flex items-center justify-between px-4 py-3.5 text-sm font-extrabold ${
                pl.netProfit >= 0
                  ? 'bg-emerald-50/80 text-emerald-900'
                  : 'bg-rose-50/80 text-rose-900'
              }`}
            >
              <span>
                {pl.netProfit >= 0
                  ? isRtl
                    ? 'صافي الربح للفترة'
                    : 'NET PROFIT FOR PERIOD'
                  : isRtl
                    ? 'صافي الخسارة للفترة'
                    : 'NET LOSS FOR PERIOD'}
              </span>
              <span className="font-mono text-base tabular-nums">
                {fmt(currency, pl.netProfit)}
              </span>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // BALANCE SHEET
  const bs = data.balanceSheet;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
        <div className="text-xs font-semibold text-slate-700">
          {isRtl ? 'كما في تاريخ:' : 'As of Date:'}{' '}
          <span className="font-mono font-bold text-slate-900">{bs.asOfDate}</span>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            bs.isBalanced
              ? 'bg-emerald-50 text-emerald-700'
              : 'bg-amber-50 text-amber-800'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {isRtl
              ? 'المعادلة المحاسبية متوازنة (الأصول = الالتزامات + حقوق الملكية)'
              : 'Balanced (Assets = Liabilities + Equity)'}
          </span>
        </span>
      </div>

      <section className="grid gap-4 lg:grid-cols-2">
        {/* ASSETS */}
        <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-blue-100 bg-blue-50/70 px-4 py-3">
            <h3 className="text-sm font-extrabold text-blue-950">
              {isRtl ? 'الأصول (الموجودات)' : 'ASSETS'}
            </h3>
          </div>
          <div className="flex-1 divide-y divide-slate-100 px-4 text-xs">
            {bs.assets.map((item) => (
              <div key={item.label} className="flex items-center justify-between py-3">
                <span className="font-medium text-slate-700">
                  {isRtl ? item.labelAr : item.label}
                </span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {fmt(currency, item.amount)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between border-t-2 border-slate-300 bg-blue-50/50 px-4 py-3 text-sm font-extrabold text-blue-950">
            <span>{isRtl ? 'إجمالي الأصول' : 'TOTAL ASSETS'}</span>
            <span className="font-mono tabular-nums">{fmt(currency, bs.totalAssets)}</span>
          </div>
        </div>

        {/* LIABILITIES & EQUITY */}
        <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              {isRtl ? 'الالتزامات وحقوق الملكية' : 'LIABILITIES & OWNER’S EQUITY'}
            </h3>
          </div>
          <div className="flex-1 space-y-4 p-4 text-xs">
            <div>
              <h4 className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {isRtl ? 'الالتزامات المتداولة' : 'Current Liabilities'}
              </h4>
              <div className="divide-y divide-slate-100">
                {bs.liabilities.map((item) => (
                  <div key={item.label} className="flex items-center justify-between py-2.5">
                    <span className="font-medium text-slate-700">
                      {isRtl ? item.labelAr : item.label}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {fmt(currency, item.amount)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between py-2.5 font-bold text-slate-900">
                  <span>{isRtl ? 'إجمالي الالتزامات' : 'Total Liabilities'}</span>
                  <span className="font-mono tabular-nums">
                    {fmt(currency, bs.totalLiabilities)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <h4 className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {isRtl ? 'حقوق الملكية' : "Owner's Equity"}
              </h4>
              <div className="divide-y divide-slate-100">
                {bs.equity.map((item) => (
                  <div key={item.label} className="flex items-center justify-between py-2.5">
                    <span className="font-medium text-slate-700">
                      {isRtl ? item.labelAr : item.label}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {fmt(currency, item.amount)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between py-2.5 font-bold text-slate-900">
                  <span>{isRtl ? 'إجمالي حقوق الملكية' : 'Total Equity'}</span>
                  <span className="font-mono tabular-nums">{fmt(currency, bs.totalEquity)}</span>
                </div>
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between border-t-2 border-slate-300 bg-slate-100 px-4 py-3 text-sm font-extrabold text-slate-950">
            <span>
              {isRtl ? 'إجمالي الالتزامات وحقوق الملكية' : 'TOTAL LIABILITIES & EQUITY'}
            </span>
            <span className="font-mono tabular-nums">
              {fmt(currency, bs.totalLiabilitiesAndEquity)}
            </span>
          </div>
        </div>
      </section>

      <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <span>
          {isRtl
            ? 'يتم احتساب المخزون بناءً على الكميات الحالية وسعر التكلفة المسجل لكل صنف، وتُستخلص الأرصدة النقدية والبنكية وذمم العملاء والموردين تراكمياً حتى تاريخ التقرير.'
            : 'Inventory is valued at current stock × product cost price. Cash, bank, receivables, and payables are computed cumulatively as of the report date.'}
        </span>
      </p>
    </div>
  );
};
