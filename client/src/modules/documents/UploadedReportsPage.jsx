import { Upload } from 'lucide-react';
import ModuleScreen from '../../components/ModuleScreen';

export default function UploadedReportsPage() {
  return (
    <ModuleScreen
      itemKey="uploaded-reports"
      actions={[{ label: 'Upload report', icon: Upload }]}
      tabs={[
        { value: 'all', label: 'All' },
        { value: 'purchase', label: 'Purchase' },
        { value: 'conversion', label: 'Conversion' },
      ]}
      filters={[{ placeholder: 'Any source' }, { placeholder: 'Any status' }]}
      columns={[
        { key: 'file', label: 'File' },
        { key: 'type', label: 'Type' },
        { key: 'source', label: 'Source' },
        { key: 'date', label: 'Report date' },
        { key: 'rows', label: 'Rows', align: 'right' },
        { key: 'loaded', label: 'Loaded', align: 'right' },
        { key: 'rejected', label: 'Rejected', align: 'right' },
        { key: 'by', label: 'Uploaded by' },
        { key: 'status', label: 'Status' },
      ]}
      empty={{ title: 'No reports uploaded', description: 'Zoho purchase and conversion reports appear here, with validation results and duplicate detection.' }}
    />
  );
}
