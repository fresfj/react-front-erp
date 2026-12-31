/**
 * Multi-store access via erpActions. Tenant claims stay on the ID token.
 */

import { httpsCallable } from 'firebase/functions';

import { functions } from '@/lib/firebase';

// ----------------------------------------------------------------------

export type AccessibleWorkspace = {
  id: string;
  name: string;
  logo: string;
  plan: string;
  planCode: string;
  role: string;
};

async function callErpAction<TReq extends object, TRes>(data: TReq): Promise<TRes> {
  const fn = httpsCallable<TReq, TRes>(functions, 'erpActions');
  const result = await fn(data);
  return result.data;
}

export function listAccessibleWorkspaces(): Promise<{ workspaces: AccessibleWorkspace[] }> {
  return callErpAction<{ action: string }, { workspaces: AccessibleWorkspace[] }>({
    action: 'listAccessibleWorkspaces',
  });
}

export function switchActiveEnterprise(
  enterpriseId: string
): Promise<{ switched: boolean; enterpriseId: string; role: string }> {
  return callErpAction<
    { action: string; enterpriseId: string },
    { switched: boolean; enterpriseId: string; role: string }
  >({ action: 'switchActiveEnterprise', enterpriseId });
}
