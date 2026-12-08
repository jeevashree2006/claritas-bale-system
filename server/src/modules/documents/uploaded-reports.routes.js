import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// Documents › Uploaded Reports
// Foundation: read-only list from `uploaded_reports`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'uploaded_reports', roles: [ROLES.ADMIN], orderBy: 'uploaded_at DESC' });
