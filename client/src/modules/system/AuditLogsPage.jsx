import { Download } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function AuditLogsPage() {
  return (
    <ModuleScreen
      itemKey="audit-logs"
      actions={[{ label: 'Export', icon: Download, readOnlySafe: true }]}
      filters={[{ placeholder: 'User / Agent / System' }, { placeholder: 'All actions' }, { placeholder: 'Date range' }]}
      columns={[
        { key: 'time', label: 'Time' },
        { key: 'actor', label: 'Actor' },
        { key: 'type', label: 'Actor type' },
        { key: 'action', label: 'Action' },
        { key: 'entity', label: 'Entity' },
        { key: 'before', label: 'Before' },
        { key: 'after', label: 'After' },
      ]}
      empty={{ title: 'No audit entries', description: 'Sign-ins, approvals, payment releases and agent actions are recorded here. The log is append-only.' }}
    />
  );
}
