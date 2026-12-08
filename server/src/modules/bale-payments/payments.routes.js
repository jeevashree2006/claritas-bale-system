import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Bale Payments › Payment List
// Foundation: read-only list from `payments`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'payments', roles: [ROLES.ADMIN], orderBy: 'released_at DESC' });
