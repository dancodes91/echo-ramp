import { Alert, Button, KeyValueList, Panel } from '../../components/ui.js';
import { openHostedUrl } from '../../lib/hosted.js';
import { instructionRows } from '../../lib/instruction-rows.js';

export function InstructionCard({
  title,
  instruction,
  extra,
}: {
  title?: string;
  instruction: Record<string, unknown>;
  extra?: React.ReactNode;
}) {
  const rows = instructionRows(instruction);
  const hosted =
    instruction.kind === 'hosted' && typeof instruction.url === 'string' ? instruction.url : '';

  return (
    <Panel title={title ?? 'Payment instructions'}>
      {rows.length === 0 ? (
        <Alert variant="info">Waiting for provider instructions.</Alert>
      ) : (
        <KeyValueList
          rows={rows.map((row) => ({
            label: row.label,
            value: row.value,
          }))}
        />
      )}
      {hosted ? (
        <p>
          <Button onClick={() => openHostedUrl(hosted)}>Open hosted payment</Button>
        </p>
      ) : null}
      {extra}
    </Panel>
  );
}
