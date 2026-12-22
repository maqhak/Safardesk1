import { fetchAgents } from './agentService';
import { fetchLedgerAccounts } from './accountingService';
import { fetchVendors } from './masterService';
import { fetchVisas, VisaDoc } from './visaService';
import { fetchVisaDistributions, fetchVisaInvoices } from './visaDistributionService';
import { AgentDoc } from '../types/agent';
import { LedgerAccountDoc } from '../types/accounting';
import { VendorDoc } from '../types/master';
import { VisaDistributionDoc, VisaInvoiceDoc } from '../types/visaDistribution';

/**
 * Complete MoFA report (F&S support request, 22/12/2026): every uploaded visa
 * in ONE Excel / ONE PDF — which customer each visa went to, its Payable and
 * Receivable amounts, and the exchange rates (ROE) applied. Undistributed
 * visas are included with customer/amount/rate left blank (never guessed).
 */

export interface MofaReportRow {
  serial: number;
  pilgrimName: string;
  passportNumber: string;
  nationality: string;
  gender: string;
  age: string;
  groupCode: string;
  groupName: string;
  visaIssueDate: string; // DD/MM/YYYY
  status: string;
  customer: string;
  customerCode: string;
  vvNo: string;
  packageType: string;
  payableSAR: number | null;
  payableROE: number | null;
  payablePKR: number | null;
  receivableSAR: number | null;
  receivableROE: number | null;
  receivablePKR: number | null;
  vendor: string;
}

export interface MofaReportTotals {
  totalVisas: number;
  distributed: number;
  undistributed: number;
  payableSAR: number;
  payablePKR: number;
  receivableSAR: number;
  receivablePKR: number;
}

function fmtDateDMY(iso?: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || '');
}

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n !== 0 ? n : null;
}

function pkr(sar: number | null, roe: number | null): number | null {
  if (sar === null || roe === null) return null;
  return Math.round(sar * roe * 100) / 100;
}

export function buildMofaReportRows(
  visas: VisaDoc[],
  distributions: VisaDistributionDoc[],
  invoices: VisaInvoiceDoc[],
  agents: AgentDoc[],
  vendors: VendorDoc[],
  ledgerAccounts: LedgerAccountDoc[] = []
): MofaReportRow[] {
  // Customer name/code lookup: agent doc id, its ledger id, and ledger title.
  const customerByKey = new Map<string, { name: string; code: string }>();
  agents.forEach((a) => {
    const entry = { name: a.companyName || '', code: a.agentCode || '' };
    if (a.id) {
      customerByKey.set(a.id, entry);
      customerByKey.set(`ledger-agent-${a.id}`, entry);
    }
    if (a.agentCode) customerByKey.set(a.agentCode, entry);
  });
  ledgerAccounts.forEach((acc) => {
    if (acc.id && acc.title && !customerByKey.has(acc.id)) {
      customerByKey.set(acc.id, { name: acc.title, code: acc.accountCode || '' });
    }
    if (acc.linkedId && acc.title && !customerByKey.has(acc.linkedId)) {
      customerByKey.set(acc.linkedId, { name: acc.title, code: acc.accountCode || '' });
    }
  });
  const resolveCustomer = (rawId?: string): { name: string; code: string } => {
    if (!rawId) return { name: '', code: '' };
    const hit = customerByKey.get(rawId) || customerByKey.get(rawId.replace(/^ledger-agent-/, ''));
    return hit || { name: '', code: '' };
  };

  const vendorById = new Map(vendors.map((v) => [v.id, v]));

  // Visa -> distribution group (precise: groups carry visaIds, prices, ROE).
  const distByVisaId = new Map<string, { dist: VisaDistributionDoc; group: VisaDistributionDoc['groups'][number] }>();
  distributions.forEach((dist) => {
    (dist.groups || []).forEach((group) => {
      (group.visaIds || []).forEach((visaId) => {
        if (!distByVisaId.has(visaId)) distByVisaId.set(visaId, { dist, group });
      });
    });
  });

  // VV lookup by distribution + customer, and a passport fallback for legacy
  // visas whose distribution record is missing.
  const invoiceByDistAgent = new Map<string, VisaInvoiceDoc>();
  const invoiceByPassport = new Map<string, { inv: VisaInvoiceDoc; line: VisaInvoiceDoc['lines'][number] }>();
  invoices
    .filter((inv) => !inv.isVoid)
    .forEach((inv) => {
      invoiceByDistAgent.set(`${inv.distributionId}::${inv.agentId}`, inv);
      (inv.lines || []).forEach((line) => {
        const key = `${(line.passportNumber || '').trim().toUpperCase()}::${(line.groupCode || '').trim().toUpperCase()}`;
        if (line.passportNumber && !invoiceByPassport.has(key)) {
          invoiceByPassport.set(key, { inv, line });
        }
      });
    });

  const sorted = [...visas].sort((a, b) => {
    const g = (a.groupCode || '').localeCompare(b.groupCode || '');
    if (g !== 0) return g;
    return (a.pilgrimName || '').localeCompare(b.pilgrimName || '');
  });

  return sorted.map((visa, i) => {
    const match = distByVisaId.get(visa.id);
    const passportKey = `${(visa.passportNumber || '').trim().toUpperCase()}::${(visa.groupCode || '').trim().toUpperCase()}`;
    const legacy = !match ? invoiceByPassport.get(passportKey) : undefined;

    let customer = { name: '', code: '' };
    let vvNo = '';
    let packageType = '';
    let payableSAR: number | null = null;
    let payableROE: number | null = null;
    let receivableSAR: number | null = null;
    let receivableROE: number | null = null;
    let vendor = visa.shirkaName || '';

    if (match) {
      const { dist, group } = match;
      customer = resolveCustomer(group.agentId);
      packageType = group.packageType || '';
      payableSAR = num(group.buyingPricePerVisa) ?? num(dist.buyingPricePerVisa);
      receivableSAR = num(group.sellingPricePerVisa);
      const inv =
        invoiceByDistAgent.get(`${dist.id}::${group.agentId}`) ||
        invoices.find(
          (x) => !x.isVoid && x.distributionId === dist.id &&
            resolveCustomer(x.agentId).name !== '' &&
            resolveCustomer(x.agentId).name === customer.name
        );
      if (inv) {
        vvNo = inv.invoiceNo || '';
        payableROE = num(group.buyROE) ?? num(inv.buyROE) ?? num(inv.exchangeRate);
        receivableROE = num(group.sellROE) ?? num(inv.sellROE) ?? num(inv.exchangeRate);
      } else {
        payableROE = num(group.buyROE);
        receivableROE = num(group.sellROE);
      }
      if (!vendor) {
        const vnd = vendorById.get(dist.vendorId);
        const shk = (vnd?.shirkas || []).find((s) => s.id === dist.shirkaId);
        vendor = vnd ? (shk ? `${vnd.name} — ${shk.name}` : vnd.name) : '';
      }
    } else if (legacy) {
      // Legacy distributed visa: customer + receivable from its VV line.
      // Payable per visa is not recorded on the VV line — left blank.
      customer = resolveCustomer(legacy.inv.agentId);
      vvNo = legacy.inv.invoiceNo || '';
      packageType = legacy.line.packageType || '';
      receivableSAR = num(legacy.line.sellingPricePerVisa) ?? num(legacy.line.lineTotalSAR);
      payableROE = num(legacy.inv.buyROE) ?? num(legacy.inv.exchangeRate);
      receivableROE = num(legacy.inv.sellROE) ?? num(legacy.inv.exchangeRate);
      if (!vendor) {
        const vnd = vendorById.get(legacy.inv.vendorId);
        vendor = vnd ? vnd.name : '';
      }
    } else if (visa.agentId) {
      customer = resolveCustomer(visa.agentId);
    }
    if (!vendor && visa.vendorId) {
      vendor = vendorById.get(visa.vendorId)?.name || '';
    }

    return {
      serial: i + 1,
      pilgrimName: visa.pilgrimName || '',
      passportNumber: visa.passportNumber || '',
      nationality: visa.nationality || '',
      gender: visa.gender || '',
      age: visa.age === undefined || visa.age === null ? '' : String(visa.age),
      groupCode: visa.groupCode || '',
      groupName: visa.groupName || '',
      visaIssueDate: fmtDateDMY(visa.visaIssueDate),
      status: visa.status === 'Distributed' ? 'Distributed' : 'Available',
      customer: customer.name,
      customerCode: customer.code,
      vvNo,
      packageType,
      payableSAR,
      payableROE,
      payablePKR: pkr(payableSAR, payableROE),
      receivableSAR,
      receivableROE,
      receivablePKR: pkr(receivableSAR, receivableROE),
      vendor,
    };
  });
}

export function mofaReportTotals(rows: MofaReportRow[]): MofaReportTotals {
  const sum = (pick: (r: MofaReportRow) => number | null) =>
    Math.round(rows.reduce((s, r) => s + (pick(r) || 0), 0) * 100) / 100;
  return {
    totalVisas: rows.length,
    distributed: rows.filter((r) => r.status === 'Distributed').length,
    undistributed: rows.filter((r) => r.status !== 'Distributed').length,
    payableSAR: sum((r) => r.payableSAR),
    payablePKR: sum((r) => r.payablePKR),
    receivableSAR: sum((r) => r.receivableSAR),
    receivablePKR: sum((r) => r.receivablePKR),
  };
}

/** Fetch everything fresh and build the complete report rows. */
export async function fetchMofaReportRows(): Promise<MofaReportRow[]> {
  const [visas, distributions, invoices, agents, vendors, ledgerAccounts] = await Promise.all([
    fetchVisas(),
    fetchVisaDistributions().catch(() => []),
    fetchVisaInvoices().catch(() => []),
    fetchAgents().catch(() => []),
    fetchVendors().catch(() => []),
    fetchLedgerAccounts().catch(() => []),
  ]);
  return buildMofaReportRows(visas, distributions, invoices, agents, vendors, ledgerAccounts);
}

const HEADERS = [
  'S#', 'Mutamer Name', 'Passport No', 'Nationality', 'Gender', 'Age',
  'Group Code', 'Group Name', 'Visa Issue Date', 'Status',
  'Customer', 'Customer Code', 'VV No', 'Package',
  'Payable Amount (SAR)', 'Payable ROE (1 SAR = PKR)', 'Payable Amount (PKR)',
  'Receivable Amount (SAR)', 'Receivable ROE (1 SAR = PKR)', 'Receivable Amount (PKR)',
  'Vendor / Shirka',
];

function rowCells(r: MofaReportRow): Array<string | number> {
  return [
    r.serial, r.pilgrimName, r.passportNumber, r.nationality, r.gender, r.age,
    r.groupCode, r.groupName, r.visaIssueDate, r.status,
    r.customer, r.customerCode, r.vvNo, r.packageType,
    r.payableSAR ?? '', r.payableROE ?? '', r.payablePKR ?? '',
    r.receivableSAR ?? '', r.receivableROE ?? '', r.receivablePKR ?? '',
    r.vendor,
  ];
}

function reportFileName(ext: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `MoFA-Report-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.${ext}`;
}

/** One Excel workbook: full MoFA list + summary (counts, totals, per-customer). */
export async function exportMofaReportExcel(rows: MofaReportRow[], companyName: string): Promise<void> {
  const XLSX = await import('xlsx');
  const totals = mofaReportTotals(rows);

  const aoa: Array<Array<string | number>> = [
    [`MoFA Report — ${companyName}`],
    [`Total uploaded MoFA visas: ${totals.totalVisas} (Distributed: ${totals.distributed}, Available: ${totals.undistributed})`],
    [`Generated: ${new Date().toLocaleString('en-GB')}`],
    [],
    HEADERS,
    ...rows.map(rowCells),
    [],
    [
      '', 'TOTAL', '', '', '', '', '', '', '', '',
      '', '', '', '',
      totals.payableSAR, '', totals.payablePKR,
      totals.receivableSAR, '', totals.receivablePKR,
      '',
    ],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 6 }, { wch: 26 }, { wch: 16 }, { wch: 13 }, { wch: 9 }, { wch: 7 },
    { wch: 15 }, { wch: 20 }, { wch: 14 }, { wch: 13 },
    { wch: 26 }, { wch: 13 }, { wch: 11 }, { wch: 11 },
    { wch: 17 }, { wch: 20 }, { wch: 18 },
    { wch: 19 }, { wch: 22 }, { wch: 20 },
    { wch: 26 },
  ];
  ws['!autofilter'] = { ref: `A5:U${5 + rows.length}` };
  ws['!freeze'] = { xSplit: 0, ySplit: 5 };

  // Summary sheet: totals + customer-wise counts/amounts/rates.
  const byCustomer = new Map<string, { visas: number; receivableSAR: number; receivablePKR: number; roes: Set<number> }>();
  rows.forEach((r) => {
    const key = r.customer || '(Not distributed)';
    const cur = byCustomer.get(key) || { visas: 0, receivableSAR: 0, receivablePKR: 0, roes: new Set<number>() };
    cur.visas += 1;
    cur.receivableSAR += r.receivableSAR || 0;
    cur.receivablePKR += r.receivablePKR || 0;
    if (r.receivableROE) cur.roes.add(r.receivableROE);
    byCustomer.set(key, cur);
  });
  const summary: Array<Array<string | number>> = [
    [`MoFA Report Summary — ${companyName}`],
    [],
    ['Total uploaded MoFA visas', totals.totalVisas],
    ['Distributed', totals.distributed],
    ['Available (not distributed)', totals.undistributed],
    ['Total Payable (SAR)', totals.payableSAR],
    ['Total Payable (PKR)', totals.payablePKR],
    ['Total Receivable (SAR)', totals.receivableSAR],
    ['Total Receivable (PKR)', totals.receivablePKR],
    [],
    ['Customer', 'Visas', 'Receivable (SAR)', 'Receivable ROE (1 SAR = PKR)', 'Receivable (PKR)'],
    ...Array.from(byCustomer.entries())
      .sort((a, b) => b[1].visas - a[1].visas)
      .map(([name, v]) => [
        name,
        v.visas,
        Math.round(v.receivableSAR * 100) / 100,
        Array.from(v.roes).sort((x, y) => x - y).join(', '),
        Math.round(v.receivablePKR * 100) / 100,
      ]),
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summary);
  wsSummary['!cols'] = [{ wch: 34 }, { wch: 12 }, { wch: 20 }, { wch: 28 }, { wch: 20 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'MoFA Report');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');
  XLSX.writeFile(wb, reportFileName('xlsx'));
}

/** One PDF (landscape A4) with the same rows, amounts and exchange rates. */
export async function exportMofaReportPDF(rows: MofaReportRow[], companyName: string): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const totals = mofaReportTotals(rows);

  const NAVY: [number, number, number] = [14, 44, 76];
  const GOLD: [number, number, number] = [201, 162, 39];
  const DARK: [number, number, number] = [30, 41, 59];
  const GREY: [number, number, number] = [100, 116, 139];

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = 297;
  const pageH = 210;
  const margin = 10;
  const money = (n: number | null) =>
    n === null ? '—' : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rate = (n: number | null) => (n === null ? '—' : n.toFixed(2));

  doc.setTextColor(...NAVY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(companyName.toUpperCase(), margin, 13);
  doc.setFillColor(...GOLD);
  doc.rect(margin, 15.5, 40, 1, 'F');

  doc.setTextColor(...DARK);
  doc.setFontSize(11);
  doc.text('MoFA Report — All Uploaded Visas', margin, 21);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text(
    `Total: ${totals.totalVisas} visas   Distributed: ${totals.distributed}   Available: ${totals.undistributed}   ` +
      `Payable: SAR ${money(totals.payableSAR)} / PKR ${money(totals.payablePKR)}   ` +
      `Receivable: SAR ${money(totals.receivableSAR)} / PKR ${money(totals.receivablePKR)}`,
    margin, 26
  );
  doc.text(`Print Date: ${new Date().toLocaleDateString('en-GB')}`, pageW - margin, 21, { align: 'right' });

  autoTable(doc, {
    startY: 30,
    head: [[
      'S#', 'Mutamer Name', 'Passport No', 'Group', 'Issue Date', 'Status',
      'Customer', 'VV No',
      'Payable (SAR)', 'ROE', 'Payable (PKR)',
      'Receivable (SAR)', 'ROE', 'Receivable (PKR)',
    ]],
    body: rows.map((r) => [
      String(r.serial),
      r.pilgrimName,
      r.passportNumber,
      r.groupCode,
      r.visaIssueDate,
      r.status,
      r.customer || '—',
      r.vvNo || '—',
      money(r.payableSAR),
      rate(r.payableROE),
      money(r.payablePKR),
      money(r.receivableSAR),
      rate(r.receivableROE),
      money(r.receivablePKR),
    ]),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7,
      cellPadding: 1.4,
      lineWidth: 0.1,
      lineColor: [203, 213, 225],
      textColor: DARK,
      valign: 'middle',
    },
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 9, halign: 'right' },
      2: { cellWidth: 24 },
      3: { cellWidth: 24 },
      4: { cellWidth: 19 },
      5: { cellWidth: 19 },
      7: { cellWidth: 16 },
      8: { cellWidth: 21, halign: 'right' },
      9: { cellWidth: 14, halign: 'right' },
      10: { cellWidth: 24, halign: 'right' },
      11: { cellWidth: 23, halign: 'right' },
      12: { cellWidth: 14, halign: 'right' },
      13: { cellWidth: 25, halign: 'right' },
    },
    didDrawPage: (d: any) => {
      doc.setFontSize(7.5);
      doc.setTextColor(...GREY);
      doc.setFont('helvetica', 'normal');
      doc.text(`${companyName} — MoFA Report`, margin, pageH - 7);
      doc.text(`Page ${d.pageNumber}`, pageW - margin, pageH - 7, { align: 'right' });
    },
  });

  const afterY = (doc as any).lastAutoTable.finalY + 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...NAVY);
  doc.text(
    `TOTAL — ${totals.totalVisas} visas | Payable SAR ${money(totals.payableSAR)} (PKR ${money(totals.payablePKR)}) | ` +
      `Receivable SAR ${money(totals.receivableSAR)} (PKR ${money(totals.receivablePKR)})`,
    margin, Math.min(afterY, pageH - 12)
  );

  doc.save(reportFileName('pdf'));
}
