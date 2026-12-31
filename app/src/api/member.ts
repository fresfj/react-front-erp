import { doc, getDoc } from 'firebase/firestore';

import { db } from '@/lib/firebase';

export type MemberDoc = {
  displayName?: string;
  photoURL?: string;
  active?: boolean;
  permissions?: string[] | null;
};

/**
 * Read the member document for the given uid inside an enterprise.
 * Returns null if the document does not exist.
 */
export async function fetchMemberDoc(
  enterpriseId: string,
  uid: string
): Promise<MemberDoc | null> {
  const ref = doc(db, 'enterprises', enterpriseId, 'members', uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return snap.data() as MemberDoc;
}
