import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { RotateCcw, Save, ArrowLeft, Calculator, Search } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { fetchTickets, refundTicket, getTicketSectors } from '../services/ticketService';
import { isBinHamidTenant } from '../tenants';
import { formatHeaderDateOnBlur, parseDateToISO, isoToDisplay } from '../utils/oldStyleDates';
import { TicketDoc, OldStyleTicketDetail } from '../types/ticket';

const inputCls = "w-full p-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0e2c4c]/20";
const labelCls = "block text-[11px] uppercase font-bold text-slate-600 mb-1";
const num = (v: string) => parseFloat(v) || 0;
const MONTH_ABBR = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

interface RefundSectorRow {
  date: string;
  flightNo: string;
  cls: string;
  sector: string;
  taxName: string;
  taxValue: string;
}

/** ISO date → DDMMMYY sector text (e.g. 2026-01-02 → 02JAN26). */
function isoToSectorText(iso: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${m[3]}${MONTH_ABBR[parseInt(m[2], 10) - 1] || ''}${m[1].slice(2)}`;
}

/**
 * Old-style Ticket Refund — a faithful replica of the Bin Hamid legacy
 * (Falcon-Softwares) refund form, for the Bin Hamid tenant ONLY.
 *
 * Legacy rules preserved here:
 * - Ticket is found by TYPING its number (search box), like the legacy
 *   "Enter Ticket No." search — not by picking from a list.
 * - Dates are SIMPLE TEXT BOXES: RF dates typed as DDMMYYYY reformat to
 *   DD-MM-YYYY on blur; sector dates stay DDMMMYY.
 * - Everything is linked: sector A/L taxes sum into XT, cancellation
 *   charges (A) and (P) subtract from the airline / party totals, and
 *   every total recomputes live (legacy createCost maths).
 * - Saving goes through the standard refundTicket service, so the
 *   reversal posting stays identical to a normal SafarDesk refund; the
 *   legacy detail is kept in oldStyle.
 */
export const OldStyleTicketRefundPage: React.FC = () => {
  const { userProfile, role } = useAuth();
  const { success, error: showError } = useToast();
  const navigate = useNavigate();
  const isBH = isBinHamidTenant();
  const [saving, setSaving] = useState(false);
  const [searching, setSearching] = useState(false);

  // Tenant + role guard: Bin Hamid owner/staff only, everyone else bounces.
  useEffect(() => {
    if (!isBH) { navigate('/tickets'); return; }
    if (role && role !== 'owner' && role !== 'staff') {
      showError('Only Owner or Staff can use the old-style panels.');
      navigate('/tickets');
    }
  }, [isBH, role]);

  // Search + loaded ticket
  const [searchNo, setSearchNo] = useState('');
  const [ticket, setTicket] = useState<TicketDoc | null>(null);

  // RF header (legacy)
  const [rfAirlineDate, setRfAirlineDate] = useState('');
  const [rfPartyDate, setRfPartyDate] = useState('');
  const [canA, setCanA] = useState('');
  const [canP, setCanP] = useState('');
  const [rfRefNo, setRfRefNo] = useState('');
  const [refundStatus, setRefundStatus] = useState('Pending');

  // SI header (prefilled from the ticket)
  const [siNo, setSiNo] = useState('');
  const [invDate, setInvDate] = useState('');
  const [valDate, setValDate] = useState('');
  const [alType, setAlType] = useState('I');

  // Party info (display, from the ticket)
  const [partyName, setPartyName] = useState('');
  const [airlineName, setAirlineName] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [system, setSystem] = useState('none');
  const [pnr, setPnr] = useState('');
  const [fiNo, setFiNo] = useState('');
  const [exo, setExo] = useState('');
  const [sysPnr, setSysPnr] = useState('');

  // Passenger
  const [paxName, setPaxName] = useState('');
  const [ticketNo, setTicketNo] = useState('');

  // Sectors (route read-only, A/L tax editable — XT sums from these)
  const [sectors, setSectors] = useState<RefundSectorRow[]>([]);
  const updateSectorTax = (idx: number, patch: Partial<RefundSectorRow>) => {
    setSectors(prev => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  // Full fare breakup (legacy refund form)
  const [fare, setFare] = useState('');
  const [ced, setCed] = useState('');
  const [sx, setSx] = useState('');
  const [xu, setXu] = useState('');
  const [ap, setAp] = useState('');
  const [rg, setRg] = useState('');
  const [ot1a, setOt1a] = useState('');
  const [ot2a, setOt2a] = useState('');
  const [ot22a, setOt22a] = useState('');
  const [kbA, setKbA] = useState('');
  const [comm, setComm] = useState('');
  const [wtA, setWtA] = useState('');
  const [psfA, setPsfA] = useState('');
  const [psfP, setPsfP] = useState('');
  const [wtP, setWtP] = useState('');
  const [spP, setSpP] = useState('');
  const [otP, setOtP] = useState('');
  const [ot2P, setOt2P] = useState('');
  const [pB, setPB] = useState('');
  const [kbP, setKbP] = useState('');
  const [spStaff, setSpStaff] = useState('');
  const [comment, setComment] = useState('');

  const handleSearch = async () => {
    const q = searchNo.trim().toUpperCase();
    const digits = q.replace(/\D/g, '');
    if (!q) { showError('Please enter a ticket number.'); return; }
    setSearching(true);
    try {
      const all = await fetchTickets();
      const found = all.find(t =>
        (t.passengers || []).some(p => p.ticketNo && (p.ticketNo.toUpperCase() === q || p.ticketNo.replace(/\D/g, '') === digits)) ||
        (t.pnr || '').toUpperCase() === q
      );
      if (!found) { showError('Ticket not found.'); setTicket(null); return; }
      if (found.status === 'Refunded' || found.status === 'Cancelled') {
        showError(`This ticket is already ${found.status}.`); setTicket(null); return;
      }
      setTicket(found);
      const os: OldStyleTicketDetail | undefined = found.oldStyle;
      const today = new Date().toISOString().split('T')[0];
      setRfAirlineDate(isoToDisplay(today));
      setRfPartyDate(isoToDisplay(today));
      setSiNo(os?.siNo || '');
      setInvDate(isoToDisplay(found.invoiceDate || found.issueDate || ''));
      setValDate(os?.validationDate || '');
      setAlType(os?.alType || 'I');
      setPartyName(found.buyerName || '');
      setAirlineName(found.airline?.name || '');
      setSupplierName(found.supplierName || '');
      setSystem(os?.system || 'none');
      setPnr(found.pnr || '');
      setFiNo(os?.fiNo || '');
      setExo(os?.exo || '');
      setSysPnr(os?.systemPnr || '');
      const pax = found.passengers?.[0];
      setPaxName(pax?.name || '');
      setTicketNo(pax?.ticketNo || '');
      setSectors(getTicketSectors(found).map((s, i) => ({
        date: os?.sectorDatesRaw?.[i] || isoToSectorText(s.flightDate || ''),
        flightNo: s.flightNo || '',
        cls: os?.sectorClasses?.[i] || '',
        sector: [s.from?.iata, s.to?.iata].filter(Boolean).join(' '),
        taxName: os?.sectorTaxes?.[i]?.[0]?.name || '',
        taxValue: os?.sectorTaxes?.[i]?.[0] ? String(os.sectorTaxes[i][0].value) : '',
      })));
      const tb = os?.taxBreakup;
      setFare(found.basicFareSAR != null ? String(found.basicFareSAR) : '');
      setAp(found.otherTaxesSAR != null ? String(found.otherTaxesSAR) : '');
      setCed(tb?.ced != null ? String(tb.ced) : '');
      setSx(tb?.yr != null ? String(tb.yr) : '');
      setXu(tb?.yq != null ? String(tb.yq) : '');
      setRg(tb?.rg != null ? String(tb.rg) : '');
      setOt1a(tb?.pk != null ? String(tb.pk) : '');
      setOt2a(tb?.pb != null ? String(tb.pb) : '');
      setOt22a(tb?.otaxA22 != null ? String(tb.otaxA22) : '');
      setKbA(tb?.kbA != null ? String(tb.kbA) : '');
      setComm(found.commission?.amountSAR != null ? String(found.commission.amountSAR) : (tb?.comm != null ? String(tb.comm) : ''));
      setWtA(tb?.wtA != null ? String(tb.wtA) : '');
      setPsfA(tb?.psfA != null ? String(tb.psfA) : '');
      setPsfP(tb?.psfP != null ? String(tb.psfP) : '');
      setWtP(tb?.wtP != null ? String(tb.wtP) : '');
      setSpP(tb?.spP != null ? String(tb.spP) : '');
      setOtP(tb?.otaxP != null ? String(tb.otaxP) : '');
      setOt2P(tb?.otaxP22 != null ? String(tb.otaxP22) : '');
      setPB(tb?.srb != null ? String(tb.srb) : '');
      setKbP(tb?.kbP != null ? String(tb.kbP) : '');
      setSpStaff(tb?.spStaff != null ? String(tb.spStaff) : '');
      setComment('');
    } catch {
      showError('Ticket search failed.');
    } finally {
      setSearching(false);
    }
  };

  // Legacy linked maths (refund createCost): sector taxes → XT, then
  // cancellation charges subtract from the airline / party totals.
  const calc = useMemo(() => {
    const f = num(fare);
    const ota = sectors.reduce((s, r) => s + num(r.taxValue), 0);
    const base = f + num(ced) + num(sx) + num(xu) + num(ap) + num(rg) + ota + num(ot1a) + num(ot2a);
    const grossAirline = base;
    const netAirline = base - num(kbA) - num(comm) + num(wtA) + num(psfA) + num(ot22a) - num(canA);
    const grossParty = base + num(psfP) + num(wtP) + num(ot2P) + num(pB) - num(kbP) + num(otP) - num(canP);
    const netParty = grossParty - num(spP);
    const netStaff = grossParty - num(spP) - num(spStaff);
    return { xt: ota, grossAirline, netAirline, grossParty, netParty, netStaff };
  }, [fare, ced, sx, xu, ap, rg, sectors, ot1a, ot2a, kbA, comm, wtA, psfA, ot22a, canA, psfP, wtP, ot2P, pB, kbP, otP, canP, spP, spStaff]);

  const handleSave = async () => {
    if (!userProfile) return;
    if (!ticket) { showError('Please search and load a ticket first.'); return; }
    setSaving(true);
    try {
      const today = new Date().toISOString().split('T')[0];
      const refundISO = parseDateToISO(rfPartyDate) || today;
      const oldStyle: OldStyleTicketDetail = {
        ...(ticket.oldStyle || {}),
        siNo: siNo.trim() || undefined,
        validationDate: valDate.trim() || undefined,
        alType,
        system,
        fiNo: fiNo.trim() || undefined,
        exo: exo.trim() || undefined,
        systemPnr: sysPnr.trim() || undefined,
        sectorTaxes: sectors.map(s => [{ name: s.taxName.trim(), value: num(s.taxValue) }]),
        sectorClasses: sectors.map(s => s.cls.trim()),
        sectorDatesRaw: sectors.map(s => s.date.trim()),
        taxBreakup: {
          ...(ticket.oldStyle?.taxBreakup || {}),
          apt: num(ap), ced: num(ced), yr: num(sx), yq: num(xu), rg: num(rg),
          xt: calc.xt, pk: num(ot1a), pb: num(ot2a), otaxA22: num(ot22a),
          kbA: num(kbA), comm: num(comm), wtA: num(wtA), psfA: num(psfA), psfP: num(psfP),
          wtP: num(wtP), spP: num(spP), otaxP: num(otP), otaxP22: num(ot2P),
          srb: num(pB), kbP: num(kbP), spStaff: num(spStaff),
        },
        rfAirlineDate: rfAirlineDate.trim() || undefined,
        rfPartyDate: rfPartyDate.trim() || undefined,
        cancelChgA: num(canA) || undefined,
        cancelChgP: num(canP) || undefined,
        rfRefNo: rfRefNo.trim() || undefined,
      };
      await refundTicket(userProfile, ticket.id, {
        reason: `Old-style refund ${refundISO} — RF ${rfRefNo.trim() || '—'} — Cancel A ${num(canA)} / P ${num(canP)}${comment.trim() ? ` — ${comment.trim()}` : ''}`,
        refundDate: refundISO,
        refundStatus,
        refundPenaltySAR: num(canA) + num(canP),
        refundAirlineReceivableSAR: calc.netAirline,
        refundCustomerPayableSAR: calc.netParty,
        refundNote: comment.trim() || undefined,
        oldStyle,
      });
      success('Ticket refund recorded (old-style).');
      navigate('/tickets');
    } catch (err: any) {
      showError(err?.message || 'Failed to record refund.');
    } finally {
      setSaving(false);
    }
  };

  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (!isBH) return null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ticket Refund (Old-Style)"
        subtitle="Bin Hamid legacy refund form — search by ticket number, dates typed manually"
        breadcrumbs={[{ label: 'Tickets', href: '/tickets' }, { label: 'Old Ticket Refund' }]}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate('/tickets')}>
              <ArrowLeft className="w-4 h-4 mr-1" /> Back
            </Button>
            <Button variant="primary" size="sm" loading={saving} onClick={handleSave}>
              <Save className="w-4 h-4 mr-1" /> Accept
            </Button>
          </div>
        }
      />

      {/* Ticket search — legacy "Enter Ticket No." */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3 flex items-center gap-2"><Search className="w-4 h-4" /> Enter Ticket No.</h3>
        <div className="flex gap-2">
          <input value={searchNo} onChange={e => setSearchNo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleSearch(); }} className={inputCls} placeholder="Ticket number or PNR" />
          <Button variant="primary" size="sm" loading={searching} onClick={handleSearch}>Search</Button>
        </div>
        {ticket && (
          <p className="text-xs text-emerald-700 font-bold mt-2">
            Loaded: {ticket.pnr} — {ticket.passengers?.[0]?.name} ({ticket.passengers?.[0]?.ticketNo})
          </p>
        )}
      </Card>

      {/* RF header */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3 flex items-center gap-2"><RotateCcw className="w-4 h-4" /> Refund Details</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={labelCls}>RF-Airline / REC Date (DDMMYYYY)</label><input value={rfAirlineDate} onChange={e => setRfAirlineDate(e.target.value)} onBlur={e => setRfAirlineDate(formatHeaderDateOnBlur(e.target.value))} className={inputCls} placeholder="24102026" /></div>
          <div><label className={labelCls}>RF-Party / REC Date (DDMMYYYY)</label><input value={rfPartyDate} onChange={e => setRfPartyDate(e.target.value)} onBlur={e => setRfPartyDate(formatHeaderDateOnBlur(e.target.value))} className={inputCls} placeholder="24102026" /></div>
          <div><label className={labelCls}>Cancellation Chgs (A)</label><Input type="number" value={canA} onChange={e => setCanA(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Cancellation Chgs (P)</label><Input type="number" value={canP} onChange={e => setCanP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>RF-Ref# No</label><input value={rfRefNo} onChange={e => setRfRefNo(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Refund Status</label>
            <select value={refundStatus} onChange={e => setRefundStatus(e.target.value)} className={inputCls}>
              <option>Pending</option><option>Approved</option><option>Processed</option>
            </select>
          </div>
        </div>
      </Card>

      {/* SI header + party (prefilled from the ticket) */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3">SI & Party Information</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={labelCls}>SI-No</label><input value={siNo} onChange={e => setSiNo(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Invoice Date</label><input value={invDate} onChange={e => setInvDate(e.target.value)} onBlur={e => setInvDate(formatHeaderDateOnBlur(e.target.value))} className={inputCls} placeholder="DDMMYYYY" /></div>
          <div><label className={labelCls}>Validation Date</label><input value={valDate} onChange={e => setValDate(e.target.value)} onBlur={e => setValDate(formatHeaderDateOnBlur(e.target.value))} className={inputCls} placeholder="DDMMYYYY" /></div>
          <div><label className={labelCls}>A/L Type</label>
            <select value={alType} onChange={e => setAlType(e.target.value)} className={inputCls}>
              <option value="D">D</option><option value="I">I</option><option value="U">U</option><option value="H">H</option><option value="V">V</option>
            </select>
          </div>
          <div><label className={labelCls}>Party Name</label><input value={partyName} className={inputCls} readOnly /></div>
          <div><label className={labelCls}>Airline</label><input value={airlineName} className={inputCls} readOnly /></div>
          <div><label className={labelCls}>Supplier</label><input value={supplierName} className={inputCls} readOnly /></div>
          <div><label className={labelCls}>System</label>
            <select value={system} onChange={e => setSystem(e.target.value)} className={inputCls}>
              <option value="none">None</option><option value="Sabre">Sabre</option><option value="Galelio">Galelio</option><option value="Ameadus">Ameadus</option><option value="Online">Online</option>
            </select>
          </div>
          <div><label className={labelCls}>PNR</label><input value={pnr} className={inputCls} readOnly /></div>
          <div><label className={labelCls}>FI-No</label><input value={fiNo} onChange={e => setFiNo(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Exo</label><input value={exo} onChange={e => setExo(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>System PNR</label><input value={sysPnr} onChange={e => setSysPnr(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Passenger</label><input value={paxName} className={inputCls} readOnly /></div>
          <div><label className={labelCls}>Ticket No</label><input value={ticketNo} className={inputCls} readOnly /></div>
        </div>
      </Card>

      {/* Sectors — route read-only, A/L tax editable (feeds XT) */}
      {sectors.length > 0 && (
        <Card className="p-4">
          <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3">Sectors (DPR / ARV)</h3>
          <div className="space-y-2">
            {sectors.map((s, idx) => (
              <div key={idx} className="grid grid-cols-2 md:grid-cols-6 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3 items-end">
                <div><label className={labelCls}>Date (DDMMMYY)</label><div className="p-2 bg-white border border-slate-300 rounded-lg text-sm">{s.date || '—'}</div></div>
                <div><label className={labelCls}>Flight No</label><div className="p-2 bg-white border border-slate-300 rounded-lg text-sm">{s.flightNo || '—'}</div></div>
                <div><label className={labelCls}>Class</label><div className="p-2 bg-white border border-slate-300 rounded-lg text-sm">{s.cls || '—'}</div></div>
                <div><label className={labelCls}>Sector</label><div className="p-2 bg-white border border-slate-300 rounded-lg text-sm">{s.sector || '—'}</div></div>
                <div><label className={labelCls}>A/L Tax Name</label><input value={s.taxName} onChange={e => updateSectorTax(idx, { taxName: e.target.value.toUpperCase() })} className={inputCls} placeholder="XT" /></div>
                <div><label className={labelCls}>A/L Tax Value</label><Input type="number" value={s.taxValue} onChange={e => updateSectorTax(idx, { taxValue: e.target.value })} placeholder="0" /></div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Fare calculation — legacy refund breakup */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3 flex items-center gap-2"><Calculator className="w-4 h-4" /> Fare Calculation</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={labelCls}>Fare</label><Input type="number" value={fare} onChange={e => setFare(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>A.P.T / S.P</label><Input type="number" value={ap} onChange={e => setAp(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>C.E.D / P.K.</label><Input type="number" value={ced} onChange={e => setCed(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>R.G.</label><Input type="number" value={rg} onChange={e => setRg(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Y.Q.</label><Input type="number" value={xu} onChange={e => setXu(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Y.R.</label><Input type="number" value={sx} onChange={e => setSx(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>X.T (sector taxes)</label><div className="p-2 bg-slate-50 border rounded-lg text-sm font-mono">{fmt(calc.xt)}</div></div>
          <div><label className={labelCls}>PK</label><Input type="number" value={ot1a} onChange={e => setOt1a(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>PB</label><Input type="number" value={ot2a} onChange={e => setOt2a(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>O.Tax (A22)</label><Input type="number" value={ot22a} onChange={e => setOt22a(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>K.B (A/L)</label><Input type="number" value={kbA} onChange={e => setKbA(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Commission</label><Input type="number" value={comm} onChange={e => setComm(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>WHT (A)</label><Input type="number" value={wtA} onChange={e => setWtA(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>P.S.F. (A)</label><Input type="number" value={psfA} onChange={e => setPsfA(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>P.S.F. (P)</label><Input type="number" value={psfP} onChange={e => setPsfP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>WHT Tax (P)</label><Input type="number" value={wtP} onChange={e => setWtP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>S.P. (P)</label><Input type="number" value={spP} onChange={e => setSpP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>O.Tax (P)</label><Input type="number" value={otP} onChange={e => setOtP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>O.Tax (P22)</label><Input type="number" value={ot2P} onChange={e => setOt2P(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>SRB Tax</label><Input type="number" value={pB} onChange={e => setPB(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>K.B (P)</label><Input type="number" value={kbP} onChange={e => setKbP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>S.P. (Staff)</label><Input type="number" value={spStaff} onChange={e => setSpStaff(e.target.value)} placeholder="0" /></div>
          <div className="md:col-span-2"><label className={labelCls}>Comment</label><input value={comment} onChange={e => setComment(e.target.value)} className={inputCls} /></div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-4">
          <div><label className={labelCls}>Gross Receivable Airline</label><div className="p-2 bg-slate-50 border rounded-lg text-sm font-mono font-bold">{fmt(calc.grossAirline)}</div></div>
          <div><label className={labelCls}>Net Receivable Airline</label><div className="p-2 bg-amber-50 border border-amber-200 rounded-lg text-sm font-mono font-bold">{fmt(calc.netAirline)}</div></div>
          <div><label className={labelCls}>Gross Payable</label><div className="p-2 bg-slate-50 border rounded-lg text-sm font-mono font-bold">{fmt(calc.grossParty)}</div></div>
          <div><label className={labelCls}>Net Payable (Party)</label><div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-sm font-mono font-bold text-emerald-700">{fmt(calc.netParty)}</div></div>
          <div><label className={labelCls}>Net Payable (Staff)</label><div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-sm font-mono font-bold text-emerald-700">{fmt(calc.netStaff)}</div></div>
        </div>
      </Card>

      <div className="flex justify-end gap-2 pb-6">
        <Button variant="outline" onClick={() => navigate('/tickets')}>Cancel</Button>
        <Button variant="primary" loading={saving} onClick={handleSave}><Save className="w-4 h-4 mr-1" /> Accept</Button>
      </div>
    </div>
  );
};
