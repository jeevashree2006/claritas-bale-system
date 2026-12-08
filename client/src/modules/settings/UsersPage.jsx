import { UserPlus } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function UsersPage() {
  return (
    <ModuleScreen
      itemKey="users"
      actions={[{ label: 'Invite user', icon: UserPlus }]}
      filters={[{ placeholder: 'All roles', options: [{ value: 'ADMIN', label: 'Admin' }, { value: 'MD', label: 'MD' }] }]}
      columns={[
        { key: 'name', label: 'Name' },
        { key: 'email', label: 'Email' },
        { key: 'role', label: 'Role' },
        { key: 'last_login', label: 'Last sign-in' },
        { key: 'status', label: 'Status' },
      ]}
      empty={{ description: 'Admin and MD accounts are created by the database seed for now. User management comes with the Settings module.' }}
    />
  );
}
