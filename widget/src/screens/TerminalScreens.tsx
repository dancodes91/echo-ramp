import { Alert, Card } from '../components/ui.js';

export function CompletedScreen() {
  return (
    <Card title="Conversion complete">
      <Alert variant="success">Your session has completed successfully. You can close this window.</Alert>
    </Card>
  );
}

export function FailedScreen() {
  return (
    <Card title="Unable to continue">
      <Alert variant="error">
        This conversion could not be completed. Please contact your platform support or start a new session.
      </Alert>
    </Card>
  );
}

export function LoadingScreen() {
  return (
    <Card title="Loading">
      <p className="echo-muted">Preparing Echo Ramp…</p>
    </Card>
  );
}

export function ErrorScreen({ message }: { message: string }) {
  return (
    <Card title="Error">
      <Alert variant="error">{message}</Alert>
    </Card>
  );
}
