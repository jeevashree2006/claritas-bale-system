import { Upload, Download } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function BillsPage() {
  return (
    <ModuleScreen
      itemKey="bills"
      actions={[{ label: 'Export', icon: Download }, { label: 'Upload purchase report', icon: Upload }]}
      tabs={[
        { value: 'all', label: 'All' },
        { value: 'pending', label: 'Pending baling' },
        { value: 'eligible', label: 'Eligible' },
        { value: 'hold', label: 'On hold' },
        { value: 'paid', label: 'Paid' },
      ]}
      filters={[{ placeholder: 'All warehouses' }, { placeholder: 'All grades' }, { placeholder: 'Date range' }]}
      columns={[
        { key: 'bill_no', label: 'Bill #' },
        { key: 'date', label: 'Bill date' },
        { key: 'vendor', label: 'Vendor' },
        { key: 'warehouse', label: 'Warehouse' },
        { key: 'grade', label: 'Grade' },
        { key: 'accepted', label: 'Accepted (kg)', align: 'right' },
        { key: 'baled', label: 'Baled (kg)', align: 'right' },
        { key: 'amount', label: 'Amount (₹)', align: 'right' },
        { key: 'status', label: 'Status' },
      ]}
    />
  );
}
