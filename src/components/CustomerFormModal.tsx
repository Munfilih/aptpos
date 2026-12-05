import React, { useState } from 'react';
import { Languages, Loader2, X } from 'lucide-react';
import type { Customer } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { translateEnglishToArabic } from '../utils/arabicTranslate';
import { shouldAutoFocusForDesktop } from '../utils/focusBehavior';

interface CustomerFormState {
  name: string;
  nameAr: string;
  vatNumber: string;
  crNumber: string;
  creditLimit: string;
  creditDays: string;
  isVendor: boolean;
  phone: string;
  email: string;
  buildingNo: string;
  streetName: string;
  district: string;
  city: string;
  postalCode: string;
  country: string;
  address: string;
  notes: string;
}

interface CustomerFormModalProps {
  customer: Customer | null;
  onClose: () => void;
  onSaved: (customer: Customer) => Promise<void> | void;
}

const EMPTY_FORM: CustomerFormState = {
  name: '',
  nameAr: '',
  vatNumber: '',
  crNumber: '',
  creditLimit: '',
  creditDays: '',
  isVendor: false,
  phone: '',
  email: '',
  buildingNo: '',
  streetName: '',
  district: '',
  city: '',
  postalCode: '',
  country: 'Saudi Arabia',
  address: '',
  notes: '',
};

const isCustomerResponse = (value: unknown): value is Customer => {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'id' in value && typeof value.id === 'number' &&
    'name' in value && typeof value.name === 'string' &&
    'phone' in value && typeof value.phone === 'string' &&
    'email' in value && typeof value.email === 'string' &&
    'address' in value && typeof value.address === 'string' &&
    'notes' in value && typeof value.notes === 'string' &&
    'createdAt' in value && typeof value.createdAt === 'string' &&
    'totalSpent' in value && typeof value.totalSpent === 'number' &&
    'ordersCount' in value && typeof value.ordersCount === 'number'
  );
};

const getCustomerForm = (customer: Customer | null): CustomerFormState =>
  customer
    ? {
        name: customer.name,
        nameAr: customer.nameAr || '',
        vatNumber: customer.vatNumber || '',
        crNumber: customer.crNumber || '',
        creditLimit: customer.creditLimit ? String(customer.creditLimit) : '',
        creditDays: customer.creditDays ? String(customer.creditDays) : '',
        isVendor: Boolean(customer.isVendor),
        phone: customer.phone,
        email: customer.email,
        buildingNo: customer.buildingNo || '',
        streetName: customer.streetName || '',
        district: customer.district || '',
        city: customer.city || '',
        postalCode: customer.postalCode || '',
        country: customer.country || 'Saudi Arabia',
        address: customer.address,
        notes: customer.notes,
      }
    : EMPTY_FORM;

export const CustomerFormModal: React.FC<CustomerFormModalProps> = ({
  customer,
  onClose,
  onSaved,
}) => {
  const { isRtl } = useLanguage();
  const [form, setForm] = useState<CustomerFormState>(() => getCustomerForm(customer));
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [translatingAr, setTranslatingAr] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!form.name.trim()) {
      setFormError(isRtl ? 'اسم العميل مطلوب.' : 'Customer name is required.');
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(
        customer ? `/api/customers/${customer.id}` : '/api/customers',
        {
          method: customer ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...form,
            creditLimit: form.creditLimit.trim() === '' ? 0 : Math.max(0, Number(form.creditLimit) || 0),
            creditDays: form.creditDays.trim() === '' ? 0 : Math.max(0, Math.floor(Number(form.creditDays) || 0)),
          }),
        }
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof payload === 'object' &&
          payload !== null &&
          'error' in payload &&
          typeof payload.error === 'string'
            ? payload.error
            : isRtl ? 'فشل حفظ بيانات العميل.' : 'Failed to save customer.';
        throw new Error(message);
      }
      if (!isCustomerResponse(payload)) {
        throw new Error(isRtl
          ? 'أعاد نظام العملاء استجابة غير صالحة.'
          : 'The customer service returned an invalid response.');
      }

      await onSaved(payload);
      onClose();
    } catch (error) {
      setFormError(error instanceof Error
        ? error.message
        : isRtl ? 'فشل حفظ بيانات العميل.' : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  };

  const handleFieldKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;

    const fields = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)'
      )
    );
    const currentIndex = fields.indexOf(event.target);
    if (currentIndex < 0) return;

    event.preventDefault();
    fields[currentIndex + 1]?.focus();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 id="customer-modal-title" className="text-base font-semibold text-slate-900">
            {customer
              ? (isRtl ? 'تعديل بيانات العميل' : 'Edit Customer')
              : (isRtl ? 'إضافة عميل جديد' : 'Add New Customer')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label={isRtl ? 'إغلاق' : 'Close'}
            className="rounded p-1 text-slate-400 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          onKeyDown={handleFieldKeyDown}
          className="flex-1 space-y-3.5 overflow-y-auto p-5 text-xs"
        >
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                {isRtl ? 'اسم العميل (إنجليزي) *' : 'Customer Name (English) *'}
              </label>
              <input
                type="text"
                required
                autoFocus={shouldAutoFocusForDesktop()}
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="e.g., Al Rajhi Trading Co."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block font-medium text-slate-700">
                  {isRtl ? 'اسم العميل (عربي)' : 'Customer Name (Arabic)'}
                </label>
                <button
                  type="button"
                  disabled={translatingAr || !form.name.trim()}
                  onClick={async () => {
                    setTranslatingAr(true);
                    setFormError(null);
                    try {
                      const translated = await translateEnglishToArabic(form.name);
                      setForm((prev) => ({ ...prev, nameAr: translated }));
                    } catch (err) {
                      setFormError(err instanceof Error ? err.message : 'Arabic translation failed.');
                    } finally {
                      setTranslatingAr(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-45"
                >
                  {translatingAr ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                  <span>{isRtl ? 'ترجمة' : 'Translate'}</span>
                </button>
              </div>
              <input
                type="text"
                dir="rtl"
                value={form.nameAr}
                onChange={(event) => setForm({ ...form, nameAr: event.target.value })}
                placeholder="شركة الراجحي للتجارة"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-1 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                {isRtl ? 'الرقم الضريبي (15 رقم، هيئة الزكاة)' : 'VAT / Tax Number (15 digits, ZATCA)'}
              </label>
              <input
                type="text"
                maxLength={15}
                value={form.vatNumber}
                onChange={(event) => setForm({ ...form, vatNumber: event.target.value })}
                placeholder="Enter VAT number"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                {isRtl ? 'السجل التجاري (10 أرقام)' : 'CR Number (10 digits)'}
              </label>
              <input
                type="text"
                maxLength={10}
                value={form.crNumber}
                onChange={(event) => setForm({ ...form, crNumber: event.target.value })}
                placeholder="1010000000"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'الهاتف' : 'Phone'}</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
                placeholder="+966 50 123 4567"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'البريد الإلكتروني' : 'Email'}</label>
              <input
                type="email"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
                placeholder="customer@domain.sa"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-1">
            <div>
              <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'رقم المبنى' : 'Building No'}</label>
              <input
                type="text"
                value={form.buildingNo}
                onChange={(event) => setForm({ ...form, buildingNo: event.target.value })}
                placeholder="2345"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'الشارع' : 'Street'}</label>
              <input
                type="text"
                value={form.streetName}
                onChange={(event) => setForm({ ...form, streetName: event.target.value })}
                placeholder="King Abdulaziz Rd"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'الحي' : 'District'}</label>
              <input
                type="text"
                value={form.district}
                onChange={(event) => setForm({ ...form, district: event.target.value })}
                placeholder="Al Malaz"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'المدينة' : 'City'}</label>
              <input
                type="text"
                value={form.city}
                onChange={(event) => setForm({ ...form, city: event.target.value })}
                placeholder="Riyadh"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'الرمز البريدي' : 'Postal Code'}</label>
              <input
                type="text"
                value={form.postalCode}
                onChange={(event) => setForm({ ...form, postalCode: event.target.value })}
                placeholder="12643"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'الدولة' : 'Country'}</label>
              <input
                type="text"
                value={form.country}
                onChange={(event) => setForm({ ...form, country: event.target.value })}
                placeholder="Saudi Arabia"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'العنوان الكامل' : 'Billing / Full Address'}</label>
            <input
              type="text"
              value={form.address}
              onChange={(event) => setForm({ ...form, address: event.target.value })}
              placeholder="Street, District, City, KSA"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-1 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                {isRtl ? 'الحد الائتماني' : 'Credit Limit'}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.creditLimit}
                onChange={(event) => setForm({ ...form, creditLimit: event.target.value })}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                {isRtl ? 'أيام الائتمان' : 'Credit Days'}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={form.creditDays}
                onChange={(event) => setForm({ ...form, creditDays: event.target.value })}
                placeholder="0"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isVendor}
              disabled={customer?.name === 'Walk-in Customer'}
              onChange={(event) => setForm({ ...form, isVendor: event.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>{isRtl ? 'هل هو مورد أيضاً؟ (يظهر في المشتريات)' : 'Is a Vendor (Display in Purchase Entries)'}</span>
          </label>

          <div>
            <label className="mb-1 block font-medium text-slate-700">{isRtl ? 'ملاحظات' : 'Preferences & Notes'}</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
              placeholder={isRtl ? 'تعليمات خاصة أو شروط ائتمانية' : 'Special instructions or credit terms'}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg px-4 py-2 font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50"
            >
              {isRtl ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {saving
                ? (isRtl ? 'جاري الحفظ...' : 'Saving...')
                : customer
                  ? (isRtl ? 'حفظ التغييرات' : 'Save Changes')
                  : (isRtl ? 'إضافة العميل' : 'Create Customer')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
