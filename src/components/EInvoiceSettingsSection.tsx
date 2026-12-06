import React from 'react';
import { Lock } from 'lucide-react';
import type { StoreSettings } from '../types/pos';
import { ZatcaPhase2Panel } from './ZatcaPhase2Panel';

interface EInvoiceSettingsSectionProps {
  part?: 'einvoice' | 'settings' | 'all';
  form: StoreSettings;
  setForm: React.Dispatch<React.SetStateAction<StoreSettings>>;
  isRtl: boolean;
  zatcaPhase2Active?: boolean;
  onOpenBusiness: () => void;
  onZatcaStatusChange: (active: boolean) => void;
}

/**
 * E-Invoicing (ZATCA) configuration section rendered inside Settings.
 */
export const EInvoiceSettingsSection: React.FC<EInvoiceSettingsSectionProps> = ({
  part = 'all',
  form,
  setForm,
  isRtl,
  zatcaPhase2Active = false,
  onOpenBusiness,
  onZatcaStatusChange,
}) => {
  const showEinvoicePart = part === 'all' || part === 'einvoice';
  const showSettingsPart = part === 'all' || part === 'settings';

  return (
    <div className="space-y-4">
      {showEinvoicePart && (
        <>
          {/* Current Business Details */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isRtl ? 'بيانات المنشأة الحالية' : 'Current Business Details'}
            </h3>
            <p className="text-xs text-slate-500">
              {isRtl
                ? 'تُستخدم هذه البيانات في الفاتورة الإلكترونية ورمز QR الخاص بهيئة الزكاة والضريبة والجمارك.'
                : 'These business details are embedded in your ZATCA e-invoices and QR code.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenBusiness}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {isRtl ? 'تعديل بيانات المنشأة' : 'Edit Business Profile'}
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          {[
            { label: isRtl ? 'اسم المنشأة' : 'Business Name', value: form.storeName },
            { label: isRtl ? 'اسم المنشأة بالعربية' : 'Arabic Name', value: form.storeNameAr },
            { label: isRtl ? 'الرقم الضريبي (VAT)' : 'VAT Number', value: form.taxId, mono: true },
            { label: isRtl ? 'السجل التجاري (CR)' : 'CR Number', value: form.crNumber, mono: true },
            { label: isRtl ? 'الرقم الإضافي' : 'Additional No.', value: form.additionalNo, mono: true },
            { label: isRtl ? 'الهاتف' : 'Phone', value: form.phone, mono: true },
            { label: isRtl ? 'البريد الإلكتروني' : 'Email', value: form.email },
            {
              label: isRtl ? 'العنوان' : 'Address',
              value:
                [
                  form.buildingNo,
                  form.streetName,
                  form.district,
                  form.city,
                  form.stateProvince,
                  form.postalCode,
                  form.country,
                ]
                  .filter((part) => Boolean(part?.trim()))
                  .join(', ') || form.address,
            },
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {item.label}
              </span>
              <span className={`mt-0.5 block truncate text-xs font-semibold text-slate-900 ${item.mono ? 'font-mono' : ''}`}>
                {item.value?.trim() || '—'}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* ZATCA E-Invoice Phase */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isRtl ? 'مرحلة الفوترة الإلكترونية (ZATCA)' : 'ZATCA E-Invoice Phase'}
            </h3>
            <p className="text-xs text-slate-500">
              {isRtl
                ? 'اختر مرحلة الامتثال المطبقة على منشأتك.'
                : 'Select the ZATCA e-invoicing compliance phase for your store.'}
            </p>
          </div>
          {zatcaPhase2Active && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <Lock className="h-3 w-3" />
              {isRtl ? 'المرحلة 2 مفعلة ومقفلة' : 'Phase 2 Active & Locked'}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={zatcaPhase2Active}
            onClick={() => {
              if (!zatcaPhase2Active) {
                setForm((cur) => ({ ...cur, zatcaPhase: '1' }));
              }
            }}
            className={`flex flex-col items-start rounded-xl border p-3.5 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              !zatcaPhase2Active && (form.zatcaPhase || '1') === '1'
                ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-900">
                {isRtl ? 'المرحلة 1 — الإصدار' : 'Phase 1 — Generation'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  zatcaPhase2Active
                    ? 'bg-slate-200 text-slate-600'
                    : (form.zatcaPhase || '1') === '1'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-200 text-slate-600'
                }`}
              >
                {zatcaPhase2Active && <Lock className="h-2.5 w-2.5" />}
                {zatcaPhase2Active
                  ? isRtl ? 'مقفل' : 'Locked'
                  : (form.zatcaPhase || '1') === '1'
                    ? isRtl ? 'نشط' : 'Active'
                    : isRtl ? 'اختر' : 'Select'}
              </span>
            </div>
            <span className="mt-1 text-[11px] text-slate-600">
              {isRtl
                ? 'إصدار الفواتير الإلكترونية وحفظها مع رمز QR (TLV).'
                : 'Generate and store compliant e-invoices with TLV QR code.'}
            </span>
          </button>

          <button
            type="button"
            disabled={zatcaPhase2Active}
            onClick={() => setForm((cur) => ({ ...cur, zatcaPhase: '2' }))}
            className={`flex flex-col items-start rounded-xl border p-3.5 text-start transition-colors disabled:cursor-default ${
              zatcaPhase2Active
                ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500'
                : form.zatcaPhase === '2'
                  ? 'border-amber-500 bg-amber-50/60 ring-1 ring-amber-400'
                  : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900">
                {isRtl ? 'المرحلة 2 — الربط والتكامل' : 'Phase 2 — Integration'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  zatcaPhase2Active
                    ? 'bg-emerald-700 text-white'
                    : form.zatcaPhase === '2'
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                }`}
              >
                {zatcaPhase2Active && <Lock className="h-2.5 w-2.5" />}
                {zatcaPhase2Active
                  ? isRtl ? 'نشط' : 'Active'
                  : form.zatcaPhase === '2'
                    ? isRtl ? 'بانتظار التفعيل' : 'Pending Activation'
                    : isRtl ? 'تفعيل' : 'Enable'}
              </span>
            </div>
            <span className="mt-1 text-[11px] text-slate-600">
              {isRtl
                ? 'الربط المباشر مع فاتورة (B2B اعتماد فوري، B2C إبلاغ، إشعار دائن ومدين).'
                : 'Direct Fatoora integration (B2B real-time clearance, B2C reporting, Credit & Debit notes).'}
            </span>
          </button>
        </div>
        {zatcaPhase2Active && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] font-medium text-emerald-900">
            <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
            <span>
              {isRtl
                ? 'تم تفعيل شهادة الإنتاج للمرحلة 2. تم قفل العودة إلى المرحلة 1 لحماية الربط المباشر مع فاتورة.'
                : 'Production CSID is active. Switching back to Phase 1 is locked to protect live Fatoora integration.'}
            </span>
          </div>
        )}
      </section>

      {showEinvoicePart && form.zatcaPhase === '2' && (
        <ZatcaPhase2Panel isRtl={isRtl} onStatusChange={onZatcaStatusChange} />
      )}
        </>
      )}

      {showSettingsPart && (
      /* E-Invoice Settings */
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-4">
        <h3 className="border-b border-slate-100 pb-2 text-sm font-bold text-slate-900">
          {isRtl ? 'إعدادات الفوترة الإلكترونية' : 'E-Invoice Settings'}
        </h3>

        <label className={`flex items-center justify-between gap-4 ${zatcaPhase2Active ? 'cursor-not-allowed opacity-85' : 'cursor-pointer'}`}>
          <span>
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              {isRtl ? 'تفعيل الفوترة الإلكترونية' : 'Enable E-Invoice'}
              {zatcaPhase2Active && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  <Lock className="h-2.5 w-2.5" />
                  {isRtl ? 'مقفل' : 'Locked'}
                </span>
              )}
            </span>
            <span className="mt-0.5 block text-xs text-slate-500">
              {isRtl
                ? 'عند التفعيل، لا يمكن لأي مستخدم (حتى مدير الشركة) حذف فواتير المبيعات أو مرتجعات المبيعات.'
                : 'When enabled, Sales and Sales Return vouchers cannot be deleted by any user (including company admin).'}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label={isRtl ? 'تفعيل الفوترة الإلكترونية' : 'Enable E-Invoice'}
            disabled={zatcaPhase2Active}
            checked={zatcaPhase2Active || form.enableZatcaEinvoice === true}
            onChange={(event) => {
              if (!zatcaPhase2Active) {
                setForm((cur) => ({ ...cur, enableZatcaEinvoice: event.target.checked }));
              }
            }}
            className="peer sr-only"
          />
          <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-emerald-600 peer-checked:after:translate-x-4 rtl:peer-checked:after:-translate-x-4" />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-4 border-t border-slate-100 pt-3">
          <span>
            <span className="block text-sm font-semibold text-slate-800">
              {isRtl ? 'تفعيل رمز QR في الفواتير' : 'Enable QR Code in Invoices'}
            </span>
            <span className="mt-0.5 block text-xs text-slate-500">
              {isRtl
                ? 'عرض رمز الاستجابة السريعة ZATCA QR على الفواتير المطبوعة.'
                : 'Show the ZATCA QR code on printed sales invoices.'}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label={isRtl ? 'تفعيل رمز QR في الفواتير' : 'Enable QR Code in Invoices'}
            checked={form.invoiceShowQrCode !== false}
            onChange={(event) =>
              setForm((cur) => ({ ...cur, invoiceShowQrCode: event.target.checked }))
            }
            className="peer sr-only"
          />
          <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-emerald-600 peer-checked:after:translate-x-4 rtl:peer-checked:after:-translate-x-4" />
        </label>

        <div className="border-t border-slate-100 pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-800">
              {isRtl ? 'حجم رمز QR (مم)' : 'QR Code Size (mm)'}
            </span>
            <span className="font-mono text-xs font-bold text-emerald-700">
              {form.invoiceQrCodeSizeMm ?? 30} mm
            </span>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={15}
              max={50}
              step={1}
              value={form.invoiceQrCodeSizeMm ?? 30}
              onChange={(e) =>
                setForm((cur) => ({ ...cur, invoiceQrCodeSizeMm: Number(e.target.value) }))
              }
              className="flex-1 accent-emerald-700"
            />
            <input
              type="text"
              inputMode="numeric"
              value={String(form.invoiceQrCodeSizeMm ?? 30)}
              onChange={(e) => {
                const raw = e.target.value;
                if (!/^\d*$/.test(raw)) return;
                if (raw === '') return;
                const parsed = Number(raw);
                if (Number.isFinite(parsed)) {
                  setForm((cur) => ({
                    ...cur,
                    invoiceQrCodeSizeMm: Math.min(50, Math.max(15, parsed)),
                  }));
                }
              }}
              className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>
      </section>
      )}
    </div>
  );
};
