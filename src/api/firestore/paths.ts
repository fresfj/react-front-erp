import type { DocumentReference, CollectionReference } from 'firebase/firestore';

import { doc, collection } from 'firebase/firestore';

import { FIRESTORE } from 'src/lib/firebase';

// ----------------------------------------------------------------------

const ENTERPRISES = 'enterprises';

export type EnterpriseCollectionName =
  | 'suppliers'
  | 'customers'
  | 'products'
  | 'productCategories'
  | 'complementGroups'
  | 'members'
  | 'batches'
  | 'processingOrders'
  | 'stockMovements'
  | 'sales'
  | 'cashSessions'
  | 'payables'
  | 'receivables'
  | 'subscriptionInvoices'
  | 'onlineOrders'
  | 'tables'
  | 'tableSessions'
  | 'bankReconciliations'
  | 'storefrontAnalyticsDaily'
  | 'loyaltyCards'
  | 'loyaltyLedger'
  | 'walletCampaigns';

export function enterpriseDoc(enterpriseId: string): DocumentReference {
  return doc(FIRESTORE, ENTERPRISES, enterpriseId);
}

export function enterpriseCollection(
  enterpriseId: string,
  name: EnterpriseCollectionName
): CollectionReference {
  return collection(FIRESTORE, ENTERPRISES, enterpriseId, name);
}