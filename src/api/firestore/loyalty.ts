import { httpsCallable } from 'firebase/functions';
import { doc, query, where, getDoc, getDocs, orderBy } from 'firebase/firestore';

import { FUNCTIONS } from 'src/lib/firebase';

import {
  getPublicCustomerAuth,
  getPublicCustomerFunctions,
} from 'src/sections/public-store/public-customer-phone-auth';

import { enterpriseCollection } from './paths';
import { normalizeCustomerPhone } from './customers';

import type { OnlineStoreLoyaltyConfig } from './platform';

// ----------------------------------------------------------------------

export type LoyaltyCard = {
  phoneDigits: string;
  customerName?: string;
  cardCode: string;
  qrPayload?: string;
  stampsCount: number;
  pointsBalance: number;
  completedCycles: number;
  rewardsAvailable: number;
  rewardsRedeemed: number;
  totalOrdersCount: number;
  totalEligibleSpent: number;
  lastMessage?: string;
  lastUpdatedAt?: string;
  appleSerialNumber?: string;
  appleWalletIssuedAt?: string | null;
  googleObjectId?: string;
  googleWalletIssuedAt?: string | null;
  stampsExpiresAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type LoyaltyLedgerEntry = {
  id: string;
  phoneDigits: string;
  type: string;
  sourceType?: string;
  sourceId?: string;
  stampsDelta: number;
  pointsDelta: number;
  rewardsDelta: number;
  orderTotal?: number;
  actorUid?: string;
  createdAt: string;
};

export type WalletCampaignAudience = 'all_active' | 'near_reward' | 'has_reward';

export type WalletCampaignRecord = {
  id: string;
  title: string;
  message: string;
  targetAudience: WalletCampaignAudience;
  recipientsCount: number;
  appleSentCount: number;
  googleSentCount: number;
  createdBy: string;
  sentAt: string;
  sentAtMs: number;
};

export type WalletSecretsStatus = {
  apple: {
    enabled: boolean;
    passTypeIdentifier: string;
    teamIdentifier: string;
    organizationName: string;
    hasP12: boolean;
    hasWwdr: boolean;
    certValidToIso: string | null;
    certSubjectCn: string | null;
    updatedAt: string | null;
  };
  google: {
    enabled: boolean;
    issuerId: string;
    serviceAccountEmail: string;
    hasPrivateKey: boolean;
    updatedAt: string | null;
  };
  updatedAt: string | null;
};

export type SavePlatformWalletSecretsInput = {
  apple?: {
    enabled?: boolean;
    passTypeIdentifier?: string;
    teamIdentifier?: string;
    organizationName?: string;
    p12Base64?: string;
    p12Password?: string;
    wwdrCertPem?: string;
  };
  google?: {
    enabled?: boolean;
    issuerId?: string;
    serviceAccountEmail?: string;
    serviceAccountPrivateKeyPem?: string;
    serviceAccountJson?: string | Record<string, unknown>;
  };
};

export type TestPlatformWalletSecretsResult = {
  apple?: {
    ok: boolean;
    detail: string;
    validToIso: string | null;
  };
  google?: {
    ok: boolean;
    detail: string;
  };
};

export type CustomerLoyaltyCardResponse = {
  card: LoyaltyCard | null;
  loyaltyConfig: OnlineStoreLoyaltyConfig;
  walletStatus: {
    appleEnabled: boolean;
    googleEnabled: boolean;
  };
};

export type IssueWalletPassResponse =
  | {
      platform: 'apple';
      downloadUrl: string;
      expiresInSeconds: number;
    }
  | {
      platform: 'google';
      saveUrl: string;
    };

export type LookupLoyaltyCardResponse = {
  found: boolean;
  card: LoyaltyCard | null;
  loyaltyConfig: OnlineStoreLoyaltyConfig;
  reason?: string;
};

export type RecordPosLoyaltyResponse = {
  ok: boolean;
  redeemed: Record<string, unknown> | null;
  earned: Record<string, unknown> | null;
  card: LoyaltyCard | null;
};

export type SendWalletCampaignResponse = {
  ok: boolean;
  campaignId: string;
  recipientsCount: number;
  appleSentCount: number;
  googleSentCount: number;
};

// ----------------------------------------------------------------------

async function callErpAction<TReq extends object, TRes>(
  action: string,
  data: TReq = {} as TReq
): Promise<TRes> {
  const fn = httpsCallable<TReq & { action: string }, TRes>(FUNCTIONS, 'erpActions');
  const result = await fn({ action, ...data });
  return result.data;
}

async function callPublicErpAction<TReq extends object, TRes>(
  action: string,
  data: TReq = {} as TReq
): Promise<TRes> {
  const publicAuth = getPublicCustomerAuth();
  if (publicAuth) {
    await publicAuth.authStateReady();
  }
  const publicFunctions = getPublicCustomerFunctions() || FUNCTIONS;
  const fn = httpsCallable<TReq & { action: string }, TRes>(publicFunctions, 'erpActions');
  const result = await fn({ action, ...data });
  return result.data;
}

// ----------------------------------------------------------------------
// Public Storefront Callables (Public Customer Phone Auth)
// ----------------------------------------------------------------------

export function getCustomerLoyaltyCardCf(slug: string): Promise<CustomerLoyaltyCardResponse> {
  return callPublicErpAction<{ slug: string }, CustomerLoyaltyCardResponse>(
    'getCustomerLoyaltyCard',
    { slug }
  );
}

export function issueCustomerWalletPassCf(input: {
  slug: string;
  platform: 'apple' | 'google';
}): Promise<IssueWalletPassResponse> {
  return callPublicErpAction<typeof input, IssueWalletPassResponse>(
    'issueCustomerWalletPass',
    input
  );
}

// ----------------------------------------------------------------------
// ERP / POS / Platform Admin Callables
// ----------------------------------------------------------------------

export function lookupLoyaltyCardCf(input: {
  enterpriseId: string;
  query: string;
}): Promise<LookupLoyaltyCardResponse> {
  return callErpAction<typeof input, LookupLoyaltyCardResponse>('lookupLoyaltyCard', input);
}

export function recordPosLoyaltyTransactionCf(input: {
  enterpriseId: string;
  phoneDigits: string;
  customerName?: string;
  saleId: string;
  saleTotal: number;
  redeemReward?: boolean;
}): Promise<RecordPosLoyaltyResponse> {
  return callErpAction<typeof input, RecordPosLoyaltyResponse>(
    'recordPosLoyaltyTransaction',
    input
  );
}

export function sendWalletCampaignCf(input: {
  enterpriseId: string;
  title: string;
  message: string;
  targetAudience: WalletCampaignAudience;
}): Promise<SendWalletCampaignResponse> {
  return callErpAction<typeof input, SendWalletCampaignResponse>('sendWalletCampaign', input);
}

export function getPlatformWalletSecretsStatusCf(): Promise<WalletSecretsStatus> {
  return callErpAction<Record<string, never>, WalletSecretsStatus>(
    'getPlatformWalletSecretsStatus',
    {}
  );
}

export function savePlatformWalletSecretsCf(
  input: SavePlatformWalletSecretsInput
): Promise<{ ok: boolean; status: WalletSecretsStatus }> {
  return callErpAction<
    SavePlatformWalletSecretsInput,
    { ok: boolean; status: WalletSecretsStatus }
  >('savePlatformWalletSecrets', input);
}

export function testPlatformWalletSecretsCf(input?: {
  provider?: 'apple' | 'google' | 'all';
}): Promise<TestPlatformWalletSecretsResult> {
  const provider =
    input?.provider && input.provider !== 'all' ? input.provider : undefined;
  return callErpAction<{ provider?: 'apple' | 'google' }, TestPlatformWalletSecretsResult>(
    'testPlatformWalletSecrets',
    provider ? { provider } : {}
  );
}

// ----------------------------------------------------------------------
// Firestore Read Helpers (/dashboard/loyalty)
// ----------------------------------------------------------------------

function optStr(val: unknown): string | undefined {
  if (val == null || val === '') return undefined;
  return String(val);
}

function mapLoyaltyCard(id: string, data: Record<string, unknown>): LoyaltyCard {
  return {
    phoneDigits: String(data.phoneDigits ?? id),
    customerName: optStr(data.customerName),
    cardCode: String(data.cardCode ?? ''),
    qrPayload: optStr(data.qrPayload),
    stampsCount: Math.max(0, Number(data.stampsCount) || 0),
    pointsBalance: Math.max(0, Number(data.pointsBalance) || 0),
    completedCycles: Math.max(0, Number(data.completedCycles) || 0),
    rewardsAvailable: Math.max(0, Number(data.rewardsAvailable) || 0),
    rewardsRedeemed: Math.max(0, Number(data.rewardsRedeemed) || 0),
    totalOrdersCount: Math.max(0, Number(data.totalOrdersCount) || 0),
    totalEligibleSpent: Math.max(0, Number(data.totalEligibleSpent) || 0),
    lastMessage: optStr(data.lastMessage),
    lastUpdatedAt: optStr(data.lastUpdatedAt),
    appleSerialNumber: optStr(data.appleSerialNumber),
    appleWalletIssuedAt: optStr(data.appleWalletIssuedAt),
    googleObjectId: optStr(data.googleObjectId),
    googleWalletIssuedAt: optStr(data.googleWalletIssuedAt),
    stampsExpiresAt: optStr(data.stampsExpiresAt),
    createdAt: optStr(data.createdAt),
    updatedAt: optStr(data.updatedAt),
  };
}

function mapWalletCampaign(id: string, data: Record<string, unknown>): WalletCampaignRecord {
  const rawAudience = String(data.targetAudience ?? 'all_active');
  const targetAudience: WalletCampaignAudience =
    rawAudience === 'near_reward' || rawAudience === 'has_reward'
      ? rawAudience
      : 'all_active';

  return {
    id,
    title: String(data.title ?? ''),
    message: String(data.message ?? ''),
    targetAudience,
    recipientsCount: Math.max(0, Number(data.recipientsCount) || 0),
    appleSentCount: Math.max(0, Number(data.appleSentCount) || 0),
    googleSentCount: Math.max(0, Number(data.googleSentCount) || 0),
    createdBy: String(data.createdBy ?? ''),
    sentAt: String(data.sentAt ?? ''),
    sentAtMs: Math.max(0, Number(data.sentAtMs) || 0),
  };
}

export async function listLoyaltyCards(enterpriseId: string): Promise<LoyaltyCard[]> {
  const col = enterpriseCollection(enterpriseId, 'loyaltyCards');
  const snap = await getDocs(query(col, orderBy('updatedAt', 'desc')));
  return snap.docs.map((d) => mapLoyaltyCard(d.id, d.data() as Record<string, unknown>));
}

export async function listWalletCampaigns(
  enterpriseId: string
): Promise<WalletCampaignRecord[]> {
  const col = enterpriseCollection(enterpriseId, 'walletCampaigns');
  const snap = await getDocs(query(col, orderBy('sentAtMs', 'desc')));
  return snap.docs
    .filter((d) => d.id !== '_cooldown')
    .map((d) => mapWalletCampaign(d.id, d.data() as Record<string, unknown>));
}

// ----------------------------------------------------------------------
// ERP dashboard helpers (read a single customer's loyalty card)
// ----------------------------------------------------------------------

export async function getLoyaltyCard(
  enterpriseId: string,
  phoneDigits: string
): Promise<LoyaltyCard | null> {
  const clean = normalizeCustomerPhone(phoneDigits);
  if (!clean) return null;
  const snap = await getDoc(doc(enterpriseCollection(enterpriseId, 'loyaltyCards'), clean));
  if (!snap.exists()) return null;
  return mapLoyaltyCard(snap.id, snap.data() as Record<string, unknown>);
}

function mapLoyaltyLedger(id: string, data: Record<string, unknown>): LoyaltyLedgerEntry {
  return {
    id,
    phoneDigits: String(data.phoneDigits ?? ''),
    type: String(data.type ?? ''),
    sourceType: optStr(data.sourceType),
    sourceId: optStr(data.sourceId),
    stampsDelta: Number(data.stampsDelta) || 0,
    pointsDelta: Number(data.pointsDelta) || 0,
    rewardsDelta: Number(data.rewardsDelta) || 0,
    orderTotal: data.orderTotal == null ? undefined : Number(data.orderTotal) || 0,
    actorUid: optStr(data.actorUid),
    createdAt: String(data.createdAt ?? ''),
  };
}

export async function listLoyaltyLedgerForPhone(
  enterpriseId: string,
  phoneDigits: string
): Promise<LoyaltyLedgerEntry[]> {
  const clean = normalizeCustomerPhone(phoneDigits);
  if (!clean) return [];
  const snap = await getDocs(
    query(enterpriseCollection(enterpriseId, 'loyaltyLedger'), where('phoneDigits', '==', clean))
  );
  return snap.docs
    .map((d) => mapLoyaltyLedger(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// ----------------------------------------------------------------------
// ERP / POS Callables (manual stamp add)
// ----------------------------------------------------------------------

export type AddLoyaltyStampInput = {
  enterpriseId: string;
  phoneDigits: string;
  customerName?: string;
};

export type AddLoyaltyStampResponse = {
  ok: boolean;
  card: LoyaltyCard | null;
  alertMessage: string;
  alreadyProcessed?: boolean;
};

export function addLoyaltyStampCf(input: AddLoyaltyStampInput): Promise<AddLoyaltyStampResponse> {
  return callErpAction<typeof input, AddLoyaltyStampResponse>('addLoyaltyStamp', input);
}

// ----------------------------------------------------------------------
// ERP dashboard: issue a Wallet pass for a customer of this enterprise
// ----------------------------------------------------------------------

export type IssueWalletPassForEnterpriseInput = {
  enterpriseId: string;
  phoneDigits: string;
  customerName?: string;
  platform: 'apple' | 'google';
};

export type IssueWalletPassForEnterpriseResponse = {
  ok: boolean;
  platform: 'apple' | 'google';
  downloadUrl?: string;
  saveUrl?: string;
  expiresInSeconds?: number;
  card: LoyaltyCard | null;
};

export function issueCustomerWalletPassForEnterpriseCf(
  input: IssueWalletPassForEnterpriseInput
): Promise<IssueWalletPassForEnterpriseResponse> {
  return callErpAction<
    typeof input,
    IssueWalletPassForEnterpriseResponse
  >('issueCustomerWalletPassForEnterprise', input);
}
