import { doc, runTransaction } from 'firebase/firestore';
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
    const num = await runTransaction(db, async (tx) => {
      const ref = doc(db, 'counters', counterId);
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const next = (snap.data().seq || 0) + 1;
        tx.update(ref, { seq: next });
        return next;
      }
      const seed = await legacyMax();
      tx.set(ref, { seq: seed + 1 });
      return seed + 1;
    });
    return format(num);
  } catch (err) {
    console.warn('Counter transaction failed, falling back to legacy numbering:', err);
    return format((await legacyMax()) + 1);
  }
}
