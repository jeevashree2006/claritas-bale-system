import { Plus } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function WarehousesPage() {
  return (
    <ModuleScreen
      itemKey="warehouses"
      actions={[{ label: 'New warehouse', icon: Plus }]}
      columns={[
        { key: 'code', label: 'Code' },
        { key: 'name', label: 'Name' },
        { key: 'city', label: 'City' },
        { key: 'machines', label: 'Machines', align: 'right' },
        { key: 'loose', label: 'Loose stock (kg)', align: 'right' },
        { key: 'baled', label: 'Baled stock (kg)', align: 'right' },
        { key: 'status', label: 'Status' },
      ]}
    />
  );
}
