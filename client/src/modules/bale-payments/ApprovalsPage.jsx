import { CircleCheck, CircleX } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function ApprovalsPage() {
  return (
    <ModuleScreen
      itemKey="approvals"
      actions={[{ label: 'Reject selected', icon: CircleX }, { label: 'Approve selected', icon: CircleCheck }]}
      tabs={[
        { value: 'open', label: 'Open' },
        { value: 'hold', label: 'On hold' },
        { value: 'decided', label: 'Decided' },
      ]}
      filters={[{ placeholder: 'All exception types' }, { placeholder: 'All warehouses' }]}
      columns={[
        { key: 'no', label: 'Exception #' },
        { key: 'type', label: 'Type' },
        { key: 'bill', label: 'Bill' },
        { key: 'vendor', label: 'Vendor' },
        { key: 'qty', label: 'Qty (kg)', align: 'right' },
        { key: 'amount', label: 'Amount (₹)', align: 'right' },
        { key: 'raised', label: 'Raised by' },
        { key: 'age', label: 'Age' },
        { key: 'status', label: 'Status' },
      ]}
      empty={{ title: 'Nothing waiting for approval', description: 'Exceptions such as max-wait exceeded, small lots or unusual yield will queue here. Every decision needs a reason.' }}
    />
  );
}
