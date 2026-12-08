import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// System › Audit Logs – read-only for both roles. Rows are never edited or deleted.
export default createListRouter({ table: 'audit_logs', roles: [ROLES.ADMIN, ROLES.MD], orderBy: 'created_at DESC, id DESC' });
