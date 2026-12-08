import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Bale Payments › Approvals (exception cases)
// Foundation: read-only list from `payment_exceptions`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'payment_exceptions', roles: [ROLES.ADMIN], orderBy: 'created_at DESC' });
