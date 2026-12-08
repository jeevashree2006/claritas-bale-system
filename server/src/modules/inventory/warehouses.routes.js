import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Inventory › Warehouses
// Foundation: read-only list from `warehouses`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'warehouses', roles: [ROLES.ADMIN], orderBy: 'code ASC' });
