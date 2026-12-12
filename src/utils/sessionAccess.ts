import { AppUser, StocktakeSession } from '../types/stocktaking';
import { inviteDocIdForEmail } from './cloudSync';

export function isUserAssignedToSession(
  user: AppUser | null,
  session: StocktakeSession
): boolean {
  if (!user) return false;
  if (user.role === 'owner') return true;
  if (session.status !== 'active') return false;

  // Users created specifically inside a session belong strictly to that session
  if (user.sessionId && user.sessionId.trim()) {
    return user.sessionId.trim() === session.id;
  }

  const assignedIds = Array.isArray(session.assignedUserIds)
    ? session.assignedUserIds
    : [];
  const assignedNames = Array.isArray(session.assignedUserNames)
    ? session.assignedUserNames
    : [];

  if (assignedIds.length === 0 && assignedNames.length === 0) {
    return false;
  }

  if (assignedIds.includes(user.id)) return true;
  const emailLower = user.email?.trim().toLowerCase() || '';
  if (emailLower && assignedIds.includes(inviteDocIdForEmail(emailLower))) {
    return true;
  }

  const nameLower = user.name.trim().toLowerCase();
  if (nameLower && assignedNames.some((n) => n.trim().toLowerCase() === nameLower)) {
    return true;
  }
  if (emailLower && assignedNames.some((n) => n.trim().toLowerCase() === emailLower)) {
    return true;
  }
  return false;
}

export function findMatchingTeamAccount(
  teamAccounts: AppUser[],
  usernameInput: string,
  pinInput: string
): { matched: AppUser | null; reason: 'empty' | 'not-found' | 'inactive' | 'ok' } {
  const cleanPin = pinInput.trim();
  const cleanName = usernameInput.trim().toLowerCase();
  if (!cleanPin) return { matched: null, reason: 'empty' };

  const candidates = teamAccounts.filter((acc) => {
    if (acc.pin.trim() !== cleanPin) return false;
    if (!cleanName) return true;
    return acc.name.trim().toLowerCase() === cleanName;
  });

  if (candidates.length === 0) {
    return { matched: null, reason: 'not-found' };
  }

  // If username was omitted and multiple accounts share the exact same PIN,
  // require username to avoid leaking or entering the wrong user's assigned session.
  const activeCandidates = candidates.filter((acc) => acc.isActive);
  if (!cleanName && activeCandidates.length > 1) {
    return { matched: null, reason: 'not-found' };
  }

  const chosen = activeCandidates[0] ?? candidates[0];
  if (!chosen.isActive) {
    return { matched: chosen, reason: 'inactive' };
  }
  return { matched: chosen, reason: 'ok' };
}
