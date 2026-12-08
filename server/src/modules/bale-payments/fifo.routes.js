import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Bale Payments › FIFO Allocation (run history)
// Foundation: read-only list from `fifo_runs`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'fifo_runs', roles: [ROLES.ADMIN], orderBy: 'run_at DESC' });
