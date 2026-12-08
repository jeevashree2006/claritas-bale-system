import { Plus, Upload } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function VendorsPage() {
  return (
    <ModuleScreen
      itemKey="vendors"
      actions={[{ label: 'Import from Zoho', icon: Upload }, { label: 'New vendor', icon: Plus }]}
      filters={[{ placeholder: 'All warehouses' }, { placeholder: 'All grades' }, { placeholder: 'Any status' }]}
      columns={[
        { key: 'code', label: 'Vendor code' },
        { key: 'name', label: 'Name' },
        { key: 'phone', label: 'Phone' },
        { key: 'grade', label: 'Grade' },
        { key: 'warehouse', label: 'Warehouse' },
        { key: 'outstanding', label: 'Outstanding (₹)', align: 'right' },
        { key: 'status', label: 'Status' },
      ]}
    />
  );
}
