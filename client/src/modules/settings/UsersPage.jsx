import { useState } from 'react';
import { UserPlus, Pencil, KeyRound, UserX, UserCheck } from 'lucide-react';
import {
  Alert, Badge, Button, Card, ConfirmDialog, IconButton, Input, Modal, PageHeader, Pagination, Select, Table, useToast,
} from '../../ui-kit';
import ListToolbar from '../../components/ListToolbar';
import RowActions from '../../components/RowActions';
import StatusBadge from '../../components/StatusBadge';
import usePagedList from '../../hooks/usePagedList';
import useForm from '../../hooks/useForm';
import { useAuth } from '../../context/AuthContext';
import api, { getErrorMessage } from '../../services/api';
import { ROLE_LABELS } from '../../config/roles';
import { formatDateTime } from '../../utils/format';

const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }));
const EMPTY = { name: '', email: '', phone: '', role: 'ADMIN', password: '' };

function UserFormModal({ user, onClose, onSaved }) {
  const isEdit = !!user?.id;
  const form = useForm(isEdit ? { name: user.name, email: user.email, phone: user.phone || '', role: user.role } : EMPTY);
  const toast = useToast();

  const save = async () => {
    const res = await form.submit(() => (isEdit ? api.put(`/users/${user.id}`, form.values) : api.post('/users', form.values)));
    if (res) {
      toast.success(isEdit ? 'User updated' : 'User created');
      onSaved();
    }
  };

  return (
    <Modal
      open
      title={isEdit ? `Edit ${user.name}` : 'Add user'}
      onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting}>{isEdit ? 'Save changes' : 'Create user'}</Button></>}
    >
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <div className="form-grid">
          <Input label="Full name *" {...form.field('name')} autoFocus />
          <Input label="Email *" type="email" {...form.field('email')} />
          <Input label="Phone number" {...form.field('phone')} placeholder="+91 98765 43210" />
          <Select label="Role *" options={ROLE_OPTIONS} {...form.field('role')} />
          {!isEdit && (
            <Input label="Temporary password *" type="password" autoComplete="new-password" {...form.field('password')}
              hint="At least 8 characters with a letter and a number. Share it privately." className="form-grid__full" />
          )}
        </div>
      </div>
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose }) {
  const form = useForm({ password: '' });
  const toast = useToast();
  const save = async () => {
    const res = await form.submit(() => api.post(`/users/${user.id}/reset-password`, form.values));
    if (res) {
      toast.success(`Password reset for ${user.name}`);
      onClose();
    }
  };
  return (
    <Modal open size="sm" title={`Reset password – ${user.name}`} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting}>Reset password</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <Input label="New password *" type="password" autoComplete="new-password" {...form.field('password')} autoFocus
          hint="At least 8 characters with a letter and a number." />
      </div>
    </Modal>
  );
}

export default function UsersPage() {
  const list = usePagedList('/users', { role: '', status: '' });
  const { user: me } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState(null);       // null | {} (new) | user
  const [resetting, setResetting] = useState(null);
  const [toggling, setToggling] = useState(null);
  const [busy, setBusy] = useState(false);

  const toggleStatus = async () => {
    setBusy(true);
    try {
      await api.patch(`/users/${toggling.id}/status`, { is_active: !toggling.is_active });
      toast.success(`${toggling.name} ${toggling.is_active ? 'deactivated' : 'activated'}`);
      setToggling(null);
      list.reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: 'name', label: 'Name', render: (u) => <><strong>{u.name}</strong>{u.id === me?.id && <Badge tone="primary" className="ml-badge">You</Badge>}</> },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Phone', render: (u) => u.phone || <span className="text-muted">—</span> },
    { key: 'role', label: 'Role', render: (u) => <Badge tone={u.role === 'MD' ? 'secondary' : 'primary'}>{u.role_name}</Badge> },
    { key: 'last_login_at', label: 'Last sign-in', render: (u) => formatDateTime(u.last_login_at) },
    { key: 'status', label: 'Status', render: (u) => <StatusBadge status={u.is_active ? 'ACTIVE' : 'INACTIVE'} /> },
    {
      key: 'actions', label: '', align: 'right', render: (u) => (
        <RowActions>
          <IconButton icon={Pencil} label="Edit" size="sm" onClick={() => setEditing(u)} />
          <IconButton icon={KeyRound} label="Reset password" size="sm" onClick={() => setResetting(u)} />
          {u.id !== me?.id && (
            <IconButton icon={u.is_active ? UserX : UserCheck} label={u.is_active ? 'Deactivate' : 'Activate'} size="sm" onClick={() => setToggling(u)} />
          )}
        </RowActions>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader module="Settings" title="Users" description="Admin and MD accounts that can sign in."
        actions={<Button icon={UserPlus} onClick={() => setEditing({})}>Add user</Button>} />

      <Card flush>
        <ListToolbar list={list} searchPlaceholder="Search name or email…" filters={[
          { key: 'role', placeholder: 'All roles', options: ROLE_OPTIONS },
          { key: 'status', placeholder: 'Any status', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] },
        ]} />
        {list.error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{list.error}</Alert></div>}
        <Table columns={columns} rows={list.items} loading={list.loading} />
        <Pagination {...list.pagination} />
      </Card>

      {editing && <UserFormModal user={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {resetting && <ResetPasswordModal user={resetting} onClose={() => setResetting(null)} />}
      <ConfirmDialog
        open={!!toggling}
        title={toggling?.is_active ? 'Deactivate user?' : 'Activate user?'}
        message={toggling?.is_active ? `${toggling?.name} will no longer be able to sign in.` : `${toggling?.name} will be able to sign in again.`}
        confirmLabel={toggling?.is_active ? 'Deactivate' : 'Activate'}
        tone={toggling?.is_active ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={toggleStatus}
        onClose={() => setToggling(null)}
      />
    </div>
  );
}
