import React from 'react';
import type { LedgerLine, ReportMetric } from './types';

interface SummaryMetricStripProps {
  metrics: ReportMetric[];
  ariaLabel: string;
  columns?: 3 | 4;
}

export const SummaryMetricStrip: React.FC<SummaryMetricStripProps> = ({
  metrics,
  ariaLabel,
  columns = 4,
}) => (
  <section
    aria-label={ariaLabel}
    className={`overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${
      columns === 3
        ? 'report-kpi-grid-3 grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse'
        : 'report-kpi-grid-4 grid grid-cols-2 divide-y divide-slate-100 sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse'
    }`}
  >
    {metrics.map((metric) => (
      <article
        key={metric.label}
        className="flex items-baseline justify-between gap-2 px-3.5 py-2 sm:block"
      >
        <p className="truncate text-[11px] font-medium text-slate-500">{metric.label}</p>
        <p
          className={`font-mono text-sm font-bold tabular-nums sm:mt-0.5 lg:text-base ${
            metric.valueClassName || 'text-slate-900'
          }`}
        >
          {metric.value}
        </p>
      </article>
    ))}
  </section>
);

interface ReportTableProps {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Array<React.ReactNode>>;
  cellClassName?: (rowIndex: number, cellIndex: number) => string;
  minWidth?: string;
  emptyMessage?: string;
  isRtl?: boolean;
}

export const ReportTable: React.FC<ReportTableProps> = ({
  title,
  subtitle,
  headers,
  rows,
  cellClassName,
  minWidth = '520px',
  emptyMessage,
  isRtl = false,
}) => (
  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
      <div>
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
      </div>
      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
        {rows.length} {isRtl ? 'سجل' : rows.length === 1 ? 'row' : 'rows'}
      </span>
    </div>
    <div className="overflow-x-auto">
      <table
        className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}
        style={{ minWidth }}
      >
        <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          <tr className="border-b border-slate-200">
            {headers.map((header) => (
              <th key={header} className="whitespace-nowrap px-3 py-2.5">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length > 0 ? (
            rows.map((row, index) => (
              <tr key={index} className="hover:bg-slate-50/80">
                {row.map((value, cellIndex) => (
                  <td
                    key={cellIndex}
                    className={`max-w-[260px] truncate whitespace-nowrap px-3 py-2.5 ${
                      cellClassName?.(index, cellIndex) || 'text-slate-700'
                    }`}
                  >
                    {value}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td
                colSpan={headers.length}
                className="px-3 py-10 text-center text-xs text-slate-500"
              >
                {emptyMessage ||
                  (isRtl
                    ? 'لا توجد بيانات لهذا التقرير في الفترة المحددة.'
                    : 'No report data for this period.')}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  </section>
);

interface DebitCreditLedgerProps {
  currency: string;
  debitRows: LedgerLine[];
  creditRows: LedgerLine[];
  openingBalance: number;
  netBalanceLabel: string;
  netBalance: number;
  closingBalance: number;
  isRtl?: boolean;
}

export const DebitCreditLedger: React.FC<DebitCreditLedgerProps> = ({
  currency,
  debitRows,
  creditRows,
  openingBalance,
  netBalanceLabel,
  netBalance,
  closingBalance,
  isRtl = false,
}) => {
  const sides = [
    {
      title: isRtl ? 'مدين — نقد داخل' : 'DEBIT — CASH IN',
      totalLabel: isRtl ? 'إجمالي المدين' : 'Total Debit',
      rows: debitRows,
      total: debitRows.reduce((sum, row) => sum + row.amount, 0),
      headerClass: 'bg-emerald-50 text-emerald-800',
      amountClass: 'text-emerald-700',
    },
    {
      title: isRtl ? 'دائن — نقد خارج' : 'CREDIT — CASH OUT',
      totalLabel: isRtl ? 'إجمالي الدائن' : 'Total Credit',
      rows: creditRows,
      total: creditRows.reduce((sum, row) => sum + row.amount, 0),
      headerClass: 'bg-rose-50 text-rose-800',
      amountClass: 'text-rose-700',
    },
  ];

  return (
    <div className="space-y-3">
      <section className="grid gap-4 lg:grid-cols-2">
        {sides.map((side) => (
          <div
            key={side.title}
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            <h3 className={`px-4 py-3 text-sm font-extrabold tracking-wide ${side.headerClass}`}>
              {side.title}
            </h3>
            <div className="overflow-x-auto">
              <table
                className={`w-full min-w-[420px] border-collapse text-xs ${
                  isRtl ? 'text-right' : 'text-left'
                }`}
              >
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="px-3 py-2.5">{isRtl ? 'التاريخ' : 'Date'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'البيان' : 'Particulars'}</th>
                    <th className={`px-3 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                      {isRtl ? 'المبلغ' : 'Amount'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {side.rows.length > 0 ? (
                    side.rows.map((row, index) => (
                      <tr key={`${row.date}-${row.particulars}-${index}`}>
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                          {row.date}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{row.particulars}</td>
                        <td
                          className={`whitespace-nowrap px-3 py-2.5 font-bold tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          } ${side.amountClass}`}
                        >
                          {currency}
                          {row.amount.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={3} className="px-3 py-8 text-center text-xs text-slate-500">
                        {isRtl
                          ? 'لا توجد حركات نقدية في هذه الفترة.'
                          : 'No cash movements for this period.'}
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className={`${side.headerClass} font-extrabold`}>
                  <tr>
                    <td colSpan={2} className="px-3 py-3">
                      {side.totalLabel}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-3 tabular-nums ${
                        isRtl ? 'text-left' : 'text-right'
                      }`}
                    >
                      {currency}
                      {side.total.toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ))}
      </section>
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: isRtl ? 'الرصيد الافتتاحي' : 'Opening Balance',
            value: `${currency}${openingBalance.toFixed(2)}`,
            color: 'text-blue-700',
          },
          {
            label: netBalanceLabel,
            value: `${currency}${netBalance >= 0 ? '+' : '-'}${Math.abs(netBalance).toFixed(2)}`,
            color:
              netBalance > 0
                ? 'text-emerald-700'
                : netBalance < 0
                  ? 'text-rose-700'
                  : 'text-slate-700',
          },
          {
            label: isRtl ? 'الرصيد الختامي' : 'Closing Balance',
            value: `${currency}${closingBalance.toFixed(2)}`,
            color: 'text-blue-700',
          },
        ].map((metric) => (
          <article
            key={metric.label}
            className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:p-4"
          >
            <p className="text-xs font-semibold text-slate-500">{metric.label}</p>
            <p className={`mt-1 font-mono text-lg font-extrabold tabular-nums ${metric.color}`}>
              {metric.value}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
};
