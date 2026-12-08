import { Plus } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function DowntimePage() {
  return (
    <ModuleScreen
      itemKey="downtime"
      actions={[{ label: 'Declare downtime', icon: Plus }]}
      tabs={[{ value: 'active', label: 'Active' }, { value: 'resolved', label: 'Resolved' }]}
      filters={[{ placeholder: 'All warehouses' }]}
      columns={[
        { key: 'no', label: 'Downtime #' },
        { key: 'warehouse', label: 'Warehouse' },
        { key: 'machine', label: 'Machine' },
        { key: 'start', label: 'Started' },
        { key: 'end', label: 'Ended' },
        { key: 'duration', label: 'Duration', align: 'right' },
        { key: 'reason', label: 'Reason' },
        { key: 'status', label: 'Status' },
      ]}
      empty={{ title: 'No machine downtime', description: 'Declared baler breakdowns will appear here. Bills in affected warehouses are paused from max-wait exceptions.' }}
    />
  );
}
