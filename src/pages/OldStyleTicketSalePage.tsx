import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plane, Save, ArrowLeft, Calculator } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { createTicket } from '../services/ticketService';
import { fetchCustomers } from '../services/customerService';
import { fetchAgents } from '../services/agentService';
import { fetchVendors, fetchAirlines } from '../services/masterService';
import { getBuyRate, getSellRate } from '../services/exchangeRateService';
import { isBinHamidTenant } from '../tenants';
import { formatHeaderDateOnBlur, parseDateToISO, parseSectorText, airportRefFor } from '../utils/oldStyleDates';
import { AirlineDoc } from '../types/master';

const inputCls = "w-full p-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0e2c4c]/20";
const labelCls = "block text-[11px] uppercase font-bold text-slate-600 mb-1";
const num = (v: string) => parseFloat(v) || 0;

interface OldSectorRow {
  date: string;
  flightNo: string;
  cls: string;
  sector: string;
  taxName: string;
  taxValue: string;
}

const emptySector = (): OldSectorRow => ({ date: '', flightNo: '', cls: '', sector: '', taxName: '', taxValue: '' });

/**
 * Old-style Ticket Entry — a faithful replica of the Bin Hamid legacy
 * (Falcon-Softwares) ticket form, for the Bin Hamid tenant ONLY.
 *
 * Legacy rules preserved here:
 * - Dates are SIMPLE TEXT BOXES, never calendar pickers. Header dates
 *   typed as DDMMYYYY reformat to DD-MM-YYYY on blur; sector dates are
 *   typed as DDMMMYY (e.g. 02JAN26) and kept exactly as typed.
 * - Everything is linked: sector A/L taxes sum into XT, and every fare
 *   figure feeds the Gross/Net totals live (legacy createCost maths).
 * - Amounts are PKR, like the legacy form. Saving goes through the
 *   standard createTicket service, so ledger posting stays identical to
 *   a normal SafarDesk sale; the legacy detail is kept in oldStyle.
 */
export const OldStyleTicketSalePage: React.FC = () => {
  const { userProfile, role } = useAuth();
  const { success, error: showError } = useToast();
  const navigate = useNavigate();
  const isBH = isBinHamidTenant();
  const [saving, setSaving] = useState(false);

  // Tenant + role guard: Bin Hamid owner/staff only, everyone else bounces.
  useEffect(() => {
    if (!isBH) { navigate('/tickets'); return; }
    if (role && role !== 'owner' && role !== 'staff') {
      showError('Only Owner or Staff can use the old-style panels.');
      navigate('/tickets');
    }
  }, [isBH, role]);

  // SI header (legacy: SI-No, invoice date, validation date, A/L type)
  const [siNo, setSiNo] = useState('');
  const [invDate, setInvDate] = useState('');
  const [valDate, setValDate] = useState('');
  const [alType, setAlType] = useState('I');

  // Party info
  const [customerTab, setCustomerTab] = useState<'customer' | 'agent'>('customer');
  const [buyerType, setBuyerType] = useState<'agent' | 'customer'>('customer');
  const [customerId, setCustomerId] = useState('');
  const [airline, setAirline] = useState<AirlineDoc | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [system, setSystem] = useState('none');
  const [pnr, setPnr] = useState('');
  const [fiNo, setFiNo] = useState('');
  const [exo, setExo] = useState('');
  const [sysPnr, setSysPnr] = useState('');

  // Passenger
  const [title, setTitle] = useState('MR');
  const [paxName, setPaxName] = useState('');
  const [ticketNo, setTicketNo] = useState('');
  const [mobile, setMobile] = useState('');

  // Sectors — legacy form has 4 rows max, each with its own A/L tax pair.
  const [sectors, setSectors] = useState<OldSectorRow[]>([emptySector()]);
  const updateSector = (idx: number, patch: Partial<OldSectorRow>) => {
    setSectors(prev => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  // Fare calculation (legacy amounts, PKR)
  const [fare, setFare] = useState('');
  const [taxes, setTaxes] = useState('');
  const [grossTicket, setGrossTicket] = useState('');
  const [salesTicket, setSalesTicket] = useState('');
  const [comm, setComm] = useState('');
  const [wtA, setWtA] = useState('');
  const [psfA, setPsfA] = useState('');
  const [psfP, setPsfP] = useState('');
  const [wtP, setWtP] = useState('');
  const [spP, setSpP] = useState('');
  const [otP, setOtP] = useState('');
  const [srb, setSrb] = useState('');
  const [spStaff, setSpStaff] = useState('');
  const [salesF, setSalesF] = useState('');
  const [purF, setPurF] = useState('');

  // Comment / salesman
  const [comment, setComment] = useState('');
  const [salesman, setSalesman] = useState('ADMIN');

  // Contact block
  const [address, setAddress] = useState('');
  const [telephone, setTelephone] = useState('');
  const [email, setEmail] = useState('');
  const [idCard, setIdCard] = useState('');
  const [passport, setPassport] = useState('');
  const [reference, setReference] = useState('');

  const [customers, setCustomers] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [airlinesList, setAirlinesList] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const [c, a, v, al] = await Promise.all([
          fetchCustomers().catch(() => []),
          fetchAgents().catch(() => []),
          fetchVendors().catch(() => []),
          fetchAirlines().catch(() => []),
        ]);
        setCustomers(c || []);
        setAgents(a || []);
        setVendors((v || []).filter((x: any) => x.isActive !== false));
        setAirlinesList(al || []);
      } catch { /* ignore */ }
    })();
  }, []);

  // Legacy linked maths (tkt createCost): sector taxes → XT, then every
  // total recomputes live from the fare figures.
  const calc = useMemo(() => {
    const f = num(fare);
    const ap = num(taxes);
    const xt = sectors.reduce((s, r) => s + num(r.taxValue), 0);
    const cm = num(comm);
    const wa = num(wtA);
    const pa = num(psfA);
    const pp = num(psfP);
    const wp = num(wtP);
    const sp = num(spP);
    const ot = num(otP);
    const grossAirline = f + ap;
    const netAirline = f + ap - cm + wa + pa;
    const grossParty = f + ap + pp + wp;
    const netParty = grossParty - sp + ot;
    const netStaff = netParty; // legacy sale form: staff total equals party total
    return { xt, grossAirline, netAirline, grossParty, netParty, netStaff };
  }, [fare, taxes, sectors, comm, wtA, psfA, psfP, wtP, spP, otP]);

  const buyerName = useMemo(() => {
    if (buyerType === 'agent') return agents.find(a => a.id === customerId)?.companyName || '';
    return customers.find(c => c.id === customerId)?.name || customers.find(c => c.id === customerId)?.companyName || '';
  }, [buyerType, customerId, agents, customers]);

  const supplierName = useMemo(() => vendors.find((v: any) => v.id === supplierId)?.name || '', [vendors, supplierId]);

  // Legacy createCost2: PSF(P) = Sales Ticket − Gross Ticket when both typed.
  const handleSalesTicketBlur = () => {
    if (grossTicket.trim() !== '' && salesTicket.trim() !== '') {
      setPsfP(String(num(salesTicket) - num(grossTicket)));
    }
  };

  const handleSave = async () => {
    if (!userProfile) return;
    if (!customerId) { showError('Please select a party.'); return; }
    if (!pnr.trim()) { showError('Please enter PNR.'); return; }
    if (!ticketNo.trim()) { showError('Please enter ticket number.'); return; }
    if (!paxName.trim()) { showError('Please enter passenger name.'); return; }
    const validSectors = sectors.filter(s => s.sector.trim() !== '');
    if (validSectors.length === 0) { showError('Please add at least one sector (e.g. ISB DXB).'); return; }
    const parsed = validSectors.map(s => ({ row: s, ...parseSectorText(s.sector) }));
    if (parsed.some(p => !p.fromIata || !p.toIata)) {
      showError('Each sector must be two codes, e.g. ISB DXB.'); return;
    }

    setSaving(true);
    try {
      const today = new Date().toISOString().split('T')[0];
      const issueISO = parseDateToISO(invDate) || today;
      const buyRate = getBuyRate();
      const sellRate = getSellRate();
      const commAmt = num(comm);
      await createTicket(userProfile, {
        pnr: pnr.trim().toUpperCase(),
        airline,
        sectors: parsed.map(p => ({
          from: airportRefFor(p.fromIata),
          to: airportRefFor(p.toIata),
          flightNo: p.row.flightNo.trim().toUpperCase(),
          flightDate: parseDateToISO(p.row.date) || issueISO,
        })),
        flightNo: (parsed[0].row.flightNo || '').trim().toUpperCase(),
        sectorFrom: airportRefFor(parsed[0].fromIata),
        sectorTo: airportRefFor(parsed[0].toIata),
        flightDate: parseDateToISO(parsed[0].row.date) || issueISO,
        passengers: [{
          name: `${title} ${paxName.trim()}`.trim(),
          title,
          passportNumber: passport.trim(),
          cnic: idCard.trim() || undefined,
          ageType: 'Adult',
          ticketNo: ticketNo.trim(),
        }],
        buyerType,
        buyerId: customerId,
        buyerName,
        status: 'Issued',
        exchangeRateSARPKR: sellRate,
        buyROE: buyRate,
        sellROE: sellRate,
        purchaseCostPKR: calc.netAirline,
        salePricePKR: calc.netParty,
        basicFareSAR: num(fare),
        otherTaxesSAR: num(taxes),
        airlineCommPercent: 0,
        airlineCommAmountSAR: 0,
        whtPercent: 0,
        whtAmountSAR: 0,
        netProfitSAR: calc.netParty - calc.netAirline,
        supplierName: supplierName || '',
        vendorId: supplierId || undefined,
        commission: { enabled: commAmt > 0, recipientName: '', contact: '', amountSAR: commAmt, isPaid: false },
        invoiceDate: issueISO,
        invoiceStatus: 'Issued',
        issueDate: issueISO,
        orderRef: undefined,
        note: comment.trim() || undefined,
        airlineChargesSAR: 0,
        airlinePayableSAR: calc.netAirline,
        chargesSAR: 0,
        custWhPercent: 0,
        custWhAmountSAR: 0,
        discountPercent: 0,
        discountAmountSAR: 0,
        customerReceivableSAR: calc.netParty,
        oldStyle: {
          siNo: siNo.trim() || undefined,
          validationDate: valDate.trim() || undefined,
          alType,
          system,
          fiNo: fiNo.trim() || undefined,
          exo: exo.trim() || undefined,
          systemPnr: sysPnr.trim() || undefined,
          salesman,
          mobile: mobile.trim() || undefined,
          address: address.trim() || undefined,
          telephone: telephone.trim() || undefined,
          email: email.trim() || undefined,
          idCardNo: idCard.trim() || undefined,
          reference: reference.trim() || undefined,
          sectorTaxes: parsed.map(p => [{ name: p.row.taxName.trim(), value: num(p.row.taxValue) }]),
          sectorClasses: parsed.map(p => p.row.cls.trim()),
          sectorDatesRaw: parsed.map(p => p.row.date.trim()),
          taxBreakup: {
            apt: num(taxes), comm: commAmt, wtA: num(wtA), psfA: num(psfA),
            psfP: num(psfP), wtP: num(wtP), spP: num(spP), otaxP: num(otP),
            srb: num(srb), spStaff: num(spStaff), salesF: num(salesF), purF: num(purF),
            xt: calc.xt,
          },
        },
      });
      success('Ticket sale saved (old-style).');
      navigate('/tickets');
    } catch (err: any) {
      showError(err?.message || 'Failed to save ticket sale.');
    } finally {
      setSaving(false);
    }
  };

  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (!isBH) return null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ticket Entry (Old-Style)"
        subtitle="Bin Hamid legacy ticket form — dates are typed manually, everything calculates live"
        breadcrumbs={[{ label: 'Tickets', href: '/tickets' }, { label: 'Old Ticket Entry' }]}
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

      {/* SI header — legacy: SI-No, invoice date, validation date, A/L type */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3 flex items-center gap-2"><Plane className="w-4 h-4" /> SI Header</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={labelCls}>SI-No</label><input value={siNo} onChange={e => setSiNo(e.target.value)} className={inputCls} placeholder="e.g. 285" /></div>
          <div><label className={labelCls}>Invoice Date (DDMMYYYY)</label><input value={invDate} onChange={e => setInvDate(e.target.value)} onBlur={e => setInvDate(formatHeaderDateOnBlur(e.target.value))} className={inputCls} placeholder="24102026" /></div>
          <div><label className={labelCls}>Validation Date (DDMMYYYY)</label><input value={valDate} onChange={e => setValDate(e.target.value)} onBlur={e => setValDate(formatHeaderDateOnBlur(e.target.value))} className={inputCls} placeholder="24102026" /></div>
          <div><label className={labelCls}>A/L Type</label>
            <select value={alType} onChange={e => setAlType(e.target.value)} className={inputCls}>
              <option value="D">D</option><option value="I">I</option><option value="U">U</option><option value="H">H</option><option value="V">V</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Party information */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3">Party Information</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="md:col-span-2">
            <label className={labelCls}>Party Name *</label>
            <div className="flex gap-1 mb-2 bg-slate-100 rounded-lg p-1 w-fit">
              <button type="button" onClick={() => { setCustomerTab('customer'); setBuyerType('customer'); setCustomerId(''); }} className={`px-4 py-1.5 text-xs font-bold rounded-md ${customerTab === 'customer' ? 'bg-white shadow text-[#0e2c4c]' : 'text-slate-500'}`}>Customers</button>
              <button type="button" onClick={() => { setCustomerTab('agent'); setBuyerType('agent'); setCustomerId(''); }} className={`px-4 py-1.5 text-xs font-bold rounded-md ${customerTab === 'agent' ? 'bg-white shadow text-[#0e2c4c]' : 'text-slate-500'}`}>B2B Sub-Agents</button>
            </div>
            <select value={customerId} onChange={e => setCustomerId(e.target.value)} className={inputCls}>
              <option value="">-- Select {customerTab === 'agent' ? 'Agent' : 'Customer'} --</option>
              {(customerTab === 'agent' ? agents : customers).map((c: any) => (
                <option key={c.id} value={c.id}>{c.companyName || c.name}</option>
              ))}
            </select>
          </div>
          <div><label className={labelCls}>Ticket Airline</label>
            <select value={airline?.id || ''} onChange={e => setAirline(airlinesList.find((x: any) => x.id === e.target.value) || null)} className={inputCls}>
              <option value="">-- Select Airline --</option>
              {airlinesList.map((a: any) => (<option key={a.id} value={a.id}>{a.iataCode} — {a.name}</option>))}
            </select>
          </div>
          <div><label className={labelCls}>Supplier / Vendor</label>
            <select value={supplierId} onChange={e => setSupplierId(e.target.value)} className={inputCls}>
              <option value="">-- Select Supplier --</option>
              {vendors.map((v: any) => (<option key={v.id} value={v.id}>{v.name}</option>))}
            </select>
          </div>
          <div><label className={labelCls}>System</label>
            <select value={system} onChange={e => setSystem(e.target.value)} className={inputCls}>
              <option value="none">None</option><option value="Sabre">Sabre</option><option value="Galelio">Galelio</option><option value="Ameadus">Ameadus</option><option value="Online">Online</option>
            </select>
          </div>
          <div><label className={labelCls}>PNR *</label><input value={pnr} onChange={e => setPnr(e.target.value.toUpperCase())} className={inputCls} placeholder="ABC123" /></div>
          <div><label className={labelCls}>FI-No</label><input value={fiNo} onChange={e => setFiNo(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Exo</label><input value={exo} onChange={e => setExo(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>System PNR</label><input value={sysPnr} onChange={e => setSysPnr(e.target.value)} className={inputCls} /></div>
        </div>
      </Card>

      {/* Passenger */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3">Passenger</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={labelCls}>Name *</label><input value={paxName} onChange={e => setPaxName(e.target.value.toUpperCase())} className={inputCls} /></div>
          <div><label className={labelCls}>Title</label>
            <select value={title} onChange={e => setTitle(e.target.value)} className={inputCls}>
              <option>MR</option><option>MRS</option><option>MS</option><option>CHD</option><option>INF</option>
            </select>
          </div>
          <div><label className={labelCls}>Ticket No *</label><input value={ticketNo} onChange={e => setTicketNo(e.target.value)} className={inputCls} placeholder="13 digits" /></div>
          <div><label className={labelCls}>Mobile No</label><input value={mobile} onChange={e => setMobile(e.target.value)} className={inputCls} /></div>
        </div>
      </Card>

      {/* Sectors — legacy: date (DDMMMYY text), flight, class, sector text, A/L tax */}
      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider">Sectors (DPR / ARV)</h3>
          {sectors.length < 4 && (
            <button type="button" onClick={() => setSectors(prev => [...prev, emptySector()])} className="text-xs font-bold text-[#0e2c4c] bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg">+ Add Sector</button>
          )}
        </div>
        <div className="space-y-2">
          {sectors.map((s, idx) => (
            <div key={idx} className="grid grid-cols-2 md:grid-cols-6 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3 items-end">
              <div><label className={labelCls}>Date (DDMMMYY)</label><input value={s.date} onChange={e => updateSector(idx, { date: e.target.value })} onBlur={e => updateSector(idx, { date: e.target.value.trim().toUpperCase() })} className={inputCls} placeholder="02JAN26" /></div>
              <div><label className={labelCls}>Flight No</label><input value={s.flightNo} onChange={e => updateSector(idx, { flightNo: e.target.value.toUpperCase() })} className={inputCls} /></div>
              <div><label className={labelCls}>Class</label><input value={s.cls} onChange={e => updateSector(idx, { cls: e.target.value.toUpperCase() })} className={inputCls} placeholder="Y" /></div>
              <div><label className={labelCls}>Sector (e.g. ISB DXB)</label><input value={s.sector} onChange={e => updateSector(idx, { sector: e.target.value.toUpperCase() })} className={inputCls} placeholder="ISB DXB" /></div>
              <div><label className={labelCls}>A/L Tax Name</label><input value={s.taxName} onChange={e => updateSector(idx, { taxName: e.target.value.toUpperCase() })} className={inputCls} placeholder="XT" /></div>
              <div className="flex gap-2">
                <div className="flex-1"><label className={labelCls}>A/L Tax Value</label><Input type="number" value={s.taxValue} onChange={e => updateSector(idx, { taxValue: e.target.value })} placeholder="0" /></div>
                {sectors.length > 1 && (
                  <button type="button" onClick={() => setSectors(prev => prev.filter((_, i) => i !== idx))} title="Remove sector" className="mb-[1px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-500 hover:text-red-600 hover:border-red-300 text-sm font-bold">×</button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Fare calculation — legacy linked maths */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3 flex items-center gap-2"><Calculator className="w-4 h-4" /> Fare Calculation</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={labelCls}>Fare</label><Input type="number" value={fare} onChange={e => setFare(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Taxes (A.P.T / S.P)</label><Input type="number" value={taxes} onChange={e => setTaxes(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Gross Ticket</label><Input type="number" value={grossTicket} onChange={e => setGrossTicket(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Sales Ticket</label><Input type="number" value={salesTicket} onChange={e => setSalesTicket(e.target.value)} onBlur={handleSalesTicketBlur} placeholder="0" /></div>
          <div><label className={labelCls}>X.T (sector taxes)</label><div className="p-2 bg-slate-50 border rounded-lg text-sm font-mono">{fmt(calc.xt)}</div></div>
          <div><label className={labelCls}>Commission</label><Input type="number" value={comm} onChange={e => setComm(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>WHT (A)</label><Input type="number" value={wtA} onChange={e => setWtA(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>P.S.F. (A)</label><Input type="number" value={psfA} onChange={e => setPsfA(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>P.S.F. (P)</label><Input type="number" value={psfP} onChange={e => setPsfP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>WHT Tax (P)</label><Input type="number" value={wtP} onChange={e => setWtP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>S.P. (P)</label><Input type="number" value={spP} onChange={e => setSpP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>O.Tax (P)</label><Input type="number" value={otP} onChange={e => setOtP(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>SRB Tax</label><Input type="number" value={srb} onChange={e => setSrb(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>S.P. (Staff)</label><Input type="number" value={spStaff} onChange={e => setSpStaff(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Sales (F)</label><Input type="number" value={salesF} onChange={e => setSalesF(e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Pur (F)</label><Input type="number" value={purF} onChange={e => setPurF(e.target.value)} placeholder="0" /></div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-4">
          <div><label className={labelCls}>Gross Payable Airline</label><div className="p-2 bg-slate-50 border rounded-lg text-sm font-mono font-bold">{fmt(calc.grossAirline)}</div></div>
          <div><label className={labelCls}>Net Payable Airline</label><div className="p-2 bg-amber-50 border border-amber-200 rounded-lg text-sm font-mono font-bold">{fmt(calc.netAirline)}</div></div>
          <div><label className={labelCls}>Gross Receivable</label><div className="p-2 bg-slate-50 border rounded-lg text-sm font-mono font-bold">{fmt(calc.grossParty)}</div></div>
          <div><label className={labelCls}>Net Receivable (Party)</label><div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-sm font-mono font-bold text-emerald-700">{fmt(calc.netParty)}</div></div>
          <div><label className={labelCls}>Net Receivable (Staff)</label><div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-sm font-mono font-bold text-emerald-700">{fmt(calc.netStaff)}</div></div>
        </div>
      </Card>

      {/* Comment / salesman + contact block */}
      <Card className="p-4">
        <h3 className="text-xs font-bold text-[#0e2c4c] uppercase tracking-wider mb-3">Comment & Contact</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="md:col-span-2"><label className={labelCls}>Comment</label><input value={comment} onChange={e => setComment(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Salesman</label>
            <select value={salesman} onChange={e => setSalesman(e.target.value)} className={inputCls}>
              <option value="ADMIN">ADMIN</option><option value="No Select">No Select</option>
            </select>
          </div>
          <div><label className={labelCls}>Address</label><input value={address} onChange={e => setAddress(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Telephone No</label><input value={telephone} onChange={e => setTelephone(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Email</label><input value={email} onChange={e => setEmail(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>ID Card No</label><input value={idCard} onChange={e => setIdCard(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Passport No</label><input value={passport} onChange={e => setPassport(e.target.value.toUpperCase())} className={inputCls} /></div>
          <div><label className={labelCls}>Reference</label><input value={reference} onChange={e => setReference(e.target.value)} className={inputCls} /></div>
        </div>
      </Card>

      <div className="flex justify-end gap-2 pb-6">
        <Button variant="outline" onClick={() => navigate('/tickets')}>Cancel</Button>
        <Button variant="primary" loading={saving} onClick={handleSave}><Save className="w-4 h-4 mr-1" /> Accept</Button>
      </div>
    </div>
  );
};
