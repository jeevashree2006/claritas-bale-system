import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Button, Card, EmptyState } from '../ui-kit';
import { HOME_PATH } from '../config/modules';

export default function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <Card>
      <EmptyState
        icon={Search}
        title="Page not found"
        description="The address doesn't match any screen."
        action={<Button onClick={() => navigate(HOME_PATH)}>Go to dashboard</Button>}
      />
    </Card>
  );
}
