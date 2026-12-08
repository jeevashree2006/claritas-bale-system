import { Download, Send } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function PaymentListPage() {
  return (
    <ModuleScreen
      itemKey="payments"
      actions={[{ label: 'Export for Finance', icon: Download }, { label: 'Release payments', icon: Send }]}
      tabs={[{ value: 'released', label: 'Released' }, { value: 'paid', label: 'Paid' }]}
      filters={[{ placeholder: 'All vendors' }, { placeholder: 'Basis: FIFO / Exception' }, { placeholder: 'Date range' }]}
      columns={[
        { key: 'ref', label: 'Payment ref' },
        { key: 'vendor', label: 'Vendor' },
        { key: 'bill', label: 'Bill #' },
        { key: 'basis', label: 'Basis' },
        { key: 'qty', label: 'Qty (kg)', align: 'right' },
        { key: 'amount', label: 'Amount (₹)', align: 'right' },
        { key: 'released', label: 'Released' },
        { key: 'zoho', label: 'Zoho ref' },
        { key: 'status', label: 'Status' },
      ]}
      empty={{ title: 'No payments released', description: 'Payments are prepared here and executed by Finance in Zoho Books. Nothing is changed in Zoho from this app.' }}
    />
  );
}
