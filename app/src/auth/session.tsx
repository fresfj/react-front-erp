import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';

import { auth } from '@/lib/firebase';
import { clearTenantReadCache } from '@/lib/read-cache';
import { clearAllTableDrafts, shouldClearDraftsOnEnterpriseChange } from '@/state/table-draft';
import { fetchMemberDoc } from '@/api/member';
import { canAccessWaiterApp, canAccessWaiterPos } from '@/auth/access';
import { parseFirebaseSessionClaims } from '@/auth/claims';
import { isWaiterMemberBlocked } from '@/auth/member-access';
import type { TenantRole } from '@/auth/claims';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type WaiterSession = {
  /** Firebase Auth user (null while loading or signed-out). */
  user: User | null;
  enterpriseId: string | null;
  role: TenantRole | null;
  /** Effective permissions set for the current member. */
  permissions: string[] | null;
  /** Whether the member can access the waiter (tables) app. */
  canPos: boolean;
  /** Whether the session is still being resolved. */
  loading: boolean;
  /** Whether the member is blocked (no access or inactive). */
  blocked: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithQrToken: (customToken: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
};

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const SessionContext = createContext<WaiterSession | null>(null);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [enterpriseId, setEnterpriseId] = useState<string | null>(null);
  const [role, setRole] = useState<TenantRole | null>(null);
  const [permissions, setPermissions] = useState<string[] | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const enterpriseIdRef = useRef<string | null>(null);
  enterpriseIdRef.current = enterpriseId;

  // -------------------------------------------------------------------------
  // Resolve session from Firebase user (token claims + member doc)
  // -------------------------------------------------------------------------
  const resolveSession = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      const previousEnterpriseId = enterpriseIdRef.current;
      if (previousEnterpriseId) {
        await clearTenantReadCache(previousEnterpriseId);
      }
      clearAllTableDrafts();
      setUser(null);
      setEnterpriseId(null);
      setRole(null);
      setPermissions(null);
      setBlocked(false);
      setLoading(false);
      return;
    }

    // Show loading while resolving a signed-in user so a previous
    // blocked/home state is not shown during re-auth.
    setLoading(true);

    try {
      // Force-refresh to get latest custom claims.
      const idTokenResult = await firebaseUser.getIdTokenResult(true);
      const rawClaims = idTokenResult.claims as Record<string, unknown>;
      const { tenant } = parseFirebaseSessionClaims(rawClaims);

      // platformAdmin without an enterpriseId cannot operate the salon.
      if (!tenant) {
        const previousEnterpriseId = enterpriseIdRef.current;
        if (previousEnterpriseId) {
          await clearTenantReadCache(previousEnterpriseId);
        }
        clearAllTableDrafts();
        setUser(firebaseUser);
        setEnterpriseId(null);
        setRole(null);
        setPermissions(null);
        setBlocked(true);
        setLoading(false);
        return;
      }

      const { enterpriseId: eid, role: r } = tenant;
      const previousEnterpriseId = enterpriseIdRef.current;
      if (shouldClearDraftsOnEnterpriseChange(previousEnterpriseId, eid)) {
        if (previousEnterpriseId) {
          await clearTenantReadCache(previousEnterpriseId);
        }
        clearAllTableDrafts();
      }

      // Read member doc for permissions, displayName, active flag.
      const memberDoc = await fetchMemberDoc(eid, firebaseUser.uid);

      if (isWaiterMemberBlocked(r, memberDoc)) {
        clearAllTableDrafts();
        setUser(firebaseUser);
        setEnterpriseId(eid);
        setRole(r);
        setPermissions(null);
        setBlocked(true);
        setLoading(false);
        return;
      }

      // If permissions array is absent, pass null so getEffectivePermissions uses defaults.
      const rawPerms =
        memberDoc && Array.isArray(memberDoc.permissions) && memberDoc.permissions.length > 0
          ? memberDoc.permissions
          : null;

      const hasAccess = canAccessWaiterApp(r, rawPerms);

      if (!hasAccess) {
        clearAllTableDrafts();
      }

      setUser(firebaseUser);
      setEnterpriseId(eid);
      setRole(r);
      setPermissions(rawPerms);
      setBlocked(!hasAccess);
      setLoading(false);
    } catch (err) {
      console.error('[session] resolveSession error:', err);
      clearAllTableDrafts();
      setUser(firebaseUser);
      setEnterpriseId(null);
      setRole(null);
      setPermissions(null);
      setBlocked(true);
      setLoading(false);
    }
  }, []);

  // -------------------------------------------------------------------------
  // Listen to auth state changes
  // -------------------------------------------------------------------------
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      void resolveSession(firebaseUser).catch((err) => {
        console.error('[session] onAuthStateChanged error:', err);
        clearAllTableDrafts();
        setBlocked(true);
        setLoading(false);
      });
    });
    return unsubscribe;
  }, [resolveSession]);

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  const signIn = useCallback(async (email: string, password: string) => {
    // onAuthStateChanged will trigger resolveSession after this succeeds.
    await signInWithEmailAndPassword(auth, email, password);
  }, []);

  const signInWithQrToken = useCallback(async (customToken: string) => {
    await signInWithCustomToken(auth, customToken);
  }, []);

  const signOut = useCallback(async () => {
    const eid = enterpriseIdRef.current;
    if (eid) {
      await clearTenantReadCache(eid);
    }
    clearAllTableDrafts();
    await firebaseSignOut(auth);
  }, []);

  const refreshSession = useCallback(async () => {
    await resolveSession(auth.currentUser);
  }, [resolveSession]);

  // -------------------------------------------------------------------------
  // canPos derived value
  // -------------------------------------------------------------------------
  const canPos = useMemo(
    () => canAccessWaiterPos(role, permissions),
    [role, permissions]
  );

  const value = useMemo<WaiterSession>(
    () => ({
      user,
      enterpriseId,
      role,
      permissions,
      canPos,
      loading,
      blocked,
      signIn,
      signInWithQrToken,
      signOut,
      refreshSession,
    }),
    [user, enterpriseId, role, permissions, canPos, loading, blocked, signIn, signInWithQrToken, signOut, refreshSession]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useWaiterSession(): WaiterSession {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useWaiterSession must be used inside <SessionProvider>');
  }
  return ctx;
}
