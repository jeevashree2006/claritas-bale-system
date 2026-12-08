import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Renders children only for allowed roles. UI-level guard only –
 * the API enforces the same rule with authorize(...roles).
 */
export default function RoleRoute({ roles, children }) {
  const { role } = useAuth();
  if (!roles.includes(role)) return <Navigate to="/unauthorized" replace />;
  return children;
}
