import { PARTICIPATION_ROLES, type ParticipationRole } from '../src/utils/participationRoles';
import type { StoredUser } from './store';

export function normalizeParticipationRoles(input: unknown): ParticipationRole[] | null {
  if (!Array.isArray(input) || !input.length || input.length > PARTICIPATION_ROLES.length) return null;
  const chosen = new Set(input);
  const roles = PARTICIPATION_ROLES.filter((role) => chosen.has(role));
  return roles.length === chosen.size ? roles : null;
}

export function needsRoleSurvey(user: Pick<StoredUser, 'role' | 'rolesChosenAt'>, passwordLogin: boolean): boolean {
  return passwordLogin && user.role !== 'admin' && user.role !== 'guest' && !user.rolesChosenAt;
}
