import { doc, getDoc, runTransaction } from 'firebase/firestore';
import { db, isConfigPlaceholder } from './firebase';

/**
 * Allocate a sequential number inside a Firestore transaction, so two users
 * creating at the same time can never receive the same number.
 *
 * First use seeds the counter from the existing max (legacy max+1 behaviour).
 * Any failure falls back to the legacy max+1 computation, so numbering never
 * blocks a save — it just loses the race protection for that one call.
 *
 * NOTE: call this only at save time, never for a preview — every call burns
 * a number. Previews must use the legacy peek computation instead.
 */
export async function allocateSequentialNumber(
  counterId: string,
  prefix: string,
  padTo: number,
  legacyMax: () => Promise<number>,
): Promise<string> {
  const format = (n: number): string =>
    padTo > 0 ? `${prefix}-${String(n).padStart(padTo, '0')}` : `${prefix}-${n}`;
  if (isConfigPlaceholder) return format((await legacyMax()) + 1);
  try {
    const ref = doc(db, 'counters', counterId);
    // Seed OUTSIDE the transaction: legacyMax() reads whole collections, and
    // doing that inside runTransaction kept the transaction open so long that
    // Firestore retried it repeatedly — the save appeared stuck (F&S coded
    // import, 30/12/2026).
    const existing = await getDoc(ref);
    const seed = existing.exists() ? 0 : await legacyMax();
    const num = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const next = (snap.data().seq || 0) + 1;
        tx.update(ref, { seq: next });
        return next;
      }
      tx.set(ref, { seq: seed + 1 });
      return seed + 1;
    });
    return format(num);
  } catch (err) {
    console.warn('Counter transaction failed, falling back to legacy numbering:', err);
    return format((await legacyMax()) + 1);
  }
}
