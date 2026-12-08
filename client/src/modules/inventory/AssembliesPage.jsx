import { Plus, Upload } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function AssembliesPage() {
  return (
    <ModuleScreen
      itemKey="assemblies"
      actions={[{ label: 'Upload conversion report', icon: Upload }, { label: 'Record conversion', icon: Plus }]}
      filters={[{ placeholder: 'All warehouses' }, { placeholder: 'All grades' }, { placeholder: 'Any status' }]}
      columns={[
        { key: 'no', label: 'Conversion #' },
        { key: 'date', label: 'Date' },
        { key: 'warehouse', label: 'Warehouse' },
        { key: 'grade', label: 'Grade' },
        { key: 'loose', label: 'Loose (kg)', align: 'right' },
        { key: 'baled', label: 'Baled (kg)', align: 'right' },
        { key: 'yield', label: 'Yield %', align: 'right' },
        { key: 'status', label: 'Status' },
      ]}
      empty={{ description: 'Each conversion of loose material into bales will be listed here and fed to FIFO allocation.' }}
    />
  );
}
