import { Download, Play } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function AgentMonitoringPage() {
  return (
    <ModuleScreen
      itemKey="agents"
      // Export is allowed for MD (readOnlySafe); running an agent is Admin-only.
      actions={[{ label: 'Export', icon: Download, readOnlySafe: true }, { label: 'Run agent now', icon: Play }]}
      tabs={[
        { value: 'runs', label: 'Run history' },
        { value: 'agents', label: 'Agents' },
        { value: 'alerts', label: 'Alerts' },
      ]}
      filters={[{ placeholder: 'All agents' }, { placeholder: 'Any status' }]}
      columns={[
        { key: 'agent', label: 'Agent' },
        { key: 'started', label: 'Started' },
        { key: 'duration', label: 'Duration', align: 'right' },
        { key: 'tasks', label: 'Tasks', align: 'right' },
        { key: 'alerts', label: 'Alerts', align: 'right' },
        { key: 'summary', label: 'Summary' },
        { key: 'status', label: 'Status' },
        { key: 'review', label: 'MD review' },
      ]}
      empty={{ title: 'No agent runs yet', description: 'Every run of the six agents – what it did, what it flagged – appears here for review.' }}
    />
  );
}
