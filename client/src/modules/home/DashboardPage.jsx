import { useAuth } from '../../context/AuthContext';
import { ROLES } from '../../config/roles';
import AdminDashboard from './AdminDashboard';
import MdDashboard from './MdDashboard';

/** One route, two views: Admin sees operations, MD sees the agent-review overview. */
export default function DashboardPage() {
  const { role } = useAuth();
  return role === ROLES.MD ? <MdDashboard /> : <AdminDashboard />;
}
