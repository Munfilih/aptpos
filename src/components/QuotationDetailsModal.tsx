import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  List,
  ListOrdered,
  Plus,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type {
  QuotationExtraSection,
  QuotationListMarkerType,
  QuotationSectionPlacement,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';

interface QuotationDetailsModalProps {
  sections: QuotationExtraSection[];
  onSave: (nextSections: QuotationExtraSection[]) => void;
  onClose: () => void;
}

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export function formatQuotationMarker(type: QuotationListMarkerType, index: number): string {
  if (type === 'none') return '';
  if (type === 'bullet') return '•';
  if (type === 'number') return `${index + 1}.`;
  // 'alpha': A., B., ... Z., AA.
  let n = index;
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `${letters}.`;
}

const MARKER_OPTIONS: Array<{
  value: QuotationListMarkerType;
  label: string;
  labelAr: string;
  sample: string;
}> = [
  { value: 'number', label: '1, 2, 3', labelAr: 'أرقام 1، 2', sample: '1.' },
  { value: 'alpha', label: 'A, B, C', labelAr: 'أحرف A، B', sample: 'A.' },
  { value: 'bullet', label: 'Bullets', labelAr: 'نقاط', sample: '•' },
  { value: 'none', label: 'Plain', labelAr: 'بدون', sample: '—' },
];

export const QuotationDetailsModal: React.FC<QuotationDetailsModalProps> = ({
  sections,
  onSave,
  onClose,
}) => {
  const { isRtl } = useLanguage();
  const [draft, setDraft] = useState<QuotationExtraSection[]>(() =>
    sections.map((s) => ({
      ...s,
      subSections: s.subSections.map((sub) => ({ ...sub })),
    }))
  );

  const addSection = (preset?: Partial<QuotationExtraSection>) => {
    setDraft((prev) => [
      ...prev,
      {
        id: makeId(),
        placement: preset?.placement ?? 'after',
        heading: preset?.heading ?? '',
        description: preset?.description ?? '',
        headingType: preset?.headingType ?? 'number',
        subHeadingType: preset?.subHeadingType ?? 'alpha',
        subSections:
          preset?.subSections?.map((sub) => ({ ...sub, id: makeId() })) ?? [],
      },
    ]);
  };

  const updateSection = (id: string, patch: Partial<QuotationExtraSection>) => {
    setDraft((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.length) return;
    setDraft((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeSection = (id: string) => {
    setDraft((prev) => prev.filter((s) => s.id !== id));
  };

  const addSubSection = (sectionId: string) => {
    setDraft((prev) =>
      prev.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              subSections: [
                ...s.subSections,
                { id: makeId(), subHeading: '', description: '' },
              ],
            }
          : s
      )
    );
  };

  const updateSubSection = (
    sectionId: string,
    subId: string,
    patch: { subHeading?: string; description?: string }
  ) => {
    setDraft((prev) =>
      prev.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              subSections: s.subSections.map((sub) =>
                sub.id === subId ? { ...sub, ...patch } : sub
              ),
            }
          : s
      )
    );
  };

  const removeSubSection = (sectionId: string, subId: string) => {
    setDraft((prev) =>
      prev.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              subSections: s.subSections.filter((sub) => sub.id !== subId),
            }
          : s
      )
    );
  };

  const beforePreview = draft.filter((s) => s.placement === 'before');
  const afterPreview = draft.filter((s) => s.placement === 'after');

  const renderPreviewBlock = (
    items: QuotationExtraSection[],
    title: string
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
        <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
          {title}
        </div>
        {items.map((sec, sIdx) => {
          const hMarker = formatQuotationMarker(sec.headingType, sIdx);
          return (
            <div key={sec.id} className="space-y-1 border-l-2 border-blue-600 pl-2.5">
              <div className="text-xs font-bold text-slate-900">
                {hMarker ? `${hMarker} ` : ''}
                {sec.heading || (isRtl ? 'عنوان القسم' : 'Section Heading')}
              </div>
              {sec.description && (
                <div className="whitespace-pre-line text-[11px] text-slate-600">
                  {sec.description}
                </div>
              )}
              {sec.subSections.length > 0 && (
                <div className="mt-1 space-y-1 pl-3">
                  {sec.subSections.map((sub, subIdx) => {
                    const subMarker = formatQuotationMarker(sec.subHeadingType, subIdx);
                    return (
                      <div key={sub.id} className="text-[11px]">
                        <span className="font-semibold text-slate-800">
                          {subMarker ? `${subMarker} ` : ''}
                          {sub.subHeading || (isRtl ? 'عنوان فرعي' : 'Sub-heading')}
                        </span>
                        {sub.description && (
                          <div className="whitespace-pre-line pl-3 text-[10.5px] text-slate-500">
                            {sub.description}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[145] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quotation-details-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 id="quotation-details-modal-title" className="text-sm font-bold text-slate-900">
                {isRtl ? 'تفاصيل إضافية لعرض السعر' : 'Quotation Extra Details'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {isRtl
                  ? 'أضف عناوين وأقسام فرعية تظهر قبل أو بعد جدول الأصناف'
                  : 'Add headings, descriptions & sub-headings before or after the item table'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isRtl ? 'إغلاق' : 'Close'}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Quick-start presets */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-5 py-2.5">
          <span className="text-[11px] font-semibold text-slate-500">
            {isRtl ? 'إضافة سريعة:' : 'Quick Add:'}
          </span>
          <button
            type="button"
            onClick={() =>
              addSection({
                placement: 'before',
                heading: isRtl ? 'نطاق العمل' : 'Scope of Work',
                description: isRtl
                  ? 'يشمل عرض السعر التوريد والتركيب وفق المواصفات المعتمدة.'
                  : 'This quotation covers supply and delivery as per the approved specifications.',
                headingType: 'number',
                subHeadingType: 'alpha',
                subSections: [
                  {
                    id: '',
                    subHeading: isRtl ? 'المواصفات الفنية' : 'Technical Specifications',
                    description: isRtl ? 'مواد أصلية معتمدة مع ضمان المصنع.' : 'Certified materials with standard manufacturer warranty.',
                  },
                ],
              })
            }
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
          >
            <Plus className="h-3 w-3" />
            <span>{isRtl ? 'نطاق العمل (قبل الجدول)' : 'Scope of Work (Before)'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              addSection({
                placement: 'after',
                heading: isRtl ? 'الشروط والأحكام' : 'Terms & Conditions',
                description: '',
                headingType: 'number',
                subHeadingType: 'bullet',
                subSections: [
                  {
                    id: '',
                    subHeading: isRtl ? 'الدفع والتسليم' : 'Payment & Delivery',
                    description: isRtl ? '50% دفعة مقدمة و50% عند التسليم.' : '50% advance upon confirmation, 50% on delivery.',
                  },
                ],
              })
            }
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Plus className="h-3 w-3" />
            <span>{isRtl ? 'الشروط والأحكام (بعد الجدول)' : 'Terms & Conditions (After)'}</span>
          </button>
          <button
            type="button"
            onClick={() => addSection()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Plus className="h-3 w-3" />
            <span>{isRtl ? 'قسم فارغ' : 'Blank Section'}</span>
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
          {/* Editor Column */}
          <div className="space-y-3 overflow-y-auto p-4 lg:col-span-7">
            {draft.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 py-14 text-center">
                <ListOrdered className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-xs font-semibold text-slate-600">
                  {isRtl ? 'لا توجد تفاصيل إضافية بعد' : 'No extra details added yet'}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {isRtl
                    ? 'استخدم أزرار الإضافة السريعة بالأعلى لإنشاء عناوين وأقسام فرعية'
                    : 'Use the Quick Add buttons above to add headings before or after the item table'}
                </p>
              </div>
            ) : (
              draft.map((sec, idx) => (
                <div
                  key={sec.id}
                  className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        #{idx + 1}
                      </span>
                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                        {(['before', 'after'] as QuotationSectionPlacement[]).map((pos) => (
                          <button
                            key={pos}
                            type="button"
                            onClick={() => updateSection(sec.id, { placement: pos })}
                            className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                              sec.placement === pos
                                ? 'bg-blue-700 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {pos === 'before'
                              ? (isRtl ? 'قبل الجدول' : 'Before Table')
                              : (isRtl ? 'بعد الجدول' : 'After Table')}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSection(idx, -1)}
                        className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                        title="Move Up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.length - 1}
                        onClick={() => moveSection(idx, 1)}
                        className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                        title="Move Down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSection(sec.id)}
                        className="rounded border border-red-200 bg-red-50 p-1 text-red-600 hover:bg-red-100"
                        title="Remove Section"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Marker Style Pickers */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <span className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        <Type className="h-3 w-3" />
                        {isRtl ? 'نمط العنوان' : 'Heading Type'}
                      </span>
                      <div className="grid grid-cols-4 gap-1">
                        {MARKER_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => updateSection(sec.id, { headingType: opt.value })}
                            className={`rounded border px-1.5 py-1 text-[10px] font-semibold ${
                              sec.headingType === opt.value
                                ? 'border-blue-600 bg-blue-50 text-blue-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {isRtl ? opt.labelAr : opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        <List className="h-3 w-3" />
                        {isRtl ? 'نمط العنوان الفرعي' : 'Sub-heading Type'}
                      </span>
                      <div className="grid grid-cols-4 gap-1">
                        {MARKER_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => updateSection(sec.id, { subHeadingType: opt.value })}
                            className={`rounded border px-1.5 py-1 text-[10px] font-semibold ${
                              sec.subHeadingType === opt.value
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {isRtl ? opt.labelAr : opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Heading & Description */}
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={sec.heading}
                      onChange={(e) => updateSection(sec.id, { heading: e.target.value })}
                      placeholder={isRtl ? 'العنوان الرئيسي...' : 'Heading title...'}
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      value={sec.description}
                      onChange={(e) => updateSection(sec.id, { description: e.target.value })}
                      placeholder={isRtl ? 'وصف القسم (اختياري)...' : 'Section description (optional)...'}
                      className="w-full resize-y rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  {/* Sub-headings */}
                  <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        {isRtl ? 'العناوين الفرعية' : 'Sub-headings'}
                      </span>
                      <button
                        type="button"
                        onClick={() => addSubSection(sec.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-50"
                      >
                        <Plus className="h-3 w-3" />
                        <span>{isRtl ? 'إضافة فرعي' : 'Add Sub-heading'}</span>
                      </button>
                    </div>
                    {sec.subSections.map((sub, subIdx) => (
                      <div key={sub.id} className="flex items-start gap-2 rounded-md border border-slate-200 bg-white p-2">
                        <span className="mt-1.5 w-5 shrink-0 text-center font-mono text-[10px] font-bold text-slate-500">
                          {formatQuotationMarker(sec.subHeadingType, subIdx) || '·'}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <input
                            type="text"
                            value={sub.subHeading}
                            onChange={(e) =>
                              updateSubSection(sec.id, sub.id, { subHeading: e.target.value })
                            }
                            placeholder={isRtl ? 'العنوان الفرعي...' : 'Sub-heading...'}
                            className="w-full rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                          <textarea
                            rows={2}
                            value={sub.description}
                            onChange={(e) =>
                              updateSubSection(sec.id, sub.id, { description: e.target.value })
                            }
                            placeholder={isRtl ? 'وصف العنوان الفرعي...' : 'Sub-heading description...'}
                            className="w-full resize-y rounded border border-slate-200 px-2.5 py-1 text-[11px] text-slate-700 focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => removeSubSection(sec.id, sub.id)}
                          className="mt-1 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Remove sub-heading"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Live Layout Preview Column */}
          <div className="hidden flex-col border-l border-slate-200 bg-slate-50/80 p-4 lg:col-span-5 lg:flex">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isRtl ? 'معاينة الترتيب في الطباعة' : 'Print Layout Preview'}
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto">
              {renderPreviewBlock(
                beforePreview,
                isRtl ? 'قبل جدول الأصناف' : 'Before Item Table'
              )}
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-100/80 px-3 py-3 text-center text-[11px] font-semibold text-slate-500">
                {isRtl ? '── جدول الأصناف والأسعار ──' : '── Quotation Items Table ──'}
              </div>
              {renderPreviewBlock(
                afterPreview,
                isRtl ? 'بعد جدول الأصناف' : 'After Item Table'
              )}
            </div>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="text-[11px] text-slate-500">
            {draft.length}{' '}
            {isRtl ? 'قسم' : draft.length === 1 ? 'section' : 'sections'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {isRtl ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
              className="rounded-lg bg-blue-700 px-5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              {isRtl ? 'حفظ التفاصيل' : 'Apply Details'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
