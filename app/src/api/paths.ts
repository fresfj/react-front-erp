import type { CollectionReference, DocumentReference } from 'firebase/firestore';

import { doc, collection } from 'firebase/firestore';

import { db } from '@/lib/firebase';

// ----------------------------------------------------------------------

const ENTERPRISES = 'enterprises';

export type EnterpriseCollectionName =
  | 'tables'
  | 'tableSessions'
  | 'products'
  | 'complementGroups'
  | 'cashSessions'
  | 'onlineOrders'
  | 'members'
  | 'sales'
  | 'batches'
  | 'stockMovements';

export function enterpriseDoc(enterpriseId: string): DocumentReference {
  return doc(db, ENTERPRISES, enterpriseId);
}

export function enterpriseCollection(
  enterpriseId: string,
  name: EnterpriseCollectionName
): CollectionReference {
  return collection(db, ENTERPRISES, enterpriseId, name);
}
