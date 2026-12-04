import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { Sale, SaleItem, WarrantyClaim, WarrantyClaimStatus } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { formatWarrantyDuration, getWarrantyStatus } from '../utils/warranty';

interface WarrantyViewProps {
  sales: Sale[];
  claims: WarrantyClaim[];
  onRefreshClaims: () => Promise<void>;
}

interface WarrantedSaleItemRow {
  sale: Sale;
  item: SaleItem;
  status: 'active' | 'expired' | 'none';
}

const CLAIM_STATUS_BADGE: Record<WarrantyClaimStatus, string> = {
  open: 'border-sky-200 bg-sky-50 text-sky-800',
  in_progress: 'border-amber-200 bg-amber-50 text-amber-800',
  resolved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  replaced: 'border-violet-200 bg-violet-50 text-violet-800',
  rejected: 'border-rose-200 bg-rose-50 text-rose-800',
};

export const WarrantyView: React.FC<WarrantyViewProps> = ({
  sales,
  claims,
  onRefreshClaims,
}) => {
  const { isRtl } = useLanguage();
  const [activeSubtab, setActiveSubtab] = useState<'lookup' | 'claims'>('lookup');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | WarrantyClaimStatus>('all');
  const [lookupFilter, setLookupFilter] = useState<'all' | 'active' | 'expired'>('all');

  const [claimModalTarget, setClaimModalTarget] = useState<WarrantedSaleItemRow | null>(null);
  const [claimSerial, setClaimSerial] = useState('');
  const [claimPhone, setClaimPhone] = useState('');
  const [claimIssue, setClaimIssue] = useState('');
  const [claimSaving, setClaimSaving] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  const [editingClaim, setEditingClaim] = useState<WarrantyClaim | null>(null);
  const [editStatus, setEditStatus] = useState<WarrantyClaimStatus>('open');
  const [editResolution, setEditResolution] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const warrantedRows = useMemo<WarrantedSaleItemRow[]>(() => {
    const rows: WarrantedSaleItemRow[] = [];
    for (const sale of sales) {
      if (sale.status !== 'COMPLETED') continue;
      for (const item of sale.items) {
        if ((item.warrantyDuration ?? 0) <= 0 && !item.serialNumber?.trim()) continue;
        rows.push({
          sale,
          item,
          status: getWarrantyStatus(item.warrantyExpiresAt),
        });
      }
    }
    return rows;
  }, [sales]);

  const filteredLookupRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return warrantedRows.filter(({ sale, item, status }) => {
      if (lookupFilter !== 'all' && status !== lookupFilter) return false;
      if (!q) return true;
      return (
        sale.receiptNumber.toLowerCase().includes(q) ||
        sale.customerName.toLowerCase().includes(q) ||
        item.productName.toLowerCase().includes(q) ||
        (item.nameAr || '').toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.serialNumber || '').toLowerCase().includes(q)
      );
    });
  }, [warrantedRows, searchQuery, lookupFilter]);

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return claims.filter((claim) => {
      if (statusFilter !== 'all' && claim.status !== statusFilter) return false;
      if (!q) return true;
      return (
        claim.claimNumber.toLowerCase().includes(q) ||
        claim.receiptNumber.toLowerCase().includes(q) ||
        claim.customerName.toLowerCase().includes(q) ||
        claim.productName.toLowerCase().includes(q) ||
        claim.sku.toLowerCase().includes(q) ||
        (claim.serialNumber || '').toLowerCase().includes(q)
      );
    });
  }, [claims, searchQuery, statusFilter]);

  const claimStatusLabel = (status: WarrantyClaimStatus) => {
    const labels: Record<WarrantyClaimStatus, { en: string; ar: string }> = {
      open: { en: 'Open', ar: 'مفتوح' },
      in_progress: { en: 'In Progress', ar: 'قيد المعالجة' },
      resolved: { en: 'Resolved', ar: 'تم الحل' },
      replaced: { en: 'Replaced', ar: 'تم الاستبدال' },
      rejected: { en: 'Rejected', ar: 'مرفوض' },
    };
    return isRtl ? labels[status].ar : labels[status].en;
  };

  const openClaimModal = (row: WarrantedSaleItemRow) => {
    setClaimModalTarget(row);
    setClaimSerial(row.item.serialNumber || '');
    setClaimPhone('');
    setClaimIssue('');
    setClaimError(null);
  };

  const handleCreateClaim = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!claimModalTarget) return;
    if (!claimIssue.trim()) {
      setClaimError(isRtl ? 'يرجى إدخال وصف المشكلة.' : 'Please enter an issue description.');
      return;
    }
    setClaimSaving(true);
    setClaimError(null);
    try {
      const res = await fetch('/api/warranty-claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          saleId: claimModalTarget.sale.id,
          saleItemId: claimModalTarget.item.id,
          serialNumber: claimSerial.trim(),
          customerPhone: claimPhone.trim(),
          issueDescription: claimIssue.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || 'Failed to create warranty claim');
      }
      await onRefreshClaims();
      setClaimModalTarget(null);
      setActiveSubtab('claims');
    } catch (err) {
      setClaimError((err as Error).message);
    } finally {
      setClaimSaving(false);
    }
  };

  const handleUpdateClaim = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingClaim) return;
    setEditSaving(true);
    try {
      const res = await fetch(`/api/warranty-claims/${editingClaim.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: editStatus,
          resolutionNotes: editResolution.trim(),
        }),
      });
      if (res.ok) {
        await onRefreshClaims();
        setEditingClaim(null);
      }
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteClaim = async (id: number) => {
    const res = await fetch(`/api/warranty-claims/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await onRefreshClaims();
    }
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="entry-grid-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-slate-50 p-3 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                {isRtl ? 'الضمان والمطالبات' : 'Warranty & Claims'}
              </h1>
              <p className="text-xs text-slate-500">
                {isRtl
                  ? 'التحقق من صلاحية ضمان الأصناف المباعة وإدارة طلبات الصيانة والاستبدال.'
                  : 'Verify product warranty coverage by invoice or serial number and track repair/replacement claims.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveSubtab('lookup')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeSubtab === 'lookup'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span>{isRtl ? 'فحص الضمان' : 'Warranty Lookup'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubtab('claims')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeSubtab === 'claims'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>{isRtl ? 'المطالبات' : 'Claims'}</span>
              <span className="rounded-full bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                {claims.length}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
          <div className="relative min-w-[200px] flex-1 max-w-md">
            <Search
              className={`pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 ${
                isRtl ? 'right-3' : 'left-3'
              }`}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={
                isRtl
                  ? 'ابحث برقم الفاتورة، الرقم التسلسلي، العميل، أو الصنف...'
                  : 'Search invoice #, serial / IMEI, customer, or product...'
              }
              className={`w-full rounded-lg border border-slate-200 bg-slate-50 py-2 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none ${
                isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
              }`}
            />
          </div>

          {activeSubtab === 'lookup' ? (
            <select
              value={lookupFilter}
              onChange={(event) => setLookupFilter(event.target.value as 'all' | 'active' | 'expired')}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{isRtl ? 'كل الأصناف' : 'All Statuses'}</option>
              <option value="active">{isRtl ? 'ضمان ساري' : 'Active Warranty'}</option>
              <option value="expired">{isRtl ? 'ضمان منتهي' : 'Expired Warranty'}</option>
            </select>
          ) : (
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as 'all' | WarrantyClaimStatus)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{isRtl ? 'كل الحالات' : 'All Claims'}</option>
              <option value="open">{claimStatusLabel('open')}</option>
              <option value="in_progress">{claimStatusLabel('in_progress')}</option>
              <option value="resolved">{claimStatusLabel('resolved')}</option>
              <option value="replaced">{claimStatusLabel('replaced')}</option>
              <option value="rejected">{claimStatusLabel('rejected')}</option>
            </select>
          )}
        </div>

        {activeSubtab === 'lookup' ? (
          <div className="entry-grid-scroll overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            {filteredLookupRows.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-slate-500">
                {isRtl
                  ? 'لا توجد أصناف بضمان مطابقة للبحث.'
                  : 'No warranted sold items match your search.'}
              </div>
            ) : (
              <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">{isRtl ? 'الفاتورة' : 'Invoice #'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'الصنف' : 'Product'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'الرقم التسلسلي' : 'Serial / IMEI'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'العميل' : 'Customer'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'المدة' : 'Coverage'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'تاريخ الانتهاء' : 'Expires'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'الحالة' : 'Status'}</th>
                    <th className="px-3 py-2.5 text-center">{isRtl ? 'إجراء' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLookupRows.map((row) => (
                    <tr key={`${row.sale.id}-${row.item.id}`} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold text-slate-900">
                        {row.sale.receiptNumber}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">
                          {isRtl ? row.item.nameAr || row.item.productName : row.item.productName}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">{row.item.sku}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                        {row.item.serialNumber || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{row.sale.customerName}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">
                        {formatWarrantyDuration(row.item.warrantyDuration, row.item.warrantyUnit, isRtl) || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                        {row.item.warrantyExpiresAt
                          ? new Date(row.item.warrantyExpiresAt).toLocaleDateString(isRtl ? 'ar-SA' : 'en-GB')
                          : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {row.status === 'active' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            {isRtl ? 'ساري' : 'Active'}
                          </span>
                        ) : row.status === 'expired' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                            <ShieldAlert className="h-3 w-3" />
                            {isRtl ? 'منتهي' : 'Expired'}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => openClaimModal(row)}
                          className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <Plus className="h-3 w-3" />
                          <span>{isRtl ? 'فتح مطالبة' : 'File Claim'}</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="entry-grid-scroll overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            {filteredClaims.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-slate-500">
                {isRtl ? 'لا توجد مطالبات ضمان مسجلة.' : 'No warranty claims recorded yet.'}
              </div>
            ) : (
              <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">{isRtl ? 'رقم المطالبة' : 'Claim #'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'الفاتورة' : 'Invoice #'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'الصنف / التسلسلي' : 'Product / S/N'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'العميل' : 'Customer'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'المشكلة' : 'Issue'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'الحالة' : 'Status'}</th>
                    <th className="px-3 py-2.5 text-center">{isRtl ? 'إدارة' : 'Manage'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredClaims.map((claim) => (
                    <tr key={claim.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold text-slate-900">
                        {claim.claimNumber}
                        <div className="text-[10px] font-normal text-slate-400">{claim.claimDate}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                        {claim.receiptNumber}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">
                          {isRtl ? claim.productNameAr || claim.productName : claim.productName}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {claim.serialNumber ? `S/N: ${claim.serialNumber}` : claim.sku}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="text-slate-800">{claim.customerName}</div>
                        {claim.customerPhone && (
                          <div className="font-mono text-[10px] text-slate-500">{claim.customerPhone}</div>
                        )}
                      </td>
                      <td className="max-w-[240px] px-3 py-2.5 text-slate-700">
                        <div className="line-clamp-2">{claim.issueDescription}</div>
                        {claim.resolutionNotes && (
                          <div className="mt-0.5 text-[10px] text-emerald-700">
                            {claim.resolutionNotes}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            CLAIM_STATUS_BADGE[claim.status]
                          }`}
                        >
                          {claimStatusLabel(claim.status)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingClaim(claim);
                              setEditStatus(claim.status);
                              setEditResolution(claim.resolutionNotes || '');
                            }}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {isRtl ? 'تحديث' : 'Update'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteClaim(claim.id)}
                            aria-label={isRtl ? 'حذف المطالبة' : 'Delete claim'}
                            className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {claimModalTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/50 p-3"
          onClick={(event) => {
            if (event.target === event.currentTarget && !claimSaving) setClaimModalTarget(null);
          }}
        >
          <form
            onSubmit={handleCreateClaim}
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-bold text-slate-900">
                {isRtl ? 'فتح مطالبة ضمان جديدة' : 'New Warranty Claim'}
              </h2>
              <button
                type="button"
                onClick={() => setClaimModalTarget(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="space-y-3 p-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="font-semibold text-slate-900">{claimModalTarget.item.productName}</div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                  {claimModalTarget.sale.receiptNumber} · {claimModalTarget.sale.customerName}
                </div>
              </div>
              {claimError && (
                <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-rose-700">
                  {claimError}
                </p>
              )}
              <label className="block font-medium text-slate-700">
                {isRtl ? 'الرقم التسلسلي / IMEI' : 'Serial Number / IMEI'}
                <input
                  type="text"
                  value={claimSerial}
                  onChange={(event) => setClaimSerial(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
              <label className="block font-medium text-slate-700">
                {isRtl ? 'هاتف العميل (اختياري)' : 'Customer Phone (optional)'}
                <input
                  type="text"
                  value={claimPhone}
                  onChange={(event) => setClaimPhone(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
              <label className="block font-medium text-slate-700">
                {isRtl ? 'وصف المشكلة *' : 'Issue Description *'}
                <textarea
                  rows={3}
                  required
                  value={claimIssue}
                  onChange={(event) => setClaimIssue(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>
            <footer className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
              <button
                type="button"
                onClick={() => setClaimModalTarget(null)}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={claimSaving}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {claimSaving ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ المطالبة' : 'Submit Claim')}
              </button>
            </footer>
          </form>
        </div>
      )}

      {editingClaim && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/50 p-3"
          onClick={(event) => {
            if (event.target === event.currentTarget && !editSaving) setEditingClaim(null);
          }}
        >
          <form
            onSubmit={handleUpdateClaim}
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-bold text-slate-900">
                {editingClaim.claimNumber} · {editingClaim.productName}
              </h2>
              <button
                type="button"
                onClick={() => setEditingClaim(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="space-y-3 p-4 text-xs">
              <label className="block font-medium text-slate-700">
                {isRtl ? 'الحالة' : 'Status'}
                <select
                  value={editStatus}
                  onChange={(event) => setEditStatus(event.target.value as WarrantyClaimStatus)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="open">{claimStatusLabel('open')}</option>
                  <option value="in_progress">{claimStatusLabel('in_progress')}</option>
                  <option value="resolved">{claimStatusLabel('resolved')}</option>
                  <option value="replaced">{claimStatusLabel('replaced')}</option>
                  <option value="rejected">{claimStatusLabel('rejected')}</option>
                </select>
              </label>
              <label className="block font-medium text-slate-700">
                {isRtl ? 'ملاحظات الحل / الصيانة' : 'Resolution / Repair Notes'}
                <textarea
                  rows={3}
                  value={editResolution}
                  onChange={(event) => setEditResolution(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>
            <footer className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
              <button
                type="button"
                onClick={() => setEditingClaim(null)}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {editSaving ? (isRtl ? 'جاري التحديث...' : 'Updating...') : (isRtl ? 'حفظ التغييرات' : 'Save Changes')}
              </button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
};
