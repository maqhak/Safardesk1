import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  limit 
} from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signOut as secondarySignOut } from 'firebase/auth';
import { db, isConfigPlaceholder } from './firebase';
import { firebaseConfig, TENANT } from '../config';
import { getCurrentRate } from '../services/exchangeRateService';
import { AgentDoc, LedgerAccountDoc, AgentBalanceInfo } from '../types/agent';
import { UserProfile, UserDoc } from '../types/auth';
import { logAuditEvent, fetchAllUsers } from './userService';
import { stripUndefinedDeep } from '../utils/firestoreSanitize';

const AGENTS_COLLECTION = 'agents';
const LEDGER_ACCOUNTS_COLLECTION = 'ledger_accounts';
const USERS_COLLECTION = 'users';

const LOCAL_STORAGE_AGENTS_KEY = 'safardesk_agents_directory';
const LOCAL_STORAGE_LEDGERS_KEY = 'safardesk_ledger_accounts_directory';

/**
 * Seeded initial agents for development / preview testing
 */
const INITIAL_AGENTS: AgentDoc[] = [
  {
    id: 'agent-001',
    agentCode: 'AGT-001',
    companyName: 'Al-Barakah Travel & Tours Karachi',
    contactPerson: 'Hamza Siddiqui',
    mobile: '+92 300 1234567',
    city: 'Karachi',
    email: 'agent.karachi@albarakah-travel.pk',
    dueLimitSAR: 50000,
    exchangeRatePKRRate: 74.50,
    notes: 'Premium Umrah B2B distributor in Sindh region. Bi-weekly settlement via Al-Rajhi.',
    isActive: true,
    userId: 'demo-agent-001',
    createdAt: '2026-03-10T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
  {
    id: 'agent-002',
    agentCode: 'AGT-002',
    companyName: 'Falcon International Travels Lahore',
    contactPerson: 'Naveed Butt',
    mobile: '+92 321 9876543',
    city: 'Lahore',
    email: 'agent.lahore@falcon-travels.pk',
    dueLimitSAR: 75000,
    exchangeRatePKRRate: 75.00,
    notes: 'High volume Umrah and group flight ticketing partner in Punjab.',
    isActive: true,
    userId: 'demo-agent-002',
    createdAt: '2026-04-05T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
  {
    id: 'agent-003',
    agentCode: 'AGT-003',
    companyName: 'Makkah Direct Rawalpindi',
    contactPerson: 'Irfan Abbasi',
    mobile: '+92 333 4567890',
    city: 'Rawalpindi',
    email: 'agent.rwp@makkahdirect.pk',
    dueLimitSAR: 30000,
    exchangeRatePKRRate: 74.20,
    notes: 'Northern region Umrah group coordinator. Currently near credit ceiling.',
    isActive: true,
    userId: 'demo-agent-003',
    createdAt: '2026-05-12T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
];

/**
 * Seeded initial ledger accounts
 */
const INITIAL_LEDGER_ACCOUNTS: LedgerAccountDoc[] = [
  {
    id: 'ledger-agt-001',
    accountType: 'agent',
    linkedAgentId: 'agent-001',
    agentCode: 'AGT-001',
    accountName: 'Al-Barakah Travel & Tours Karachi',
    openingBalance: 0,
    currentBalanceSAR: 14250, // Active receivable
    currency: 'SAR',
    createdAt: '2026-03-10T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
  {
    id: 'ledger-agt-002',
    accountType: 'agent',
    linkedAgentId: 'agent-002',
    agentCode: 'AGT-002',
    accountName: 'Falcon International Travels Lahore',
    openingBalance: 0,
    currentBalanceSAR: 84200, // OVER LIMIT (84,200 > 75,000)
    currency: 'SAR',
    createdAt: '2026-04-05T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
  {
    id: 'ledger-agt-003',
    accountType: 'agent',
    linkedAgentId: 'agent-003',
    agentCode: 'AGT-003',
    accountName: 'Makkah Direct Rawalpindi',
    openingBalance: 0,
    currentBalanceSAR: 28900, // Within 30,000
    currency: 'SAR',
    createdAt: '2026-05-12T00:00:00Z',
    createdBy: 'demo-owner-001',
  },
];

/**
 * Get all ledger accounts
 */
export async function fetchLedgerAccounts(): Promise<LedgerAccountDoc[]> {
  let firestoreLedgers: LedgerAccountDoc[] = [];
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, LEDGER_ACCOUNTS_COLLECTION));
      firestoreLedgers = snap.docs.map((d) => {
        const data = d.data() as LedgerAccountDoc;
        return { ...data, id: (data as any).id || d.id };
      });
    }
  } catch (err) {
    console.warn('Could not read ledger accounts from Firestore:', err);
  }

  // Merge local-only ledger accounts — Firestore wins on id conflict.
  let localLedgers: LedgerAccountDoc[] = [];
  const stored = localStorage.getItem(LOCAL_STORAGE_LEDGERS_KEY);
  if (stored) {
    try {
      localLedgers = JSON.parse(stored);
    } catch {
      localLedgers = [];
    }
  }
  const byId = new Map<string, LedgerAccountDoc>();
  for (const l of localLedgers) if ((l as any)?.id) byId.set((l as any).id, l);
  for (const l of firestoreLedgers) if ((l as any)?.id) byId.set((l as any).id, l);
  return Array.from(byId.values());
}

/**
 * Get all agents
 */
/**
 * All IDs that identify one agent: the agent master ID + its ledger account ID.
 * Distribution stores the LEDGER account ID on visas/invoices; agent dropdowns
 * and logins use the MASTER ID. A visa belongs to the agent if its agentId
 * matches either one.
 */
export async function getAgentIdentityIds(agentMasterId: string): Promise<string[]> {
  const ids = new Set<string>([agentMasterId]);
  try {
    const ledgers = await fetchLedgerAccounts();
    ledgers.forEach((l: any) => {
      const linked = l.linkedAgentId || l.linkedId;
      if (linked === agentMasterId) ids.add(l.id);
      // Also handle the reverse: if the caller passed a ledger ID, add its master
      if (l.id === agentMasterId && linked) ids.add(linked);
    });
    // Convention fallback: ledger-<masterId>
    ids.add(`ledger-${agentMasterId}`);
  } catch {
    // fallback: master ID + conventional ledger ID
  }
  return [...ids];
}

export async function fetchAgents(): Promise<AgentDoc[]> {
  let firestoreAgents: AgentDoc[] = [];
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, AGENTS_COLLECTION));
      firestoreAgents = snap.docs.map((d) => {
        const data = d.data() as AgentDoc;
        return { ...data, id: (data as any).id || d.id };
      });
    }
  } catch (err) {
    console.warn('Could not read agents from Firestore:', err);
  }

  // Merge local-only agents — Firestore wins on id conflict.
  let localAgents: AgentDoc[] = [];
  const stored = localStorage.getItem(LOCAL_STORAGE_AGENTS_KEY);
  if (stored) {
    try {
      localAgents = JSON.parse(stored);
    } catch {
      localAgents = [];
    }
  }
  const byId = new Map<string, AgentDoc>();
  for (const a of localAgents) if ((a as any)?.id) byId.set((a as any).id, a);
  for (const a of firestoreAgents) if ((a as any)?.id) byId.set((a as any).id, a);
  return Array.from(byId.values());
}

/**
 * Auto-generate next agent code, e.g. "AGT-001", "AGT-004"
 */
export async function generateNextAgentCode(): Promise<string> {
  const agents = await fetchAgents();
  const codes = agents
    .map((a) => {
      const match = a.agentCode.match(/AGT-(\d+)/);
      return match ? parseInt(match[1], 10) : 0;
    })
    .filter((n) => !isNaN(n));

  const maxVal = codes.length > 0 ? Math.max(...codes) : 0;
  const nextVal = maxVal + 1;
  return `AGT-${String(nextVal).padStart(3, '0')}`;
}

/**
 * Helper to calculate agent balance in SAR and PKR, and check due-limit
 */
export async function getAgentBalance(agentId: string): Promise<AgentBalanceInfo> {
  const [agents, ledgers] = await Promise.all([fetchAgents(), fetchLedgerAccounts()]);
  const agent = agents.find((a) => a.id === agentId);
  const ledger = ledgers.find((l) => l.linkedAgentId === agentId);

  const balanceSAR = ledger ? ledger.currentBalanceSAR : 0;
  const rate = agent ? agent.exchangeRatePKRRate || getCurrentRate('SAR-PKR') : getCurrentRate('SAR-PKR');
  const dueLimitSAR = agent ? agent.dueLimitSAR : 0;
  const balancePKR = balanceSAR * rate;

  const isOverLimit = balanceSAR > dueLimitSAR;
  const overLimitAmountSAR = isOverLimit ? balanceSAR - dueLimitSAR : 0;

  return {
    agentId,
    agentCode: agent?.agentCode || '',
    companyName: agent?.companyName || 'Unknown Agent',
    balanceSAR,
    balancePKR,
    dueLimitSAR,
    exchangeRatePKRRate: rate,
    isOverLimit,
    overLimitAmountSAR,
  };
}

/**
 * Add Agent Unified Flow (Owner only):
 * 1. Creates Firebase Auth user
 * 2. Creates `users` doc with role "agent" linked to new agentId
 * 3. Creates `agents` doc
 * 4. Auto-creates `ledgerAccounts` doc with opening balance 0
 * 5. Writes to auditLog
 */
/**
 * Create an Agent WITHOUT login credentials (login is set up later via setupAgentLogin).
 * Used by the simplified Add Agent form (only Party name + Owner name mandatory)
 * and by dual-role vendor creation (linked agent shares the vendor's ledger account).
 */
export async function createAgentBasic(
  actor: UserProfile,
  data: {
    companyName: string;
    contactPerson: string;
    mobile?: string;
    city?: string;
    email?: string;
    dueLimitSAR?: number;
    exchangeRatePKRRate?: number;
    defaultSellingPricePerVisa?: number;
    notes?: string;
    alsoVendor?: boolean;
    linkedVendorId?: string;
    skipLedger?: boolean; // dual-role: postings go to the shared vendor account
  }
): Promise<{ agent: AgentDoc }> {
  if (actor.role !== 'owner') {
    throw new Error('Unauthorized: Only the agency Owner can register new B2B agents.');
  }
  if (!data.companyName?.trim() || !data.contactPerson?.trim()) {
    throw new Error('Party name and Owner name are required.');
  }

  const agentCode = await generateNextAgentCode();
  const agentId = `agent-${Date.now()}`;

  const agentDocData: AgentDoc = {
    id: agentId,
    agentCode,
    companyName: data.companyName.trim(),
    contactPerson: data.contactPerson.trim(),
    mobile: data.mobile?.trim() || '',
    city: data.city?.trim() || '',
    email: (data.email?.trim() || '').toLowerCase(),
    dueLimitSAR: Number(data.dueLimitSAR) || 0,
    exchangeRatePKRRate: Number(data.exchangeRatePKRRate) || getCurrentRate('SAR-PKR'),
    defaultSellingPricePerVisa: data.defaultSellingPricePerVisa && data.defaultSellingPricePerVisa > 0 ? data.defaultSellingPricePerVisa : undefined,
    notes: data.notes?.trim() || '',
    isActive: true,
    alsoVendor: data.alsoVendor || undefined,
    linkedVendorId: data.linkedVendorId || undefined,
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
  };

  const writes: Promise<void>[] = [];
  if (!isConfigPlaceholder) {
    writes.push(setDoc(doc(db, AGENTS_COLLECTION, agentId), stripUndefinedDeep(agentDocData)) as Promise<void>);
  }
  if (!data.skipLedger) {
    const ledgerDocData = {
      id: `ledger-${agentId}`,
      accountCode: agentCode,
      accountType: 'agent' as const,
      title: data.companyName.trim(),
      accountName: data.companyName.trim(),
      linkedId: agentId,
      linkedAgentId: agentId,
      agentCode,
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
    if (!isConfigPlaceholder) {
      writes.push(setDoc(doc(db, LEDGER_ACCOUNTS_COLLECTION, ledgerDocData.id), stripUndefinedDeep(ledgerDocData)) as Promise<void>);
    }
    try { localStorage.setItem(LOCAL_STORAGE_LEDGERS_KEY, JSON.stringify([ledgerDocData, ...(await fetchLedgerAccounts())])); } catch { /* ignore */ }
  }
  try {
    await Promise.all(writes);
  } catch (err) {
    throw new Error(`Agent created but sync failed: ${err instanceof Error ? err.message : String(err)}. Please retry.`);
  }
  try {
    const existingAgents = await fetchAgents().catch(() => []);
    try { localStorage.setItem(LOCAL_STORAGE_AGENTS_KEY, JSON.stringify([agentDocData, ...existingAgents.filter((a) => a.id !== agentId)])); } catch { /* quota: Firestore is source of truth */ }
  } catch { /* ignore */ }

  await logAuditEvent({
    action: 'CREATE_AGENT',
    userId: actor.uid,
    userName: actor.name || 'Owner',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: agentId,
    targetUserName: data.companyName.trim(),
    details: { agentCode, alsoVendor: !!data.alsoVendor },
  });

  return { agent: agentDocData };
}

/**
 * Set up login credentials for an existing agent (done later, not during account creation).
 * Creates the Firebase Auth user + users doc and links it to the agent.
 */
export async function setupAgentLogin(
  actor: UserProfile,
  agentId: string,
  email: string,
  password: string
): Promise<{ userUid: string }> {
  if (actor.role !== 'owner') {
    throw new Error('Unauthorized: Only the agency Owner can set up agent logins.');
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password || password.length < 6) {
    throw new Error('Valid email and a password of at least 6 characters are required.');
  }
  const agents = await fetchAgents();
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) throw new Error('Agent not found.');
  if (agent.userId) throw new Error('This agent already has login credentials. Use Reset Password instead.');

  let userUid = `user-${agentId}`;
  if (!isConfigPlaceholder) {
    let secondaryApp;
    try {
      const appName = `secondary-auth-agent-${Date.now()}`;
      secondaryApp = initializeApp(firebaseConfig, appName);
      const secondaryAuth = getAuth(secondaryApp);
      const cred = await createUserWithEmailAndPassword(secondaryAuth, normalizedEmail, password);
      userUid = cred.user.uid;
      await secondarySignOut(secondaryAuth);
    } catch (authErr: any) {
      if (authErr?.code === 'auth/email-already-in-use') {
        throw new Error('This email address is already in use by another user account.');
      }
      throw new Error(`Login setup failed: ${authErr?.message || authErr}`);
    } finally {
      if (secondaryApp) { try { await deleteApp(secondaryApp); } catch { /* ignore */ } }
    }
  }

  const userDocData: UserDoc = {
    uid: userUid,
    name: agent.contactPerson,
    email: normalizedEmail,
    role: 'agent',
    agentId: agentId,
    agencyName: agent.companyName,
    isActive: true,
    phone: agent.mobile || '',
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
    lastLoginAt: '',
  };
  const updatedAgent: AgentDoc = { ...agent, userId: userUid, email: normalizedEmail };
  try {
    if (!isConfigPlaceholder) {
      await Promise.all([
        setDoc(doc(db, USERS_COLLECTION, userUid), stripUndefinedDeep(userDocData)),
        updateDoc(doc(db, AGENTS_COLLECTION, agentId), stripUndefinedDeep({ userId: userUid, email: normalizedEmail })),
      ]);
    }
  } catch (err) {
    throw new Error(`Login user created but linking failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    const existingUsers = await fetchAllUsers().catch(() => []);
    try { localStorage.setItem('safardesk_users_directory', JSON.stringify([userDocData, ...existingUsers])); } catch { /* quota: Firestore is source of truth */ }
  } catch { /* ignore */ }

  await logAuditEvent({
    action: 'AGENT_LOGIN_SETUP',
    userId: actor.uid,
    userName: actor.name || 'Owner',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: userUid,
    targetUserName: agent.companyName,
    details: { agentCode: agent.agentCode },
  });

  return { userUid };
}

export async function createAgentWithCredentials(
  actor: UserProfile,
  data: {
    companyName: string;
    contactPerson: string;
    mobile: string;
    city: string;
    email: string;
    dueLimitSAR: number;
    exchangeRatePKRRate: number;
    loginPassword: string;
    notes?: string;
    defaultSellingPricePerVisa?: number;
  }
): Promise<{ agent: AgentDoc; userUid: string }> {
  if (actor.role !== 'owner') {
    throw new Error('Unauthorized: Only the agency Owner can register new B2B agents.');
  }

  const normalizedEmail = data.email.trim().toLowerCase();
  const existingAgents = await fetchAgents();

  if (existingAgents.some((a) => a.email.toLowerCase() === normalizedEmail)) {
    throw new Error(`An agent account with email "${data.email}" is already registered.`);
  }

  const agentCode = await generateNextAgentCode();
  const agentId = `agent-${Date.now()}`;
  let userUid = `user-${agentId}`;

  // 1. Create Firebase Auth user using secondary app instance so Owner remains signed in
  if (!isConfigPlaceholder) {
    let secondaryApp;
    try {
      const appName = `secondary-auth-agent-${Date.now()}`;
      secondaryApp = initializeApp(firebaseConfig, appName);
      const secondaryAuth = getAuth(secondaryApp);
      const cred = await createUserWithEmailAndPassword(
        secondaryAuth,
        normalizedEmail,
        data.loginPassword
      );
      userUid = cred.user.uid;
      await secondarySignOut(secondaryAuth);
    } catch (authErr: any) {
      console.warn('Firebase Auth user creation warning:', authErr);
      if (authErr?.code === 'auth/email-already-in-use') {
        throw new Error('This email address is already in use by another user account.');
      }
    } finally {
      if (secondaryApp) {
        try {
          await deleteApp(secondaryApp);
        } catch {
          // ignore
        }
      }
    }
  }

  // 2. Create users doc (role: 'agent')
  const userDocData: UserDoc = {
    uid: userUid,
    name: data.contactPerson.trim(),
    email: normalizedEmail,
    role: 'agent',
    agentId: agentId,
    agencyName: data.companyName.trim(),
    isActive: true,
    phone: data.mobile,
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
    lastLoginAt: '',
  };

  // 3. Create agents doc
  const agentDocData: AgentDoc = {
    id: agentId,
    agentCode,
    companyName: data.companyName.trim(),
    contactPerson: data.contactPerson.trim(),
    mobile: data.mobile.trim(),
    city: data.city.trim(),
    email: normalizedEmail,
    dueLimitSAR: Number(data.dueLimitSAR) || 0,
    exchangeRatePKRRate: Number(data.exchangeRatePKRRate) || getCurrentRate('SAR-PKR'),
    defaultSellingPricePerVisa: data.defaultSellingPricePerVisa && data.defaultSellingPricePerVisa > 0 ? data.defaultSellingPricePerVisa : undefined,
    notes: data.notes?.trim() || '',
    isActive: true,
    userId: userUid,
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
  };

  // 4. Auto-create agent's ledger account doc in ledgerAccounts
  // MUST include accountCode (e.g. AGT-001) — required by Visa Distribution dropdown filter
  // and all fields from the full LedgerAccountDoc type in types/accounting.ts
  const ledgerDocData = {
    id: `ledger-${agentId}`,
    accountCode: agentCode,
    accountType: 'agent' as const,
    title: data.companyName.trim(),
    accountName: data.companyName.trim(), // legacy field, kept for compatibility
    linkedId: agentId,
    linkedAgentId: agentId, // legacy field, kept for compatibility
    agentCode,
    isSystem: false,
    isActive: true,
    openingBalance: 0, // legacy field
    openingBalanceSAR: 0,
    openingBalancePKR: 0,
    currentBalanceSAR: 0,
    currency: 'SAR',
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
  };

  // Write to Firestore — ledger creation is MANDATORY, fail loudly if it fails
  // (previously silently swallowed errors, leaving agents without ledgers)
  try {
    if (!isConfigPlaceholder) {
      await Promise.all([
        setDoc(doc(db, USERS_COLLECTION, userUid), stripUndefinedDeep(userDocData)),
        setDoc(doc(db, AGENTS_COLLECTION, agentId), stripUndefinedDeep(agentDocData)),
        setDoc(doc(db, LEDGER_ACCOUNTS_COLLECTION, ledgerDocData.id), stripUndefinedDeep(ledgerDocData)),
      ]);
    }
  } catch (err) {
    // DO NOT silently continue — agent without ledger breaks Visa Distribution, reports, etc.
    throw new Error(`Agent created but ledger account failed: ${err instanceof Error ? err.message : String(err)}. Please retry or contact support.`);
  }

  // Update local storage caches
  const updatedAgents = [agentDocData, ...existingAgents];
  try { localStorage.setItem(LOCAL_STORAGE_AGENTS_KEY, JSON.stringify(updatedAgents)); } catch { /* quota: Firestore is source of truth */ }

  const existingLedgers = await fetchLedgerAccounts();
  const updatedLedgers = [ledgerDocData, ...existingLedgers];
  try { localStorage.setItem(LOCAL_STORAGE_LEDGERS_KEY, JSON.stringify(updatedLedgers)); } catch { /* quota: Firestore is source of truth */ }

  const existingUsers = await fetchAllUsers();
  const updatedUsers = [userDocData, ...existingUsers];
  try { localStorage.setItem('safardesk_users_directory', JSON.stringify(updatedUsers)); } catch { /* quota: Firestore is source of truth */ }

  // 5. Write to auditLog
  await logAuditEvent({
    action: 'CREATE_AGENT',
    userId: actor.uid,
    userName: actor.name || 'Owner',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: userUid,
    targetUserName: data.companyName,
    details: {
      agentCode,
      dueLimitSAR: data.dueLimitSAR,
      exchangeRatePKRRate: data.exchangeRatePKRRate,
      city: data.city,
    },
  });

  return { agent: agentDocData, userUid };
}

/**
 * Edit Agent (Owner only)
 */
export async function updateAgent(
  actor: UserProfile,
  agentId: string,
  updateData: Partial<AgentDoc>
): Promise<AgentDoc> {
  if (actor.role !== 'owner') {
    throw new Error('Unauthorized: Only the agency Owner can modify agent settings.');
  }

  const agents = await fetchAgents();
  const index = agents.findIndex((a) => a.id === agentId);
  if (index === -1) {
    throw new Error('Agent record not found.');
  }

  const current = agents[index];
  const updated: AgentDoc = {
    ...current,
    ...updateData,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.uid,
  };

  try {
    if (!isConfigPlaceholder) {
      await updateDoc(doc(db, AGENTS_COLLECTION, agentId), stripUndefinedDeep({ ...updated }) as any);

      // If companyName or contact changed, sync linked ledger and users
      if (updateData.companyName && current.userId) {
        await updateDoc(doc(db, USERS_COLLECTION, current.userId), stripUndefinedDeep({
          agencyName: updateData.companyName,
          name: updateData.contactPerson || current.contactPerson,
        }));
      }
    }
  } catch (err) {
    console.warn('Firestore update failed for agent:', err);
  }

  agents[index] = updated;
  try { localStorage.setItem(LOCAL_STORAGE_AGENTS_KEY, JSON.stringify(agents)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: 'UPDATE_AGENT',
    userId: actor.uid,
    userName: actor.name || 'Owner',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: current.userId,
    targetUserName: current.companyName,
    details: {
      before: current,
      after: updated,
    },
  });

  return updated;
}

/**
 * Activate / Deactivate Agent (Owner only)
 */
export async function toggleAgentStatus(
  actor: UserProfile,
  agentId: string,
  newActiveState: boolean
): Promise<void> {
  if (actor.role !== 'owner') {
    throw new Error('Unauthorized: Only the Owner can alter agent status.');
  }

  const agents = await fetchAgents();
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) {
    throw new Error('Agent not found.');
  }

  try {
    if (!isConfigPlaceholder) {
      await updateDoc(doc(db, AGENTS_COLLECTION, agentId), stripUndefinedDeep({
        isActive: newActiveState,
        updatedAt: new Date().toISOString(),
      }));

      if (agent.userId) {
        await updateDoc(doc(db, USERS_COLLECTION, agent.userId), stripUndefinedDeep({
          isActive: newActiveState,
          updatedAt: new Date().toISOString(),
        }));
      }
    }
  } catch (err) {
    console.warn('Firestore toggle agent status failed:', err);
  }

  const updatedAgents = agents.map((a) =>
    a.id === agentId ? { ...a, isActive: newActiveState } : a
  );
  try { localStorage.setItem(LOCAL_STORAGE_AGENTS_KEY, JSON.stringify(updatedAgents)); } catch { /* quota: Firestore is source of truth */ }

  await logAuditEvent({
    action: newActiveState ? 'AGENT_ACTIVATED' : 'AGENT_DEACTIVATED',
    userId: actor.uid,
    userName: actor.name || 'Owner',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: agent.userId,
    targetUserName: agent.companyName,
    details: {
      agentCode: agent.agentCode,
      newState: newActiveState,
    },
  });
}

/**
 * Reset Agent login password (Owner only)
 */
export async function resetAgentPasswordByOwner(
  actor: UserProfile,
  agentId: string
): Promise<string> {
  if (actor.role !== 'owner') {
    throw new Error('Unauthorized: Only the Owner can reset agent credentials.');
  }

  const agents = await fetchAgents();
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) {
    throw new Error('Agent not found.');
  }

  // Generate clean temporary password
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let tempPass = 'Safar@Agent-';
  for (let i = 0; i < 4; i++) {
    tempPass += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  tempPass += Math.floor(Math.random() * 90 + 10);

  try {
    if (!isConfigPlaceholder && agent.userId) {
      await updateDoc(doc(db, USERS_COLLECTION, agent.userId), stripUndefinedDeep({
        temporaryPasswordIssuedAt: new Date().toISOString(),
        mustChangePasswordOnLogin: true,
      }));
    }
  } catch (err) {
    console.warn('Firestore password reset note failed:', err);
  }

  await logAuditEvent({
    action: 'AGENT_PASSWORD_RESET_BY_OWNER',
    userId: actor.uid,
    userName: actor.name || 'Owner',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: agent.userId,
    targetUserName: agent.companyName,
    details: {
      agentCode: agent.agentCode,
      email: agent.email,
    },
  });

  return tempPass;
}

/**
 * One-time repair: create missing ledger accounts for agents that don't have one.
 * Called manually via "Repair Ledgers" button — NOT automatic.
 * Fixes agents created before the ledger auto-provisioning fix (e.g. 6 Brothers AGT-001/002/003).
 */
export async function repairMissingAgentLedgers(actor: UserProfile): Promise<string[]> {
  if (actor.role !== 'owner') {
    throw new Error('Only the Owner can repair agent ledgers.');
  }
  const agents = await fetchAgents();
  const ledgers = await fetchLedgerAccounts();
  const existingLinkedIds = new Set(ledgers.map(l => (l as any).linkedAgentId || (l as any).linkedId));
  const existingCodes = new Set(ledgers.map(l => (l as any).accountCode || (l as any).agentCode));
  const missing = agents.filter(a => !existingLinkedIds.has(a.id) && !existingCodes.has(a.agentCode));
  
  const created: string[] = [];
  for (const a of missing) {
    const ledgerId = `ledger-${a.id}`;
    const ledgerDoc = {
      id: ledgerId,
      accountCode: a.agentCode,
      accountType: 'agent' as const,
      title: a.companyName,
      accountName: a.companyName,
      linkedId: a.id,
      linkedAgentId: a.id,
      agentCode: a.agentCode,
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
    if (!isConfigPlaceholder) {
      await setDoc(doc(db, LEDGER_ACCOUNTS_COLLECTION, ledgerId), stripUndefinedDeep(ledgerDoc));
    }
    // Update local cache
    const cached = await fetchLedgerAccounts();
    try { localStorage.setItem(LOCAL_STORAGE_LEDGERS_KEY, JSON.stringify([ledgerDoc, ...cached])); } catch { /* quota: Firestore is source of truth */ }
    created.push(a.agentCode);
  }

  await logAuditEvent({
    action: 'REPAIR_AGENT_LEDGERS',
    userId: actor.uid,
    userName: actor.name || 'Owner',
    userEmail: actor.email,
    userRole: actor.role,
    details: { created },
  });

  return created;
}

/**
 * Permanently delete an agent (Owner only).
 * SAFETY — never orphans a money trail: if the agent's ledger account carries a
 * non-zero balance OR has any posted ledger entries, deletion is BLOCKED and the
 * Owner is told to Deactivate instead (the existing deactivate pattern).
 * On success removes: the agent doc, its linked ledger account doc(s), and the
 * agent's login user doc (Firestore + localStorage caches). The Firebase Auth
 * account itself cannot be removed client-side; removing the users doc blocks
 * all access because AuthContext resolves roles from it.
 */
export async function deleteAgent(actor: UserProfile, agentId: string): Promise<void> {
  if (actor.role !== 'owner') {
    throw new Error('Unauthorized: Only the agency Owner can delete agent records.');
  }

  const agents = await fetchAgents();
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) {
    throw new Error('Agent record not found.');
  }

  const ledgers = await fetchLedgerAccounts();
  const linkedLedgers = ledgers.filter(
    (l: any) => l.linkedAgentId === agentId || l.linkedId === agentId || l.id === `ledger-${agentId}`
  );

  // Block deletion when the ledger carries money history — deactivate instead.
  if (!isConfigPlaceholder) {
    for (const ledger of linkedLedgers) {
      if (Number((ledger as any).currentBalanceSAR) !== 0) {
        throw new Error(
          `Cannot delete ${agent.agentCode}: its ledger carries a non-zero balance. Deactivate the agent instead.`
        );
      }
      const entriesSnap = await getDocs(
        query(collection(db, 'ledger_entries'), where('accountId', '==', ledger.id), limit(1))
      );
      if (!entriesSnap.empty) {
        throw new Error(
          `Cannot delete ${agent.agentCode}: its ledger has posted entries. Deactivate the agent instead.`
        );
      }
    }
  }

  try {
    if (!isConfigPlaceholder) {
      const ops: Promise<void>[] = [deleteDoc(doc(db, AGENTS_COLLECTION, agentId))];
      for (const ledger of linkedLedgers) {
        ops.push(deleteDoc(doc(db, LEDGER_ACCOUNTS_COLLECTION, ledger.id)));
      }
      if (agent.userId) {
        ops.push(deleteDoc(doc(db, USERS_COLLECTION, agent.userId)));
      }
      await Promise.all(ops);
    }
  } catch (err) {
    throw new Error(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Update local caches so the list refreshes even offline
  try {
    localStorage.setItem(
      LOCAL_STORAGE_AGENTS_KEY,
      JSON.stringify(agents.filter((a) => a.id !== agentId))
    );
    const linkedIds = new Set(linkedLedgers.map((l) => l.id));
    localStorage.setItem(
      LOCAL_STORAGE_LEDGERS_KEY,
      JSON.stringify(ledgers.filter((l) => !linkedIds.has(l.id)))
    );
    if (agent.userId) {
      const storedUsers = localStorage.getItem('safardesk_users_directory');
      if (storedUsers) {
        const users = JSON.parse(storedUsers).filter((u: any) => u.uid !== agent.userId);
        try { localStorage.setItem('safardesk_users_directory', JSON.stringify(users)); } catch { /* quota: Firestore is source of truth */ }
      }
    }
  } catch {
    // ignore cache errors
  }

  await logAuditEvent({
    action: 'DELETE_AGENT',
    userId: actor.uid,
    userName: actor.name || 'Owner',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: agent.userId,
    targetUserName: agent.companyName,
    details: {
      agentCode: agent.agentCode,
      deletedLedgerIds: linkedLedgers.map((l) => l.id),
    },
  });
}
