import React, { useEffect } from 'react';
import { Hash } from 'lucide-react';
import type { StoreSettings, VoucherNumberRule, VoucherNumberType } from '../types/pos';
import {
  DEFAULT_VOUCHER_NUMBER_RULES,
  formatVoucherNumber,
  resolveVoucherNumberRule,
} from '../utils/voucherNumbering';

interface VoucherNumberSettingsSectionProps {
  form: StoreSettings;
  setForm: React.Dispatch<React.SetStateAction<StoreSettings>>;
  isRtl: boolean;
}

const VOUCHER_TYPES: Array<{
  type: VoucherNumberType;
  label: string;
  labelAr: string;
  description: string;
  descriptionAr: string;
}> = [
  {
    type: 'salesInvoice',
    label: 'Sales Invoice',
    labelAr: 'فاتورة المبيعات',
    description: 'POS & ERP sales receipts and invoices',
    descriptionAr: 'فواتير وإيصالات المبيعات في نقطة البيع و ERP',
  },
  {
    type: 'salesDraft',
    label: 'Sales Draft',
    labelAr: 'مسودة المبيعات',
    description: 'Saved draft invoices before completion',
    descriptionAr: 'مسودات الفواتير المحفوظة قبل الاعتماد',
  },
  {
    type: 'salesReturn',
    label: 'Sales Return',
    labelAr: 'مرتجع المبيعات',
    description: 'Credit notes & customer return vouchers',
    descriptionAr: 'سندات مرتجع المبيعات للعملاء',
  },
  {
    type: 'purchase',
    label: 'Purchase',
    labelAr: 'فاتورة المشتريات',
    description: 'Purchase invoices & vendor bills (auto-assigned if blank)',
    descriptionAr: 'فواتير المشتريات (تُنشأ تلقائياً عند ترك الرقم فارغاً)',
  },
  {
    type: 'purchaseReturn',
    label: 'Purchase Return',
    labelAr: 'مرتجع المشتريات',
    description: 'Supplier return vouchers',
    descriptionAr: 'سندات مرتجع المشتريات للموردين',
  },
  {
    type: 'goodsReceipt',
    label: 'Goods Receipt (GRN)',
    labelAr: 'استلام البضائع',
    description: 'Warehouse goods receipt notes before purchase invoicing',
    descriptionAr: 'سندات استلام البضائع في المستودع قبل فاتورة المشتريات',
  },
  {
    type: 'repacking',
    label: 'Repacking Voucher',
    labelAr: 'سند إعادة التعبئة',
    description: 'Bulk-to-retail pack conversion voucher numbers',
    descriptionAr: 'أرقام سندات إعادة التعبئة من الجملة إلى عبوات التجزئة',
  },
  {
    type: 'scrapBuying',
    label: 'Temporary Buying Invoice',
    labelAr: 'فاتورة الشراء المؤقتة',
    description: 'Temporary weight-based buying slips before official supplier invoice',
    descriptionAr: 'فواتير الشراء المؤقتة قبل فاتورة المورد الرسمية',
  },
  {
    type: 'salesOrder',
    label: 'Sales Order',
    labelAr: 'طلب المبيعات',
    description: 'Customer sales orders before invoicing',
    descriptionAr: 'طلبات العملاء قبل الفوترة',
  },
  {
    type: 'salesQuotation',
    label: 'Sales Quotation',
    labelAr: 'عرض السعر',
    description: 'Customer sales quotations with sequential numbering',
    descriptionAr: 'عروض أسعار المبيعات للعملاء بترقيم تسلسلي',
  },
  {
    type: 'warrantyClaim',
    label: 'Warranty Claim',
    labelAr: 'مطالبة الضمان',
    description: 'Product warranty service & replacement claims',
    descriptionAr: 'طلبات الصيانة والاستبدال للضمان',
  },
  {
    type: 'cashbookReceipt',
    label: 'Receipt Voucher',
    labelAr: 'سند قبض',
    description: 'Cash & bank receipt entries (when reference is blank)',
    descriptionAr: 'سندات القبض النقدية والبنكية (عند ترك المرجع فارغاً)',
  },
  {
    type: 'cashbookPayment',
    label: 'Payment Voucher',
    labelAr: 'سند صرف',
    description: 'Cash & bank payment entries (when reference is blank)',
    descriptionAr: 'سندات الصرف النقدية والبنكية (عند ترك المرجع فارغاً)',
  },
];

/**
 * Settings section for managing prefixes, starting numbers, year tags, and zero-padding
 * across Sales Invoices, Sales Returns, Purchase Returns, and Sales Orders.
 */
export const VoucherNumberSettingsSection: React.FC<VoucherNumberSettingsSectionProps> = ({
  form,
  setForm,
  isRtl,
}) => {
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    let active = true;
    void fetch('/api/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Partial<StoreSettings> | null) => {
        if (!active || !data?.voucherNumbering) return;
        setForm((cur) => ({
          ...cur,
          voucherNumbering: data.voucherNumbering,
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [setForm]);

  const updateRule = (type: VoucherNumberType, patch: Partial<VoucherNumberRule>) => {
    setForm((cur) => {
      const existing = resolveVoucherNumberRule(cur.voucherNumbering, type);
      return {
        ...cur,
        voucherNumbering: {
          ...(cur.voucherNumbering || {}),
          [type]: {
            ...existing,
            ...patch,
          },
        },
      };
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4">
        {VOUCHER_TYPES.map((entry) => {
          const rule = resolveVoucherNumberRule(form.voucherNumbering, entry.type);
          const preview = formatVoucherNumber(rule, rule.nextNumber, currentYear);
          const defaults = DEFAULT_VOUCHER_NUMBER_RULES[entry.type];

          return (
            <section
              key={entry.type}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                    <Hash className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {isRtl ? entry.labelAr : entry.label}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isRtl ? entry.descriptionAr : entry.description}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-slate-500">
                    {isRtl ? 'معاينة:' : 'Preview:'}
                  </span>
                  <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-xs font-bold text-emerald-800">
                    {preview}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    {isRtl ? 'البادئة (Prefix)' : 'Prefix'}
                  </span>
                  <input
                    type="text"
                    maxLength={20}
                    value={rule.prefix}
                    placeholder={defaults.prefix}
                    onChange={(e) => updateRule(entry.type, { prefix: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    {isRtl ? 'الرقم التالي' : 'Next Number'}
                  </span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={rule.nextNumber}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      updateRule(entry.type, {
                        nextNumber: Number.isFinite(parsed) && parsed >= 1 ? parsed : 1,
                      });
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    {isRtl ? 'عدد الخانات (Padding)' : 'Zero Padding'}
                  </span>
                  <select
                    value={rule.padding}
                    onChange={(e) => updateRule(entry.type, { padding: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value={0}>{isRtl ? 'بدون أصفار (1)' : 'None (1)'}</option>
                    <option value={3}>{isRtl ? '3 خانات (001)' : '3 digits (001)'}</option>
                    <option value={4}>{isRtl ? '4 خانات (0001)' : '4 digits (0001)'}</option>
                    <option value={5}>{isRtl ? '5 خانات (00001)' : '5 digits (00001)'}</option>
                    <option value={6}>{isRtl ? '6 خانات (000001)' : '6 digits (000001)'}</option>
                  </select>
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 sm:mt-5">
                  <span className="text-xs font-semibold text-slate-700">
                    {isRtl ? `تضمين السنة (${currentYear})` : `Include Year (${currentYear})`}
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={rule.includeYear}
                    onChange={(e) => updateRule(entry.type, { includeYear: e.target.checked })}
                    className="peer sr-only"
                  />
                  <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-emerald-600 peer-checked:after:translate-x-4 rtl:peer-checked:after:-translate-x-4" />
                </label>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
