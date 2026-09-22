import { Alert, Button, KeyValueList } from '../../components/ui.js';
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
    <div className="echo-section">
      <p className="echo-section__label">{title ?? 'Payment instructions'}</p>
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
        <div className="echo-btn-stack">
          <Button onClick={() => openHostedUrl(hosted)}>Open hosted payment</Button>
        </div>
      ) : null}
      {extra}
    </div>
  );
}
