import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Inventory › Assemblies (loose material → bales)
// Foundation: read-only list from `conversions`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'conversions', roles: [ROLES.ADMIN], orderBy: 'conversion_date DESC, id DESC' });
