import React from 'react';
import type { PrintDocumentData } from './types';
import type { QuotationExtraSection } from '../types/pos';
import { formatQuotationMarker } from '../components/QuotationDetailsModal';
import { getCompanyAddressLines } from './address';

const TEXT_FONT =
  '"SaudiRiyalSymbol", "Cairo", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, Arial, sans-serif';
const DIGIT_FONT =
  '"SaudiRiyalSymbol", "Plus Jakarta Sans", "Cairo", -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, Arial, sans-serif';

const PALETTE = {
  navy: '#1e3a8a',
  navyDark: '#1b3175',
  softBlue: '#eff6ff',
  softBlueBorder: '#bfdbfe',
  text: '#0f172a',
  muted: '#475569',
  subtext: '#64748b',
  border: '#cbd5e1',
  borderLight: '#e2e8f0',
  white: '#ffffff',
  amberBg: '#fffbeb',
  amberBorder: '#fde68a',
  amberText: '#92400e',
};

const ARABIC_REGEX = /[\u0600-\u06FF]/;
const MONO_LABEL_REGEX = /vat|cr|tax|date|valid|rate|amount|total|ضريب|تاريخ|صالح|السعر|المبلغ|الإجمالي/i;

const InfoCell: React.FC<{
  label: string;
  value: string;
  accent?: boolean;
  compact?: boolean;
}> = ({ label, value, accent = false, compact = false }) => {
  const isMono = MONO_LABEL_REGEX.test(label);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
      <span
        style={{
          fontSize: compact ? '7px' : '7.5px',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: PALETTE.subtext,
          fontWeight: 700,
        }}
      >
        <bdi dir="auto">{label}</bdi>
      </span>
      <span
        style={{
          fontSize: compact ? '9px' : '9.8px',
          fontWeight: 700,
          fontFamily: isMono ? DIGIT_FONT : TEXT_FONT,
          color: accent ? PALETTE.amberText : PALETTE.text,
          wordBreak: 'break-word',
        }}
      >
        <bdi dir="auto">{value || '—'}</bdi>
      </span>
    </div>
  );
};

export const QuotationTemplate: React.FC<{
  data: PrintDocumentData;
  format: 'A4' | 'A5' | 'Custom' | '80mm' | '58mm';
}> = ({ data, format }) => {
  const isRtl = data.direction === 'rtl';
  const isMulti = Boolean(data.multiLanguage);
  const enableEnglish = data.enableEnglish !== false;
  const enableArabic = data.enableArabic !== false;
  const showEnglishHeader = enableEnglish || !enableArabic;
  const showArabicHeader = enableArabic;
  const compact = format === 'A5' || format === 'Custom';
  const lbl = (en: string, ar: string) =>
    isMulti ? `${en} / ${ar}` : isRtl ? ar : en;

  const validUntil = data.fields.find((f) => /^(valid until|صالح حتى)/i.test(f.label.trim()));
  const notes = data.fields.find((f) => /^(notes|ملاحظات)/i.test(f.label.trim()));
  const cashier = data.fields.find((f) => /^(cashier|الكاشير)/i.test(f.label.trim()));
  const customerName = data.fields.find((f) => /^(customer|العميل)(\s*\/|$)/i.test(f.label.trim()));
  const used = new Set([validUntil, notes, cashier, customerName].filter(Boolean));
  const partyDetails = data.fields.filter((f) => !used.has(f));

  const grand = data.totals[data.totals.length - 1];
  const otherTotals = data.totals.slice(0, -1);
  const numericCols = new Set(data.numericColumns ?? []);

  const companyAddressLines = getCompanyAddressLines(data);

  const businessDetails = [
    { labelEn: 'Phone', labelAr: 'الهاتف', value: data.companyPhone, mono: true },
    { labelEn: 'Email', labelAr: 'البريد', value: data.companyEmail, mono: false },
    { labelEn: 'VAT No.', labelAr: 'الرقم الضريبي', value: data.companyTaxId, mono: true },
    { labelEn: 'CR No.', labelAr: 'السجل التجاري', value: data.companyCrNumber, mono: true },
  ].filter((d) => Boolean(d.value));

  const logoWidthMm = Math.min(38, Math.max(12, Number(data.logoSizeMm || 22)));
  const titleText = data.title || lbl('Sales Quotation', 'عرض سعر');
  const beforeSections = (data.quotationSections || []).filter((s) => s.placement === 'before');
  const afterSections = (data.quotationSections || []).filter((s) => s.placement === 'after');

  const renderExtraSections = (sections: QuotationExtraSection[]) => {
    if (sections.length === 0) return null;
    return (
      <section style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
        {sections.map((sec, sIdx) => {
          const hMarker = formatQuotationMarker(sec.headingType, sIdx);
          return (
            <div
              key={sec.id}
              style={{
                border: `1px solid ${PALETTE.borderLight}`,
                borderLeft: isRtl ? undefined : `3px solid ${PALETTE.navy}`,
                borderRight: isRtl ? `3px solid ${PALETTE.navy}` : undefined,
                borderRadius: '5px',
                padding: compact ? '7px 10px' : '8px 12px',
                background: '#fafcff',
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              }}
            >
              {(sec.heading || hMarker) && (
                <div
                  style={{
                    fontSize: compact ? '10px' : '10.8px',
                    fontWeight: 800,
                    color: PALETTE.navyDark,
                    marginBottom: sec.description || sec.subSections.length ? '3px' : 0,
                  }}
                >
                  <bdi dir="auto">
                    {hMarker ? `${hMarker} ` : ''}
                    {sec.heading}
                  </bdi>
                </div>
              )}
              {sec.description && (
                <div
                  style={{
                    fontSize: compact ? '9px' : '9.5px',
                    color: PALETTE.muted,
                    whiteSpace: 'pre-line',
                    marginBottom: sec.subSections.length ? '5px' : 0,
                  }}
                >
                  <bdi dir="auto">{sec.description}</bdi>
                </div>
              )}
              {sec.subSections.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    paddingInlineStart: '12px',
                    marginTop: '3px',
                  }}
                >
                  {sec.subSections.map((sub, subIdx) => {
                    const subMarker = formatQuotationMarker(sec.subHeadingType, subIdx);
                    return (
                      <div key={sub.id} style={{ fontSize: compact ? '8.8px' : '9.3px' }}>
                        {sub.subHeading && (
                          <div style={{ fontWeight: 700, color: PALETTE.text }}>
                            <bdi dir="auto">
                              {subMarker ? `${subMarker} ` : ''}
                              {sub.subHeading}
                            </bdi>
                          </div>
                        )}
                        {sub.description && (
                          <div
                            style={{
                              color: PALETTE.muted,
                              whiteSpace: 'pre-line',
                              paddingInlineStart: sub.subHeading ? '12px' : 0,
                            }}
                          >
                            <bdi dir="auto">
                              {!sub.subHeading && subMarker ? `${subMarker} ` : ''}
                              {sub.description}
                            </bdi>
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
      </section>
    );
  };

  return (
    <div
      data-print-document
      dir={isMulti ? 'ltr' : isRtl ? 'rtl' : 'ltr'}
      style={{
        boxSizing: 'border-box',
        width: '100%',
        maxWidth: '100%',
        margin: '0 auto',
        background: PALETTE.white,
        color: PALETTE.text,
        fontFamily: TEXT_FONT,
        fontSize: compact ? '9.5px' : '10.5px',
        lineHeight: 1.4,
        overflowWrap: 'anywhere',
      }}
    >
      {/* ── BUSINESS HEADER (ENGLISH | LOGO | ARABIC) ── */}
      <header
        style={{
          paddingBottom: '9px',
          borderBottom: `2.5px solid ${PALETTE.navy}`,
          marginBottom: '10px',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: data.companyLogo
              ? showEnglishHeader && showArabicHeader
                ? 'minmax(0, 1fr) auto minmax(0, 1fr)'
                : 'minmax(0, 1fr) auto'
              : showEnglishHeader && showArabicHeader
                ? 'minmax(0, 1fr) minmax(0, 1fr)'
                : 'minmax(0, 1fr)',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          {showEnglishHeader && (
            <div dir="ltr" style={{ minWidth: 0 }}>
              <div style={{ fontSize: compact ? '12.5px' : '14.5px', fontWeight: 800, color: PALETTE.navyDark, lineHeight: 1.2 }}>
                <bdi dir="ltr">{data.companyName}</bdi>
              </div>
              <div style={{ marginTop: '3px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
                {companyAddressLines.map((line, index) => (
                  <div key={`english-company-address-${index}`} style={{ fontSize: '8px', color: PALETTE.subtext, lineHeight: 1.25 }}>
                    {index === 0 && <span>Address: </span>}
                    <bdi dir="auto" style={{ color: PALETTE.muted }}>{line}</bdi>
                  </div>
                ))}
                {businessDetails.map((d) => (
                  <div key={d.labelEn} style={{ fontSize: '8px', color: PALETTE.subtext, lineHeight: 1.25 }}>
                    <span>{d.labelEn}:</span>{' '}
                    <bdi dir="auto" style={{ fontFamily: d.mono ? DIGIT_FONT : undefined, color: PALETTE.muted }}>
                      {d.value}
                    </bdi>
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.companyLogo && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <img
                src={data.companyLogo}
                alt=""
                style={{
                  display: 'block',
                  maxWidth: `${logoWidthMm}mm`,
                  maxHeight: `${Math.round(logoWidthMm * 0.72)}mm`,
                  objectFit: 'contain',
                }}
              />
            </div>
          )}

          {showArabicHeader && (
            <div
              dir="rtl"
              style={{
                minWidth: 0,
                textAlign: 'right',
              }}
            >
              {data.companyNameAr && (
                <div style={{ fontSize: compact ? '12.5px' : '14.5px', fontWeight: 800, color: PALETTE.navyDark, lineHeight: 1.2 }}>
                  <bdi dir="rtl">{data.companyNameAr}</bdi>
                </div>
              )}
              <div style={{ marginTop: '3px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
                {companyAddressLines.map((line, index) => (
                  <div key={`arabic-company-address-${index}`} style={{ fontSize: '8px', color: PALETTE.subtext, lineHeight: 1.25 }}>
                    {index === 0 && <span>العنوان: </span>}
                    <bdi dir="auto" style={{ color: PALETTE.muted }}>{line}</bdi>
                  </div>
                ))}
                {businessDetails.map((d) => (
                  <div key={d.labelAr} style={{ fontSize: '8px', color: PALETTE.subtext, lineHeight: 1.25 }}>
                    <span>{d.labelAr}:</span>{' '}
                    <bdi dir="auto" style={{ fontFamily: d.mono ? DIGIT_FONT : undefined, color: PALETTE.muted }}>
                      {d.value}
                    </bdi>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* ── QUOTATION TITLE & METADATA BANNER ── */}
      <section
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '14px',
          background: PALETTE.softBlue,
          border: `1px solid ${PALETTE.softBlueBorder}`,
          borderRadius: '6px',
          padding: compact ? '8px 11px' : '10px 14px',
          marginBottom: '10px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: compact ? '14px' : '17px',
              fontWeight: 900,
              color: PALETTE.navy,
              letterSpacing: '0.02em',
              lineHeight: 1.15,
            }}
          >
            <bdi dir="auto">{titleText}</bdi>
          </div>
          <div style={{ marginTop: '3px', fontSize: '8.5px', color: PALETTE.muted, fontWeight: 600 }}>
            {lbl('Formal Price Proposal', 'عرض سعر رسمي')}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: compact ? '10px' : '16px',
            flexShrink: 0,
          }}
        >
          <InfoCell label={lbl('Quotation No.', 'رقم العرض')} value={`# ${data.number || ''}`} compact={compact} />
          <InfoCell label={lbl('Date', 'التاريخ')} value={data.date || ''} compact={compact} />
          {validUntil && (
            <InfoCell label={validUntil.label} value={validUntil.value} accent compact={compact} />
          )}
          {cashier && (
            <InfoCell label={cashier.label} value={cashier.value} compact={compact} />
          )}
        </div>
      </section>

      {/* ── CUSTOMER / PREPARED FOR CARD ── */}
      <section
        style={{
          border: `1px solid ${PALETTE.border}`,
          borderRadius: '6px',
          padding: compact ? '8px 10px' : '9px 12px',
          marginBottom: '10px',
          background: PALETTE.white,
        }}
      >
        <div
          style={{
            fontSize: '7.5px',
            fontWeight: 800,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: PALETTE.navy,
            marginBottom: '6px',
          }}
        >
          {lbl('Prepared For', 'مقدم إلى العميل')}
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
            gap: '8px 14px',
          }}
        >
          <InfoCell
            label={customerName?.label || lbl('Customer', 'العميل')}
            value={customerName?.value || '—'}
            compact={compact}
          />
          {partyDetails.map((field, index) => (
            <InfoCell
              key={`${field.label}-${index}`}
              label={field.label}
              value={field.value}
              compact={compact}
            />
          ))}
        </div>
      </section>

      {/* ── EXTRA DETAILS (BEFORE ITEM TABLE) ── */}
      {renderExtraSections(beforeSections)}

      {/* ── LINE ITEMS TABLE ── */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '12px' }}>
        <thead>
          <tr
            style={{
              background: PALETTE.softBlue,
              borderTop: `1.5px solid ${PALETTE.navy}`,
              borderBottom: `1.5px solid ${PALETTE.navy}`,
            }}
          >
            {data.columns.map((col, index) => {
              const isNum = numericCols.has(index);
              return (
                <th
                  key={`${col}-${index}`}
                  style={{
                    padding: compact ? '5.5px 6px' : '6.5px 8px',
                    fontSize: compact ? '8.5px' : '9px',
                    fontWeight: 800,
                    color: PALETTE.navyDark,
                    textAlign: isNum ? (isRtl ? 'left' : 'right') : isRtl ? 'right' : 'left',
                    width: index === 0 ? '28px' : undefined,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <bdi dir="auto">{col}</bdi>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row, rowIndex) => (
            <tr
              key={rowIndex}
              style={{
                background: rowIndex % 2 === 1 ? '#f8fafc' : PALETTE.white,
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              }}
            >
              {row.values.map((value, colIndex) => {
                const isNum = numericCols.has(colIndex);
                const isLast = colIndex === row.values.length - 1;
                const isAr = ARABIC_REGEX.test(value);
                return (
                  <td
                    key={colIndex}
                    dir={isAr ? 'auto' : 'ltr'}
                    style={{
                      padding: compact ? '5.5px 6px' : '6.5px 8px',
                      borderBottom: `1px solid ${PALETTE.borderLight}`,
                      fontSize: compact ? '9px' : '9.8px',
                      fontFamily: isNum ? DIGIT_FONT : TEXT_FONT,
                      fontVariantNumeric: isNum ? 'tabular-nums' : undefined,
                      textAlign: isNum ? (isRtl ? 'left' : 'right') : isRtl ? 'right' : 'left',
                      whiteSpace: isNum ? 'nowrap' : 'pre-line',
                      fontWeight: isLast ? 700 : colIndex === 1 ? 600 : 400,
                      color: isLast ? PALETTE.navyDark : PALETTE.text,
                    }}
                  >
                    <bdi dir="auto">{value}</bdi>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {/* ── NOTES & TOTALS SUMMARY ── */}
      <section
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '16px',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          {notes && (
            <div
              style={{
                border: `1px solid ${PALETTE.borderLight}`,
                borderLeft: `3px solid ${PALETTE.navy}`,
                borderRadius: '4px',
                padding: '7px 10px',
                background: '#f8fafc',
              }}
            >
              <div
                style={{
                  fontSize: '7.5px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: PALETTE.navy,
                  marginBottom: '3px',
                }}
              >
                {lbl('Terms & Notes', 'الشروط والملاحظات')}
              </div>
              <div style={{ fontSize: '9px', color: PALETTE.muted, whiteSpace: 'pre-line' }}>
                <bdi dir="auto">{notes.value}</bdi>
              </div>
            </div>
          )}
        </div>

        <div
          style={{
            width: compact ? '195px' : '240px',
            flexShrink: 0,
            border: `1px solid ${PALETTE.border}`,
            borderRadius: '6px',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: '6px 10px', background: PALETTE.white }}>
            {otherTotals.map((t, index) => (
              <div
                key={`${t.label}-${index}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '3px 0',
                  borderBottom:
                    index < otherTotals.length - 1 ? `1px solid ${PALETTE.borderLight}` : 'none',
                  fontSize: compact ? '9px' : '9.5px',
                }}
              >
                <span style={{ color: PALETTE.muted, fontWeight: 600 }}>{t.label}</span>
                <span
                  style={{
                    fontFamily: DIGIT_FONT,
                    fontVariantNumeric: 'tabular-nums',
                    fontWeight: 700,
                    color: PALETTE.text,
                  }}
                >
                  {t.value}
                </span>
              </div>
            ))}
          </div>
          {grand && (
            <div
              style={{
                background: PALETTE.navyDark,
                color: PALETTE.white,
                padding: '7px 10px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontWeight: 800,
                fontSize: compact ? '10.5px' : '11.5px',
              }}
            >
              <span>{grand.label}</span>
              <span style={{ fontFamily: DIGIT_FONT, fontVariantNumeric: 'tabular-nums' }}>
                {grand.value}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* ── EXTRA DETAILS (AFTER ITEM TABLE) ── */}
      <div style={{ marginTop: '12px' }}>{renderExtraSections(afterSections)}</div>

      {/* ── SIGNATURES & FOOTER ── */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '28px',
          marginTop: compact ? '20px' : '28px',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        {[
          lbl('Customer Acceptance (Sign & Stamp)', 'موافقة العميل (التوقيع والختم)'),
          lbl('Authorized Signature', 'التوقيع المعتمد'),
        ].map((label) => (
          <div key={label}>
            <div style={{ borderBottom: `1px solid ${PALETTE.border}`, height: compact ? '22px' : '30px' }} />
            <div style={{ marginTop: '4px', fontSize: '8px', color: PALETTE.subtext, textAlign: 'center', fontWeight: 600 }}>
              {label}
            </div>
          </div>
        ))}
      </section>

      <footer
        style={{
          marginTop: '12px',
          paddingTop: '7px',
          borderTop: `1px solid ${PALETTE.borderLight}`,
          textAlign: 'center',
          color: PALETTE.subtext,
          fontSize: '8px',
        }}
      >
        <div>
          {lbl(
            'This quotation is a price proposal only, not a tax invoice, and does not reserve stock.',
            'عرض السعر هذا عرض أسعار فقط، وليس فاتورة ضريبية ولا يحجز المخزون.'
          )}
        </div>
        {data.footer && <div style={{ marginTop: '2px', fontWeight: 600 }}>{data.footer}</div>}
      </footer>
    </div>
  );
};
