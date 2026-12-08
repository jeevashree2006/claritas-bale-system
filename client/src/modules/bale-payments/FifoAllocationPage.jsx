import { Play, Download, GitMerge, Wallet, Clock } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';
import { KpiCard } from '../../ui-kit';

export default function FifoAllocationPage() {
  return (
    <ModuleScreen
      itemKey="fifo"
      actions={[{ label: 'Export', icon: Download }, { label: 'Run FIFO allocation', icon: Play }]}
      tabs={[{ value: 'runs', label: 'Runs' }, { value: 'allocations', label: 'Allocation lines' }]}
      filters={[{ placeholder: 'All warehouses' }, { placeholder: 'All grades' }]}
      columns={[
        { key: 'run', label: 'Run #' },
        { key: 'at', label: 'Run at' },
        { key: 'scope', label: 'Scope' },
        { key: 'conversions', label: 'Conversions', align: 'right' },
        { key: 'bills', label: 'Bills touched', align: 'right' },
        { key: 'qty', label: 'Allocated (kg)', align: 'right' },
        { key: 'amount', label: 'Amount (₹)', align: 'right' },
        { key: 'status', label: 'Status' },
      ]}
      empty={{ title: 'No FIFO runs yet', description: 'Each run matches baled quantity to the oldest open bills per warehouse + grade, and never over-allocates.' }}
    >
      <div className="grid grid--kpi">
        <KpiCard label="Baled, not allocated" value="—" icon={GitMerge} tone="primary" hint="kg" />
        <KpiCard label="Eligible to pay" value="—" icon={Wallet} tone="success" hint="₹" />
        <KpiCard label="Waiting for baling" value="—" icon={Clock} tone="warning" hint="kg" />
      </div>
    </ModuleScreen>
  );
}
