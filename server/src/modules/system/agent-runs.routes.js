import { ROLES } from '../../config/roles.js';
import { createListRouter } from '../../utils/createListRouter.js';

// System › Agent Monitoring – the MD reviews AI agent work here (read-only)
// Foundation: read-only list from `agent_runs`. Replace with the module's real routes/controller/service.
export default createListRouter({ table: 'agent_runs', roles: [ROLES.ADMIN, ROLES.MD], orderBy: 'started_at DESC' });
