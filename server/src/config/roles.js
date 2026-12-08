/**
 * Role definitions – keep in sync with client/src/config/roles.js
 *
 * ADMIN – handles every module (operations, payments, settings).
 * MD    – Managing Director: read-only review of the work done by the AI agents.
 */
export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  MD: 'MD',
});

export const ALL_ROLES = Object.values(ROLES);
