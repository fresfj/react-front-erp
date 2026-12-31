/**
 * app/src/lib/pending-nav.ts
 *
 * Module-level store for a tableId that must be navigated to once the
 * authenticated session is ready (auth-race guard, Task 11 review fix §3).
 *
 * Root _layout.tsx writes here on cold-start (getLastNotificationResponseAsync)
 * when the session context is not yet accessible.
 * (app)/_layout.tsx reads and clears it after !loading && user && !blocked.
 */

let _pendingTableId: string | null = null;

/** Store a tableId to navigate to once auth resolves. */
export function setPendingTableId(id: string): void {
  _pendingTableId = id;
}

/** Consume the pending tableId (returns it and clears the store). */
export function takePendingTableId(): string | null {
  const id = _pendingTableId;
  _pendingTableId = null;
  return id;
}
