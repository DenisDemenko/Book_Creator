import type { UserRole } from '../types';

export const PARTICIPATION_ROLES = [
  'writer', 'designer', 'translator', 'publisher', 'reader',
  'furniture_designer', 'seller', 'expert', 'teacher', 'site_manager', 'guest',
] as const satisfies readonly Exclude<UserRole, 'admin'>[];

export type ParticipationRole = (typeof PARTICIPATION_ROLES)[number];
