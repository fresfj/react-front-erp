export function hasOpenCashSession(sessions: Array<{ status?: string }>): boolean {
  return sessions.some((session) => String(session.status || '') === 'open');
}