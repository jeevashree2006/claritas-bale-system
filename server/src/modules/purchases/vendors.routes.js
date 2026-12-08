import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Purchases › Vendors
// Foundation: read-only list from `vendors`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'vendors', roles: [ROLES.ADMIN], orderBy: 'name ASC' });
