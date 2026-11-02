import { AirportRef, AirlineDoc } from './master';

export interface TicketPassenger {
  name: string;
  title?: string;
  passportNumber: string;
  cnic?: string;
  passportExpiry?: string;
  nationality?: string;
  ageType: 'Adult' | 'Child' | 'Infant';
  ticketNo: string;
}

export interface TicketCommission {
  enabled: boolean;
  recipientName: string;
  contact: string;
  amountSAR: number;
  isPaid: boolean;
}

export interface TicketSector {
  from: AirportRef | null;
  to: AirportRef | null;
  flightDate: string; // YYYY-MM-DD
  flightNo: string;
}

export interface TicketDoc {
  id: string;
  pnr: string; // Booking reference
  airline: AirlineDoc | null;
  flightNo: string;
  sectorFrom: AirportRef | null;
  sectorTo: AirportRef | null;
  flightDate: string; // YYYY-MM-DD
  // Multi-destination itinerary: one ticket, one passenger, 3–4+ legs
  // (e.g. ISB → DXB → JED → ISB). When present, it is the source of truth
  // for the route; the legacy single-sector fields above always mirror
  // sectors[0] so older views/reports keep working.
  sectors?: TicketSector[];
  departureTime?: string;
  arrivalTime?: string;
  passengers: TicketPassenger[];
  purchaseCostSAR: number;
  salePriceSAR: number;
  marginSAR: number; // sale - purchase
  // Fare breakdown (voucher-style detail)
  basicFareSAR?: number;
  otherTaxesSAR?: number;
  psfPercent?: number;
  psfAmountSAR?: number;
  // Airline commission
  airlineCommPercent?: number;
  airlineCommAmountSAR?: number;
  // Withholding tax
  whtPercent?: number;
  whtAmountSAR?: number;
  // Net profit after commission & WHT
  netProfitSAR?: number;
  supplierName: string;
  vendorId?: string; // ledger vendor id when purchased from a vendor
  buyerType: 'agent' | 'customer';
  buyerId: string; // agentId or customerId
  buyerName: string;
  status: 'Booked' | 'Issued' | 'Cancelled' | 'Refunded';
  exchangeRateSARPKR: number;
  buyROE?: number; // Dual ROE: cost side (purchaseCostSAR = purchaseCostPKR / buyROE)
  sellROE?: number; // Dual ROE: revenue side (salePriceSAR = salePricePKR / sellROE)
  purchaseCostPKR: number;
  salePricePKR: number;
  purchaseCurrency?: 'PKR' | 'SAR' | 'USD';
  saleCurrency?: 'PKR' | 'SAR' | 'USD';
  commission: TicketCommission;
  // Invoice / reference fields (from the Ticket Sale form)
  invoiceDate?: string;
  invoiceStatus?: string;
  issueDate?: string;
  orderRef?: string;
  note?: string;
  postTo?: string;
  routeType?: string;
  shirkaId?: string;
  shirkaName?: string;
  // Extra sale-side figures (from the Ticket Sale form)
  airlineChargesSAR?: number;
  airlinePayableSAR?: number;
  chargesSAR?: number;
  custWhPercent?: number;
  custWhAmountSAR?: number;
  discountPercent?: number;
  discountAmountSAR?: number;
  customerReceivableSAR?: number;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt?: string;
  refundedAt?: string;
  refundedBy?: string;
  // Refund details (from the Ticket Refund form)
  refundDate?: string;
  refundStatus?: string;
  refundPenaltySAR?: number;
  refundAirlineReceivableSAR?: number;
  refundCustomerPayableSAR?: number;
  refundNote?: string;
  // Old-style (Bin Hamid legacy software) panel detail — additive only.
  // The old ticket/refund forms carry fields SafarDesk never collected
  // (detailed tax breakup, RF dates, cancellation charges, contact block).
  // Stored as one optional object so existing pages/services are untouched.
  oldStyle?: OldStyleTicketDetail;
}

// Detailed tax breakup from the legacy ticket/refund forms.
export interface OldStyleTaxBreakup {
  apt?: number; // A.P.T / S.P
  ced?: number; // C.E.D / P.K.
  rg?: number; // R.G.
  yq?: number; // Y.Q.
  yr?: number; // Y.R.
  xt?: number; // X.T (sum of the four A/L tax values)
  pk?: number; // PK
  pb?: number; // PB
  otaxA22?: number; // O.Tax (A22)
  kbA?: number; // K.B (A/L)
  kbP?: number; // K.B (P)
  srb?: number; // SRB TAX
  otaxP?: number; // O.Tax (P)
  otaxP22?: number; // O.Tax (P22)
  spStaff?: number; // S.P. (Staff)
  salesF?: number; // Sales (F)
  purF?: number; // Pur (F)
  // Sale-form amounts (the legacy sale form uses amounts, not percents).
  comm?: number; // Commission
  wtA?: number; // WHT (A)
  psfA?: number; // P.S.F. (A)
  psfP?: number; // P.S.F. (P)
  wtP?: number; // WHT (P)
  spP?: number; // S.P. (P)
}

export interface OldStyleTicketDetail {
  siNo?: string;
  validationDate?: string;
  alType?: string; // D / I / U / H / V
  system?: string; // Sabre / Galileo / Amadeus / Online / none
  fiNo?: string;
  exo?: string;
  systemPnr?: string;
  salesman?: string;
  mobile?: string;
  address?: string;
  telephone?: string;
  email?: string;
  idCardNo?: string;
  reference?: string;
  // Per-sector A/L taxes from the legacy form (up to 4 name+value pairs each).
  sectorTaxes?: { name: string; value: number }[][];
  // Raw sector rows as typed (class + date text), for round-trip fidelity.
  sectorClasses?: string[];
  sectorDatesRaw?: string[];
  taxBreakup?: OldStyleTaxBreakup;
  // Refund-only legacy fields.
  rfAirlineDate?: string;
  rfPartyDate?: string;
  cancelChgA?: number;
  cancelChgP?: number;
  rfRefNo?: string;
}
