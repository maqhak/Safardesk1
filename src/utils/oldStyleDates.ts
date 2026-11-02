/**
 * Old-style (Bin Hamid legacy) date handling.
 *
 * The legacy panels use SIMPLE TEXT BOXES for dates — never a calendar
 * picker. Two notations, exactly like the legacy forms:
 *   - Header / RF dates: typed as DDMMYYYY (e.g. 24102026) and reformatted
 *     to DD-MM-YYYY on blur (legacy inv_date1 / val_date1 behaviour).
 *   - Sector dates: typed as DDMMMYY (e.g. 02JAN26), kept exactly as typed.
 *
 * SafarDesk storage stays ISO (YYYY-MM-DD) so lists, reports and the
 * ledger keep working; the raw typed strings are kept in oldStyle.
 */

const MONTHS: Record<string, string> = {
  JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
};

/** On-blur reformat for header/RF date boxes: 24102026 → 24-10-2026. */
export function formatHeaderDateOnBlur(value: string): string {
  const v = value.trim();
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 2)}-${v.slice(2, 4)}-${v.slice(4)}`;
  return v;
}

/** Parse any legacy date notation to ISO YYYY-MM-DD ('' when unparseable). */
export function parseDateToISO(value: string): string {
  const v = value.trim().toUpperCase();
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  let m = v.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  if (/^\d{8}$/.test(v)) return `${v.slice(4)}-${v.slice(2, 4)}-${v.slice(0, 2)}`;
  m = v.match(/^(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})$/);
  if (m) return `20${m[3]}-${MONTHS[m[2]]}-${m[1]}`;
  return '';
}

/** ISO YYYY-MM-DD → DD-MM-YYYY for display in the old-style boxes. */
export function isoToDisplay(iso: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso || '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Sector text like "ISB DXB" → { fromIata, toIata }. */
export function parseSectorText(text: string): { fromIata: string; toIata: string } {
  const parts = text.trim().toUpperCase().split(/[\s\-/]+/).filter(Boolean);
  return { fromIata: parts[0] || '', toIata: parts[1] || '' };
}

/** Minimal AirportRef for a bare IATA code typed in a sector box. */
export function airportRefFor(iata: string) {
  const code = (iata || '').trim().toUpperCase();
  return { iata: code, city: code, name: code, country: '' };
}
