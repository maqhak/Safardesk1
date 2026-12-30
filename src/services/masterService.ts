import { 
  collection, 
  doc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc,
  getDoc 
} from 'firebase/firestore';
import { db, isConfigPlaceholder } from './firebase';
import { VendorDoc, HotelDoc, VehicleDoc, AirlineDoc, AirportRef, RoomTypeRate } from '../types/master';
import { INITIAL_AIRLINES } from '../data/airlines';
import { AIRPORTS_DATA } from '../data/airports';
import { UserProfile } from '../types/auth';
import { logAuditEvent } from './userService';
import { stripUndefinedDeep } from '../utils/firestoreSanitize';

const VENDORS_COLLECTION = 'vendors';
const HOTELS_COLLECTION = 'hotels';
const VEHICLES_COLLECTION = 'vehicles';
const AIRLINES_COLLECTION = 'airlines';
const LEDGER_ACCOUNTS_COLLECTION = 'ledger_accounts';

const LOCAL_STORAGE_VENDORS_KEY = 'safardesk_vendors_directory';
const LOCAL_STORAGE_HOTELS_KEY = 'safardesk_hotels_directory';
const LOCAL_STORAGE_VEHICLES_KEY = 'safardesk_vehicles_directory';
const LOCAL_STORAGE_AIRLINES_KEY = 'safardesk_airlines_directory';

const INITIAL_VENDORS: VendorDoc[] = [
  {
    id: 'vnd-001',
    vendorCode: 'VND-001',
    name: 'Al-Haramain Group (Sub-Vendor)',
    country: 'Saudi Arabia',
    city: 'Makkah',
    contactPerson: 'Sheikh Mansoor Al-Harbi',
    mobile: '+966 55 981 2938',
    email: 'operations@alharamain-sub-vendor.com.sa',
    notes: 'Primary Saudi visa and ground service provider in Makkah.',
    isActive: true,
    createdAt: '2026-01-10T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
  {
    id: 'vnd-002',
    vendorCode: 'VND-002',
    name: 'Taiba Investments & Hotels Co.',
    country: 'Saudi Arabia',
    city: 'Madinah',
    contactPerson: 'Fahad Al-Mutairi',
    mobile: '+966 54 112 8932',
    email: 'booking@taibahotels.sa',
    notes: 'Direct contracted supplier for Madinah northern area hotels.',
    isActive: true,
    createdAt: '2026-02-01T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
];

const INITIAL_HOTELS: HotelDoc[] = [
  {
    id: 'htl-001',
    name: 'Makkah Clock Royal Tower, A Fairmont Hotel',
    city: 'Makkah',
    starRating: 5,
    vendorId: 'vnd-001',
    distanceFromHaram: '50 meters (Abraj Al Bait)',
    roomTypes: [
      { bedType: 'Double', nightlyRateSAR: 1250 },
      { bedType: 'Triple', nightlyRateSAR: 1550 },
      { bedType: 'Quad', nightlyRateSAR: 1850 },
      { bedType: 'Sharing', nightlyRateSAR: 450 },
    ],
    availabilityNote: 'Available till 25-Nov (High Demand)',
    contactPhone: '+966 12 571 7000',
    notes: 'Direct Haram view quota allocated.',
    isActive: true,
    usedFromCount: 142,
    createdAt: '2026-01-15T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
  {
    id: 'htl-002',
    name: 'The Oberoi Madina',
    city: 'Madinah',
    starRating: 5,
    vendorId: 'vnd-002',
    distanceFromHaram: 'Zero meters (Markaziah)',
    roomTypes: [
      { bedType: 'Double', nightlyRateSAR: 1400 },
      { bedType: 'Triple', nightlyRateSAR: 1750 },
      { bedType: 'Quad', nightlyRateSAR: 2100 },
    ],
    availabilityNote: 'Available till 15-Dec',
    contactPhone: '+966 14 828 8888',
    notes: 'Luxury property facing Masjid an-Nabawi.',
    isActive: true,
    usedFromCount: 98,
    createdAt: '2026-02-05T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
  {
    id: 'htl-003',
    name: 'Swissôtel Al Maqam Makkah',
    city: 'Makkah',
    starRating: 5,
    vendorId: 'vnd-001',
    distanceFromHaram: '100 meters',
    roomTypes: [
      { bedType: 'Double', nightlyRateSAR: 950 },
      { bedType: 'Triple', nightlyRateSAR: 1200 },
      { bedType: 'Sharing', nightlyRateSAR: 350 },
    ],
    availabilityNote: 'Instant confirmation available',
    contactPhone: '+966 12 571 2222',
    notes: 'Reliable Umrah group hotel.',
    isActive: true,
    usedFromCount: 210,
    createdAt: '2026-02-10T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
];

const INITIAL_VEHICLES: VehicleDoc[] = [
  {
    id: 'veh-01',
    vehicleType: 'Car',
    seatCount: 4,
    referenceRateSAR: 250,
    description: 'Sedan (Camry / Hyundai Sonata) for airport transfer JED ⇄ Makkah',
    isActive: true,
  },
  {
    id: 'veh-02',
    vehicleType: 'Staria',
    seatCount: 7,
    referenceRateSAR: 350,
    description: 'Hyundai Staria VIP Van with luggage capacity',
    isActive: true,
  },
  {
    id: 'veh-03',
    vehicleType: 'Hiace',
    seatCount: 12,
    referenceRateSAR: 500,
    description: 'Toyota Hiace High Roof for family groups',
    isActive: true,
  },
  {
    id: 'veh-04',
    vehicleType: 'Coaster',
    seatCount: 22,
    referenceRateSAR: 850,
    description: 'Toyota Coaster AC Bus for medium groups',
    isActive: true,
  },
  {
    id: 'veh-05',
    vehicleType: 'Bus',
    seatCount: 49,
    referenceRateSAR: 1500,
    description: 'Luxury 49-Seater Bus for full Umrah groups (Makkah-Madinah-Jeddah)',
    isActive: true,
  },
];

// --- VENDORS SERVICE ---

export async function fetchVendors(): Promise<VendorDoc[]> {
  let firestoreVendors: VendorDoc[] = [];
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, VENDORS_COLLECTION));
      firestoreVendors = snap.docs.map((d) => {
        const data = d.data() as VendorDoc;
        return { ...data, id: (data as any).id || d.id };
      });
    }
  } catch (err) {
    console.warn('Could not read vendors from Firestore:', err);
  }

  // Merge local-only vendors — Firestore wins on conflict.
  let localVendors: VendorDoc[] = [];
  const stored = localStorage.getItem(LOCAL_STORAGE_VENDORS_KEY);
  if (stored) {
    try {
      localVendors = JSON.parse(stored);
    } catch {
      localVendors = [];
    }
  }
  const byId = new Map<string, VendorDoc>();
  for (const v of localVendors) if (v?.id) byId.set(v.id, v);
  for (const v of firestoreVendors) if (v?.id) byId.set(v.id, v);
  // Owner order 2026-10-22: Sub-Vendor system removed — only main vendors, no shirkas.
  return Array.from(byId.values()).map((v) => ({ ...v, shirkas: [] }));
}

export async function generateNextVendorCode(): Promise<string> {
  const vendors = await fetchVendors();
  const codes = vendors
    .map((v) => {
      const match = v.vendorCode.match(/VND-(\d+)/);
      return match ? parseInt(match[1], 10) : 0;
    })
    .filter((n) => !isNaN(n));

  const maxVal = codes.length > 0 ? Math.max(...codes) : 0;
  const nextVal = maxVal + 1;
  return `VND-${String(nextVal).padStart(3, '0')}`;
}

export async function createVendor(
  actor: UserProfile,
  data: Omit<VendorDoc, 'id' | 'vendorCode' | 'isActive' | 'createdAt' | 'createdBy'>
): Promise<VendorDoc> {
  const vendorCode = await generateNextVendorCode();
  const vendorId = `vnd-${Date.now()}`;

  const newVendor: VendorDoc = {
    ...data,
    id: vendorId,
    vendorCode,
    isActive: true,
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
  };

  // Also auto-create vendor ledger account in ledgerAccounts
  // MUST include title + accountCode (the fields Balances/Accounts pages render) —
  // legacy fields (accountName/agentCode/linkedAgentId) are kept for compatibility,
  // mirroring createAgent's dual-shape ledger doc. Previously only legacy fields
  // were written, so vendor accounts rendered blank and entries could not attach.
  // NOTE: intentionally untyped (not LedgerAccountDoc from types/agent) — the doc
  // carries BOTH the legacy shape and the accounting.ts shape, like createAgent.
  const ledgerDoc = {
    id: `ledger-vnd-${vendorId}`,
    accountType: 'vendor',
    title: data.name,
    accountName: data.name,
    accountCode: vendorCode,
    agentCode: vendorCode,
    linkedId: vendorId,
    linkedAgentId: vendorId, // using linkedAgentId field for vendor link
    isSystem: false,
    isActive: true,
    openingBalance: 0,
    openingBalanceSAR: 0,
    openingBalancePKR: 0,
    currentBalanceSAR: 0,
    currency: 'SAR',
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
  };

  const cleanVendor = stripUndefinedDeep(newVendor);
  const cleanLedger = stripUndefinedDeep(ledgerDoc);

  try {
    if (!isConfigPlaceholder) {
      await Promise.all([
        setDoc(doc(db, VENDORS_COLLECTION, vendorId), cleanVendor),
        setDoc(doc(db, LEDGER_ACCOUNTS_COLLECTION, ledgerDoc.id), cleanLedger),
      ]);
    }
  } catch (err) {
    console.warn('Firestore write failed for vendor:', err);
  }

  const vendors = await fetchVendors();
  try { localStorage.setItem(LOCAL_STORAGE_VENDORS_KEY, JSON.stringify([cleanVendor, ...vendors.filter((v) => v.id !== vendorId)])); } catch { /* quota: Firestore is source of truth */ }

  // Also persist the auto-created ledger account locally (same key the ledger pages read)
  try {
    const LEDGER_LOCAL_KEY = 'safardesk_ledger_accounts_v5';
    const stored = localStorage.getItem(LEDGER_LOCAL_KEY);
    const existing: any[] = stored ? JSON.parse(stored) : [];
    if (!existing.some((a) => a.id === cleanLedger.id)) {
      try { localStorage.setItem(LEDGER_LOCAL_KEY, JSON.stringify([cleanLedger, ...existing])); } catch { /* quota: Firestore is source of truth */ }
    }
  } catch { /* best-effort */ }

  // Log audit
  await logAuditEvent({
    action: 'CREATE_VENDOR',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vendorId,
    targetUserName: data.name,
    details: { vendorCode, country: data.country },
  });

  return newVendor;
}

export async function updateVendor(
  actor: UserProfile,
  vendorId: string,
  updateData: Partial<VendorDoc>
): Promise<VendorDoc> {
  const vendors = await fetchVendors();
  const index = vendors.findIndex((v) => v.id === vendorId);
  if (index === -1) throw new Error('Vendor not found.');

  const updated: VendorDoc = {
    ...vendors[index],
    ...updateData,
    updatedAt: new Date().toISOString(),
  };

  try {
    if (!isConfigPlaceholder) {
      await updateDoc(doc(db, VENDORS_COLLECTION, vendorId), stripUndefinedDeep({ ...updated }) as any);
    }
  } catch (err) {
    console.warn('Firestore update vendor failed:', err);
  }

  vendors[index] = updated;
  try { localStorage.setItem(LOCAL_STORAGE_VENDORS_KEY, JSON.stringify(vendors)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'UPDATE_VENDOR',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vendorId,
    targetUserName: updated.name,
    details: updateData,
  });

  return updated;
}

export async function toggleVendorStatus(actor: UserProfile, vendorId: string): Promise<void> {
  const vendors = await fetchVendors();
  const v = vendors.find((item) => item.id === vendorId);
  if (!v) throw new Error('Vendor not found.');

  const newState = !v.isActive;
  try {
    if (!isConfigPlaceholder) {
      await updateDoc(doc(db, VENDORS_COLLECTION, vendorId), stripUndefinedDeep({ isActive: newState }));
    }
  } catch (err) {
    console.warn('Toggle vendor status failed:', err);
  }

  const updated = vendors.map((item) => (item.id === vendorId ? { ...item, isActive: newState } : item));
  try { localStorage.setItem(LOCAL_STORAGE_VENDORS_KEY, JSON.stringify(updated)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: newState ? 'VENDOR_ACTIVATED' : 'VENDOR_DEACTIVATED',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vendorId,
    targetUserName: v.name,
    details: { newState },
  });
}

/**
 * Requirement 6 (vendors): deleting a vendor that is referenced anywhere is
 * blocked — the vendor is deactivated instead. The vendor's ledger account is
 * NEVER deleted: historical ledger entries point at it, so it must survive.
 */
export async function deleteOrDeactivateVendor(actor: UserProfile, vendorId: string): Promise<string> {
  if (actor.role !== 'owner') {
    throw new Error('Only the Owner can delete a vendor.');
  }
  const vendors = await fetchVendors();
  const v = vendors.find((item) => item.id === vendorId);
  if (!v) throw new Error('Vendor not found.');

  // Reference check 1: hotels linked to this vendor
  const hotels = await fetchHotels();
  const linkedHotels = hotels.filter((h) => h.vendorId === vendorId);

  // Reference check 2: the linked ledger account carries a non-zero balance.
  // Stranding a payable/receivable is worse than keeping the vendor row.
  let ledgerBalance = 0;
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, LEDGER_ACCOUNTS_COLLECTION));
      const acc: any = snap.docs
        .map((d) => d.data())
        .find((a: any) => a.linkedAgentId === vendorId || a.linkedId === vendorId);
      if (acc) ledgerBalance = Number(acc.currentBalanceSAR || 0);
    }
  } catch (err) {
    console.warn('Vendor ledger balance check failed:', err);
  }

  const reasons: string[] = [];
  if (linkedHotels.length > 0) {
    reasons.push(`${linkedHotels.length} hotel${linkedHotels.length > 1 ? 's' : ''} linked`);
  }
  if (ledgerBalance !== 0) {
    reasons.push(`ledger balance SAR ${ledgerBalance}`);
  }

  if (reasons.length > 0) {
    // Deactivate only (never toggle — an already-inactive vendor must stay inactive)
    if (v.isActive) {
      await toggleVendorStatus(actor, vendorId);
    }
    return `Vendor "${v.name}" cannot be deleted (${reasons.join('; ')}). It has been safely deactivated instead.`;
  }

  try {
    if (!isConfigPlaceholder) {
      await deleteDoc(doc(db, VENDORS_COLLECTION, vendorId));
    }
  } catch (err) {
    console.warn('Delete vendor failed:', err);
  }

  const remaining = vendors.filter((item) => item.id !== vendorId);
  try { localStorage.setItem(LOCAL_STORAGE_VENDORS_KEY, JSON.stringify(remaining)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'DELETE_VENDOR',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vendorId,
    targetUserName: v.name,
    details: {},
  });

  return `Vendor "${v.name}" deleted successfully.`;
}

// --- HOTELS SERVICE ---

export async function fetchHotels(): Promise<HotelDoc[]> {
  let firestoreHotels: HotelDoc[] = [];
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, HOTELS_COLLECTION));
      firestoreHotels = snap.docs.map((d) => {
        const data = d.data() as HotelDoc;
        return { ...data, id: (data as any).id || d.id };
      });
    }
  } catch (err) {
    console.warn('Could not read hotels from Firestore:', err);
  }

  // Merge local-only hotels — Firestore wins on conflict.
  let localHotels: HotelDoc[] = [];
  const stored = localStorage.getItem(LOCAL_STORAGE_HOTELS_KEY);
  if (stored) {
    try {
      localHotels = JSON.parse(stored);
    } catch {
      localHotels = [];
    }
  }
  const byId = new Map<string, HotelDoc>();
  for (const h of localHotels) if (h?.id) byId.set(h.id, h);
  for (const h of firestoreHotels) if (h?.id) byId.set(h.id, h);
  return Array.from(byId.values());
}

export async function createHotel(
  actor: UserProfile,
  data: Omit<HotelDoc, 'id' | 'usedFromCount' | 'createdAt' | 'createdBy'>
): Promise<HotelDoc> {
  const hotelId = `htl-${Date.now()}`;
  const newHotel: HotelDoc = {
    ...data,
    id: hotelId,
    usedFromCount: 0,
    isActive: true,
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
  };

  try {
    if (!isConfigPlaceholder) {
      await setDoc(doc(db, HOTELS_COLLECTION, hotelId), stripUndefinedDeep(newHotel));
    }
  } catch (err) {
    console.warn('Firestore write failed for hotel:', err);
  }

  const hotels = await fetchHotels();
  try { localStorage.setItem(LOCAL_STORAGE_HOTELS_KEY, JSON.stringify([newHotel, ...hotels.filter((h) => h.id !== hotelId)])); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'CREATE_HOTEL',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: hotelId,
    targetUserName: data.name,
    details: { city: data.city, vendorId: data.vendorId, stars: data.starRating },
  });

  return newHotel;
}

export async function updateHotel(
  actor: UserProfile,
  hotelId: string,
  updateData: Partial<HotelDoc>
): Promise<HotelDoc> {
  const hotels = await fetchHotels();
  const index = hotels.findIndex((h) => h.id === hotelId);
  if (index === -1) throw new Error('Hotel not found.');

  const updated: HotelDoc = {
    ...hotels[index],
    ...updateData,
    updatedAt: new Date().toISOString(),
  };

  try {
    if (!isConfigPlaceholder) {
      await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), stripUndefinedDeep({ ...updated }) as any);
    }
  } catch (err) {
    console.warn('Firestore update hotel failed:', err);
  }

  hotels[index] = updated;
  try { localStorage.setItem(LOCAL_STORAGE_HOTELS_KEY, JSON.stringify(hotels)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'UPDATE_HOTEL',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: hotelId,
    targetUserName: updated.name,
    details: updateData,
  });

  return updated;
}

export async function toggleHotelStatus(actor: UserProfile, hotelId: string): Promise<void> {
  const hotels = await fetchHotels();
  const h = hotels.find((item) => item.id === hotelId);
  if (!h) throw new Error('Hotel not found.');

  const newState = !h.isActive;
  try {
    if (!isConfigPlaceholder) {
      await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), stripUndefinedDeep({ isActive: newState }));
    }
  } catch (err) {
    console.warn('Toggle hotel status failed:', err);
  }

  const updated = hotels.map((item) => (item.id === hotelId ? { ...item, isActive: newState } : item));
  try { localStorage.setItem(LOCAL_STORAGE_HOTELS_KEY, JSON.stringify(updated)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: newState ? 'HOTEL_ACTIVATED' : 'HOTEL_DEACTIVATED',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: hotelId,
    targetUserName: h.name,
    details: { newState },
  });
}

/**
 * Requirement 6: Deleting a hotel/vendor that is referenced anywhere is blocked; offer Deactivate instead.
 */
export async function deleteOrDeactivateHotel(actor: UserProfile, hotelId: string): Promise<string> {
  const hotels = await fetchHotels();
  const h = hotels.find((item) => item.id === hotelId);
  if (!h) throw new Error('Hotel not found.');

  // Check if referenced or used
  if (h.usedFromCount > 0) {
    await toggleHotelStatus(actor, hotelId);
    return `Hotel "${h.name}" has been referenced in ${h.usedFromCount} vouchers and cannot be deleted. It has been safely deactivated instead.`;
  }

  try {
    if (!isConfigPlaceholder) {
      await deleteDoc(doc(db, HOTELS_COLLECTION, hotelId));
    }
  } catch (err) {
    console.warn('Delete hotel failed:', err);
  }

  const remaining = hotels.filter((item) => item.id !== hotelId);
  try { localStorage.setItem(LOCAL_STORAGE_HOTELS_KEY, JSON.stringify(remaining)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'DELETE_HOTEL',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: hotelId,
    targetUserName: h.name,
    details: {},
  });

  return `Hotel "${h.name}" deleted successfully.`;
}

// --- VEHICLES SERVICE ---

export async function fetchVehicles(): Promise<VehicleDoc[]> {
  let firestoreVehicles: VehicleDoc[] = [];
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, VEHICLES_COLLECTION));
      firestoreVehicles = snap.docs.map((d) => {
        const data = d.data() as VehicleDoc;
        return { ...data, id: (data as any).id || d.id };
      });
    }
  } catch (err) {
    console.warn('Could not read vehicles from Firestore:', err);
  }

  // Merge local-only vehicles — Firestore wins on conflict.
  let localVehicles: VehicleDoc[] = [];
  const stored = localStorage.getItem(LOCAL_STORAGE_VEHICLES_KEY);
  if (stored) {
    try {
      localVehicles = JSON.parse(stored);
    } catch {
      localVehicles = [];
    }
  }
  const byId = new Map<string, VehicleDoc>();
  for (const v of localVehicles) if (v?.id) byId.set(v.id, v);
  for (const v of firestoreVehicles) if (v?.id) byId.set(v.id, v);
  return Array.from(byId.values());
}

export async function updateVehicleReferenceRate(
  actor: UserProfile,
  vehicleId: string,
  newRate: number
): Promise<void> {
  const vehicles = await fetchVehicles();
  const updated = vehicles.map((v) => (v.id === vehicleId ? { ...v, referenceRateSAR: newRate } : v));
  try { localStorage.setItem(LOCAL_STORAGE_VEHICLES_KEY, JSON.stringify(updated)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'UPDATE_VEHICLE_RATE',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vehicleId,
    details: { newRate },
  });
}

export async function createVehicle(
  actor: UserProfile,
  data: Omit<VehicleDoc, 'id' | 'isActive' | 'usedFromCount'>
): Promise<VehicleDoc> {
  const existing = await fetchVehicles();
  const vehicleId = `veh-${Date.now()}`;
  const newVehicle: VehicleDoc = {
    ...data,
    id: vehicleId,
    isActive: true,
    usedFromCount: 0,
  };

  const updated = [newVehicle, ...existing];
  try { localStorage.setItem(LOCAL_STORAGE_VEHICLES_KEY, JSON.stringify(updated)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'CREATE_VEHICLE',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vehicleId,
    targetUserName: data.vehicleType,
    details: data,
  });

  return newVehicle;
}

export async function updateVehicle(
  actor: UserProfile,
  vehicleId: string,
  updateData: Partial<VehicleDoc>
): Promise<VehicleDoc> {
  const existing = await fetchVehicles();
  const idx = existing.findIndex(v => v.id === vehicleId);
  if (idx === -1) throw new Error('Vehicle not found.');

  const updated: VehicleDoc = {
    ...existing[idx],
    ...updateData,
  };

  existing[idx] = updated;
  try { localStorage.setItem(LOCAL_STORAGE_VEHICLES_KEY, JSON.stringify(existing)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'UPDATE_VEHICLE',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vehicleId,
    targetUserName: updated.vehicleType,
    details: updateData,
  });

  return updated;
}

export async function toggleVehicleStatus(actor: UserProfile, vehicleId: string): Promise<void> {
  const existing = await fetchVehicles();
  const v = existing.find(item => item.id === vehicleId);
  if (!v) throw new Error('Vehicle not found.');

  const newState = !v.isActive;
  const updated = existing.map(item => item.id === vehicleId ? { ...item, isActive: newState } : item);
  try { localStorage.setItem(LOCAL_STORAGE_VEHICLES_KEY, JSON.stringify(updated)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: newState ? 'VEHICLE_ACTIVATED' : 'VEHICLE_DEACTIVATED',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vehicleId,
    targetUserName: v.vehicleType,
    details: { newState },
  });
}

export async function deleteVehicle(actor: UserProfile, vehicleId: string): Promise<void> {
  const existing = await fetchVehicles();
  const v = existing.find(item => item.id === vehicleId);
  if (!v) throw new Error('Vehicle not found.');

  if ((v.usedFromCount || 0) > 0) {
    throw new Error(`Cannot delete vehicle type "${v.vehicleType}" because it has been referenced in ${v.usedFromCount} active vouchers. Please deactivate instead.`);
  }

  const updated = existing.filter(item => item.id !== vehicleId);
  try { localStorage.setItem(LOCAL_STORAGE_VEHICLES_KEY, JSON.stringify(updated)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'DELETE_VEHICLE',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: vehicleId,
    targetUserName: v.vehicleType,
    details: {},
  });
}

// --- AIRLINES SERVICE ---

export async function fetchAirlines(): Promise<AirlineDoc[]> {
  let firestoreAirlines: AirlineDoc[] = [];
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, AIRLINES_COLLECTION));
      firestoreAirlines = snap.docs.map((d) => {
        const data = d.data() as AirlineDoc;
        return { ...data, id: (data as any).id || d.id };
      });
    }
  } catch (err) {
    console.warn('Could not read airlines from Firestore:', err);
  }

  // Merge local-only airlines — Firestore wins on conflict.
  let localAirlines: AirlineDoc[] = [];
  const stored = localStorage.getItem(LOCAL_STORAGE_AIRLINES_KEY);
  if (stored) {
    try {
      localAirlines = JSON.parse(stored);
    } catch {
      localAirlines = [];
    }
  }
  const byId = new Map<string, AirlineDoc>();
  for (const a of localAirlines) if (a?.id) byId.set(a.id, a);
  for (const a of firestoreAirlines) if (a?.id) byId.set(a.id, a);
  return Array.from(byId.values());
}

export async function createAirline(
  actor: UserProfile,
  data: Omit<AirlineDoc, 'id' | 'isActive' | 'createdAt' | 'createdBy'>
): Promise<AirlineDoc> {
  const iataUpper = data.iataCode.trim().toUpperCase();
  if (iataUpper.length !== 2) {
    throw new Error('IATA code must be exactly 2 characters (e.g. SV, EK).');
  }

  const existing = await fetchAirlines();
  if (existing.some((a) => a.iataCode.toUpperCase() === iataUpper)) {
    throw new Error(`Airline with IATA code "${iataUpper}" already exists. Duplicate IATA codes are rejected.`);
  }

  const airlineId = `airline-${iataUpper.toLowerCase()}-${Date.now()}`;
  const newAirline: AirlineDoc = {
    ...data,
    iataCode: iataUpper,
    id: airlineId,
    isActive: true,
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
  };

  try {
    if (!isConfigPlaceholder) {
      await setDoc(doc(db, AIRLINES_COLLECTION, airlineId), stripUndefinedDeep(newAirline));
    }
  } catch (err) {
    console.warn('Firestore write failed for airline:', err);
  }

  const updatedList = [newAirline, ...existing];
  try { localStorage.setItem(LOCAL_STORAGE_AIRLINES_KEY, JSON.stringify(updatedList)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'CREATE_AIRLINE',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: airlineId,
    targetUserName: data.name,
    details: { iataCode: iataUpper },
  });

  return newAirline;
}

export async function updateAirline(
  actor: UserProfile,
  airlineId: string,
  updateData: Partial<AirlineDoc>
): Promise<AirlineDoc> {
  const existing = await fetchAirlines();
  const index = existing.findIndex((a) => a.id === airlineId);
  if (index === -1) throw new Error('Airline not found.');

  if (updateData.iataCode) {
    const iataUpper = updateData.iataCode.trim().toUpperCase();
    if (iataUpper.length !== 2) throw new Error('IATA code must be exactly 2 characters.');
    if (existing.some((a) => a.iataCode.toUpperCase() === iataUpper && a.id !== airlineId)) {
      throw new Error(`Airline with IATA code "${iataUpper}" already exists.`);
    }
    updateData.iataCode = iataUpper;
  }

  const updated: AirlineDoc = {
    ...existing[index],
    ...updateData,
    updatedAt: new Date().toISOString(),
  };

  try {
    if (!isConfigPlaceholder) {
      await updateDoc(doc(db, AIRLINES_COLLECTION, airlineId), stripUndefinedDeep(updated) as any);
    }
  } catch (err) {
    console.warn('Firestore update airline failed:', err);
  }

  existing[index] = updated;
  try { localStorage.setItem(LOCAL_STORAGE_AIRLINES_KEY, JSON.stringify(existing)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'UPDATE_AIRLINE',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: airlineId,
    targetUserName: updated.name,
    details: updateData,
  });

  return updated;
}

export async function toggleAirlineStatus(actor: UserProfile, airlineId: string): Promise<void> {
  const existing = await fetchAirlines();
  const a = existing.find((item) => item.id === airlineId);
  if (!a) throw new Error('Airline not found.');

  const newState = !a.isActive;
  try {
    if (!isConfigPlaceholder) {
      await updateDoc(doc(db, AIRLINES_COLLECTION, airlineId), stripUndefinedDeep({ isActive: newState }));
    }
  } catch (err) {
    console.warn('Toggle airline status failed:', err);
  }

  const updatedList = existing.map((item) => (item.id === airlineId ? { ...item, isActive: newState } : item));
  try { localStorage.setItem(LOCAL_STORAGE_AIRLINES_KEY, JSON.stringify(updatedList)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: newState ? 'AIRLINE_ACTIVATED' : 'AIRLINE_DEACTIVATED',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: airlineId,
    targetUserName: a.name,
    details: { newState },
  });
}

/**
 * Airlines carry no ledger accounts and no usage counters — hard delete,
 * from Firestore and local cache, with an audit entry.
 */
export async function deleteAirline(actor: UserProfile, airlineId: string): Promise<void> {
  if (actor.role !== 'owner') {
    throw new Error('Only the Owner can delete an airline.');
  }
  const existing = await fetchAirlines();
  const a = existing.find((item) => item.id === airlineId);
  if (!a) throw new Error('Airline not found.');

  try {
    if (!isConfigPlaceholder) {
      await deleteDoc(doc(db, AIRLINES_COLLECTION, airlineId));
    }
  } catch (err) {
    console.warn('Delete airline failed:', err);
  }

  const updatedList = existing.filter((item) => item.id !== airlineId);
  try { localStorage.setItem(LOCAL_STORAGE_AIRLINES_KEY, JSON.stringify(updatedList)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'DELETE_AIRLINE',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: airlineId,
    targetUserName: a.name,
    details: { iataCode: a.iataCode },
  });
}

export async function fetchAirports(): Promise<AirportRef[]> {
  return AIRPORTS_DATA;
}


/**
 * Repair: create missing ledger accounts for vendors that don't have one.
 * (Old vendors were created before the auto-ledger fix, or their Firestore
 * write failed on undefined fields.) Safe to run repeatedly — skips existing.
 */
export async function backfillMissingVendorLedgerAccounts(actor: UserProfile): Promise<{
  created: number;
  skipped: number;
  repaired: number;
}> {
  const { stripUndefinedDeep: strip } = await import('../utils/firestoreSanitize');
  const vendors = await fetchVendors();

  // Existing ledger account ids (Firestore + local)
  let existingIds = new Set<string>();
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, LEDGER_ACCOUNTS_COLLECTION));
      snap.docs.forEach((d) => existingIds.add(d.id));
    }
  } catch { /* fall through to local check */ }
  try {
    const stored = localStorage.getItem('safardesk_ledger_accounts_v5');
    const local: any[] = stored ? JSON.parse(stored) : [];
    local.forEach((a) => a && a.id && existingIds.add(a.id));
  } catch { /* ignore */ }
  try {
    const stored2 = localStorage.getItem('safardesk_ledger_accounts_directory');
    const local2: any[] = stored2 ? JSON.parse(stored2) : [];
    local2.forEach((a) => a && a.id && existingIds.add(a.id));
  } catch { /* ignore */ }

  let created = 0;
  let skipped = 0;
  let repaired = 0;
  const newLocal: any[] = [];

  for (const v of vendors) {
    const ledgerId = `ledger-vnd-${v.id}`;
    // Also match by linkedAgentId for older naming variants
    const hasLedger = existingIds.has(ledgerId);
    if (hasLedger) {
      skipped += 1;
      // Repair: legacy vendor ledger docs only had accountName/agentCode —
      // fill the title/accountCode fields the Balances/Accounts pages render.
      if (!isConfigPlaceholder) {
        try {
          const snap = await getDoc(doc(db, LEDGER_ACCOUNTS_COLLECTION, ledgerId));
          const existing = snap.exists() ? (snap.data() as any) : null;
          if (existing && (!existing.title || !existing.accountCode)) {
            await setDoc(doc(db, LEDGER_ACCOUNTS_COLLECTION, ledgerId), stripUndefinedDeep({
              title: v.name,
              accountCode: v.vendorCode,
              linkedId: v.id,
              isSystem: false,
              isActive: true,
              openingBalanceSAR: 0,
              openingBalancePKR: 0,
            }), { merge: true });
            repaired += 1;
          }
        } catch (err) {
          console.warn('Backfill vendor ledger repair failed for', v.id, err);
        }
      }
      continue;
    }
    const ledgerDoc = strip({
      id: ledgerId,
      accountType: 'vendor',
      // Dual-shape doc (legacy + accounting.ts fields), mirroring createAgent —
      // title/accountCode are what Balances/Accounts pages render.
      title: v.name,
      accountCode: v.vendorCode,
      linkedId: v.id,
      linkedAgentId: v.id,
      agentCode: v.vendorCode,
      accountName: v.name,
      isSystem: false,
      isActive: true,
      openingBalance: 0,
      openingBalanceSAR: 0,
      openingBalancePKR: 0,
      currentBalanceSAR: 0,
      currency: 'SAR',
      createdAt: new Date().toISOString(),
      createdBy: actor.uid,
    });
    try {
      if (!isConfigPlaceholder) {
        await setDoc(doc(db, LEDGER_ACCOUNTS_COLLECTION, ledgerId), stripUndefinedDeep(ledgerDoc));
      }
    } catch (err) {
      console.warn('Backfill ledger write failed for vendor', v.id, err);
    }
    newLocal.push(ledgerDoc);
    existingIds.add(ledgerId);
    created += 1;
  }

  if (newLocal.length > 0) {
    try {
      const KEY = 'safardesk_ledger_accounts_v5';
      const stored = localStorage.getItem(KEY);
      const existing: any[] = stored ? JSON.parse(stored) : [];
      try { localStorage.setItem(KEY, JSON.stringify([...newLocal, ...existing])); } catch { /* quota: Firestore is source of truth */ }
    } catch { /* best-effort */ }
  }

  await logAuditEvent({
    action: 'BACKFILL_VENDOR_LEDGERS',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: 'vendors',
    targetUserName: 'vendor-ledger-backfill',
    details: { created, skipped, repaired },
  });

  return { created, skipped, repaired };
}
