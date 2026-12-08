// Must match server/src/config/roles.js and the `roles` table.
export const ROLES = {
  ADMIN: 'ADMIN', // handles every module
  MD: 'MD',       // read-only review of AI agent work
};

export const ROLE_LABELS = {
  [ROLES.ADMIN]: 'Administrator',
  [ROLES.MD]: 'Managing Director',
};

export const ALL_ROLES = Object.values(ROLES);

/** MD never performs actions – screens use this to hide create/edit/approve buttons. */
export const isReadOnlyRole = (role) => role === ROLES.MD;
