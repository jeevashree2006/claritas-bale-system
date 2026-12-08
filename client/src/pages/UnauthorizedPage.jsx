import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { Button, Card, EmptyState } from '../ui-kit';
import { HOME_PATH } from '../config/modules';

export default function UnauthorizedPage() {
  const navigate = useNavigate();
  return (
    <Card>
      <EmptyState
        icon={Lock}
        title="You don't have access to this screen"
        description="Your role can't open this module. Ask the administrator if you need access."
        action={<Button onClick={() => navigate(HOME_PATH)}>Back to dashboard</Button>}
      />
    </Card>
  );
}
