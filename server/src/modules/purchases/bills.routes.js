import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Purchases › Bills
// Foundation: read-only list from `purchase_bills`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'purchase_bills', roles: [ROLES.ADMIN], orderBy: 'bill_date DESC, id DESC' });
