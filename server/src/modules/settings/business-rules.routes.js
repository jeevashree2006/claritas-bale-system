import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Settings › Business Rules
// Foundation: read-only list from `business_rules`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'business_rules', roles: [ROLES.ADMIN], orderBy: 'id ASC' });
