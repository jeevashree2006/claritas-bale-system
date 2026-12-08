import { Pencil } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function BusinessRulesPage() {
  return (
    <ModuleScreen
      itemKey="business-rules"
      actions={[{ label: 'Edit rules', icon: Pencil }]}
      columns={[
        { key: 'label', label: 'Rule' },
        { key: 'key', label: 'Key' },
        { key: 'value', label: 'Value', align: 'right' },
        { key: 'unit', label: 'Unit' },
        { key: 'status', label: 'Status' },
        { key: 'note', label: 'Note' },
        { key: 'updated', label: 'Last updated' },
      ]}
      empty={{ title: 'Rules not loaded', description: 'Six starter rules (max wait, small lot, yield range…) are seeded in the database and will list here.' }}
    />
  );
}
