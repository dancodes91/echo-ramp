import { Alert, Card, KeyValueList, StatusBadge } from '../components/ui.js';
import type { ClientSession } from '../types.js';

export function ComplianceWaitScreen({ session }: { session: ClientSession }) {
  const named = session.named_account;
  return (
    <Card title="Compliance in progress">
      <Alert variant="info">
        Programme compliance and named account setup can take some time for large-ticket conversions. This page
        updates automatically — you can keep this window open.
      </Alert>
      <KeyValueList
        rows={[
          { label: 'Session status', value: <StatusBadge status={session.state} /> },
          ...(named?.account_identifier
            ? [
                {
                  label: 'Named fiat account',
                  value: <span className="echo-code">{named.account_identifier}</span>,
                },
                {
                  label: 'Account status',
                  value: <StatusBadge status={named.status} />,
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}
