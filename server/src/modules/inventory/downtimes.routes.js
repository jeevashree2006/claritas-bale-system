import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Inventory › Warehouses › Machine downtime
// Foundation: read-only list from `machine_downtimes`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'machine_downtimes', roles: [ROLES.ADMIN], orderBy: 'start_at DESC' });
