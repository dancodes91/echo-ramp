'use client';

import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';

import {
  attachCatalogueEvidence,
  completeTradeDocumentUpload,
  openCatalogueObjection,
  PlatformApiError,
  postServerTradeDocument,
  recordCatalogueDirection,
  recordCatalogueGateResult,
  requestTradeDocumentUpload,
  saveTradeCatalogue,
  setTradeCatalogueCheck,
  signTradeCatalogue,
  type ServerCatalogueGate,
  type ServerCatalogueLeg,
  type ServerTradeCatalogue,
} from '@/lib/platformApi';
import { WINDOW } from '@/lib/trades/window';

const fieldSx = {
  '& .MuiInputBase-root': { color: WINDOW.text },
  '& .MuiInputLabel-root': { color: WINDOW.faint },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: WINDOW.line },
  '& .MuiSelect-icon': { color: WINDOW.faint },
};

function blankLeg(position: 1 | 2, goods: string, usdCents: string): ServerCatalogueLeg {
  return {
    position,
    goods,
    usd_cents: usdCents,
    quantity: '',
    incoterm: '',
    load_port: '',
    discharge_port: '',
  };
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function storeEvidence(token: string, tradeId: string, file: File): Promise<{ id: string; stored: boolean }> {
  const mediaType = file.type || 'application/octet-stream';
  try {
    const requested = await requestTradeDocumentUpload(token, tradeId, {
      name: file.name,
      media_type: mediaType,
      size_bytes: file.size,
      sha256: await sha256Hex(file),
      milestone_id: null,
    });
    const put = await fetch(requested.upload.url, {
      method: requested.upload.method,
      headers: requested.upload.headers,
      body: file,
    });
    if (!put.ok) {
      throw new Error(`Storage refused ${file.name}.`);
    }
    const completed = await completeTradeDocumentUpload(token, tradeId, requested.document.id);
    return { id: completed.document.id, stored: completed.document.stored };
  } catch (caught) {
    if (!(caught instanceof PlatformApiError && caught.code === 'document_storage_unavailable')) throw caught;
    const named = await postServerTradeDocument(token, tradeId, {
      name: file.name,
      media_type: mediaType,
      size_bytes: file.size,
      milestone_id: null,
    });
    return { id: named.document_id, stored: false };
  }
}

export function CatalogueFlow({
  token,
  tradeId,
  goods,
  usdCents,
  yourRole,
  catalogue,
  onChanged,
}: {
  token: string | null;
  tradeId: string;
  goods: string;
  usdCents: string;
  yourRole: 'importer' | 'exporter' | 'guest';
  catalogue: ServerTradeCatalogue;
  onChanged: () => Promise<boolean>;
}) {
  const starting = catalogue.templates.find((item) => item.id === (catalogue.template ?? 'A')) ?? catalogue.templates[0];
  const [template, setTemplate] = useState<'A' | 'B' | 'C'>(catalogue.template ?? starting?.id ?? 'A');
  const [modules, setModules] = useState<string[]>(
    catalogue.selected_modules.length > 0 ? catalogue.selected_modules : starting?.modules ?? [],
  );
  const [custodyRoute, setCustodyRoute] = useState<'bank_fiat' | 'regulated_stablecoin'>(catalogue.custody_route ?? 'bank_fiat');
  const [holder, setHolder] = useState(catalogue.custody_holder);
  const [financed, setFinanced] = useState(catalogue.financed);
  const [includeConditional, setIncludeConditional] = useState(catalogue.include_conditional);
  const [arbiterName, setArbiterName] = useState(catalogue.arbiter_name);
  const [arbiterEmail, setArbiterEmail] = useState(catalogue.arbiter_email);
  const [secondLeg, setSecondLeg] = useState(catalogue.legs.some((leg) => leg.position === 2));
  const [legOne, setLegOne] = useState<ServerCatalogueLeg>(
    catalogue.legs.find((leg) => leg.position === 1) ?? blankLeg(1, goods, usdCents),
  );
  const [legTwo, setLegTwo] = useState<ServerCatalogueLeg>(
    catalogue.legs.find((leg) => leg.position === 2) ?? blankLeg(2, goods, ''),
  );
  const [editing, setEditing] = useState(catalogue.template == null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canAct = yourRole === 'importer' || yourRole === 'exporter';
  const schedule = catalogue.schedule;
  const locked = Boolean(schedule?.locked_at);
  const signedByYou = yourRole === 'importer'
    ? Boolean(schedule?.importer_signed_at)
    : yourRole === 'exporter'
      ? Boolean(schedule?.exporter_signed_at)
      : false;

  async function run(action: () => Promise<unknown>) {
    if (!token) {
      setError('Sign in to update this schedule.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The schedule was not saved.');
    } finally {
      setBusy(false);
    }
  }

    function chooseTemplate(next: 'A' | 'B' | 'C') {
      setTemplate(next);
      const match = catalogue.templates.find((item) => item.id === next);
      if (match) setModules(match.modules);
      if (next === 'C') setIncludeConditional(true);
    }

  const groups = new Map<string, ServerCatalogueGate[]>();
  for (const gate of schedule?.gates ?? []) {
    const list = groups.get(gate.module) ?? [];
    list.push(gate);
    groups.set(gate.module, list);
  }

  return (
    <Box component="section" aria-label="Commodity schedule" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box>
        <Typography sx={{ fontSize: '1rem', fontWeight: 500, color: WINDOW.text }}>Commodity schedule</Typography>
        <Typography sx={{ mt: 0.5, fontSize: '0.8125rem', color: WINDOW.faint }}>
          {catalogue.record_notice} The Safe panel on this trade is separate. Passing a gate, objecting, or recording an arbiter direction does not move funds.
        </Typography>
      </Box>
      {error ? <Alert severity="error">{error}</Alert> : null}

      {schedule ? (
        <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.muted }}>
          Version {schedule.version}
          {locked ? ' · signed by both businesses' : signedByYou ? ' · waiting for the other business' : ' · waiting for signatures'}
          {' · '}
          {schedule.body_sha256.slice(0, 12)}
        </Typography>
      ) : null}

      {canAct && (editing || !schedule) ? (
        <Stack spacing={1.25}>
          <TextField select size="small" label="Template" value={template} onChange={(event) => chooseTemplate(event.target.value as 'A' | 'B' | 'C')} sx={fieldSx}>
            {catalogue.templates.map((item) => (
              <MenuItem key={item.id} value={item.id}>{item.id} · {item.label}</MenuItem>
            ))}
          </TextField>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {catalogue.modules.map((item) => {
              const on = modules.includes(item.id);
              return (
                <Button
                  key={item.id}
                  size="small"
                  variant={on ? 'contained' : 'outlined'}
                  onClick={() => setModules((current) => on ? current.filter((id) => id !== item.id) : [...current, item.id])}
                  sx={{ color: on ? undefined : WINDOW.text, borderColor: WINDOW.line, minHeight: 32 }}
                >
                  {item.id} · {item.title}
                </Button>
              );
            })}
          </Box>
          <TextField select size="small" label="Custody route" value={custodyRoute} onChange={(event) => setCustodyRoute(event.target.value as 'bank_fiat' | 'regulated_stablecoin')} sx={fieldSx}>
            <MenuItem value="bank_fiat">Bank fiat. A label on this trade, not a payment.</MenuItem>
            <MenuItem value="regulated_stablecoin">Regulated stablecoin. A label on this trade, not a payment.</MenuItem>
          </TextField>
          <TextField size="small" label="Custody holder" value={holder} onChange={(event) => setHolder(event.target.value)} sx={fieldSx} />
          <TextField size="small" label="Arbiter name" value={arbiterName} onChange={(event) => setArbiterName(event.target.value)} sx={fieldSx} />
          <TextField size="small" label="Arbiter email" value={arbiterEmail} onChange={(event) => setArbiterEmail(event.target.value)} sx={fieldSx} />
          <FormControlLabel control={<Checkbox checked={financed} onChange={(event) => setFinanced(event.target.checked)} />} label="Financed trade" sx={{ color: WINDOW.muted }} />
          <FormControlLabel control={<Checkbox checked={includeConditional} onChange={(event) => setIncludeConditional(event.target.checked)} />} label="Include conditional gates" sx={{ color: WINDOW.muted }} />
          <LegFields title="Legal leg 1" leg={legOne} onChange={setLegOne} />
          <FormControlLabel control={<Checkbox checked={secondLeg} onChange={(event) => setSecondLeg(event.target.checked)} />} label="Second legal leg, with its own price" sx={{ color: WINDOW.muted }} />
          {secondLeg ? <LegFields title="Legal leg 2" leg={legTwo} onChange={setLegTwo} /> : null}
          <Button
            variant="contained"
            disabled={busy || modules.length === 0}
            onClick={() => {
              void run(async () => {
                await saveTradeCatalogue(token!, tradeId, {
                  template,
                  custody_route: custodyRoute,
                  custody_holder: holder,
                  financed,
                  include_conditional: includeConditional,
                  modules,
                  arbiter_name: arbiterName,
                  arbiter_email: arbiterEmail,
                  legs: secondLeg ? [legOne, legTwo] : [legOne],
                });
                setEditing(false);
              });
            }}
            sx={{ alignSelf: 'flex-start', minHeight: 40 }}
          >
            {schedule ? 'Save the next schedule version' : 'Prepare the schedule'}
          </Button>
        </Stack>
      ) : null}

      {canAct && schedule && !editing ? (
        <Button size="small" variant="text" onClick={() => setEditing(true)} sx={{ alignSelf: 'flex-start', color: WINDOW.heldText }}>
          Change template, modules, or a legal leg
        </Button>
      ) : null}

      {schedule && !locked ? (
        <Stack spacing={1}>
          <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.muted }}>
            Document checks R01–R07. These are not milestones. Both businesses sign after each one is passed or marked not applicable.
          </Typography>
          {catalogue.checks.map((check) => (
            <Box key={check.check_id} sx={{ py: 1, borderTop: `1px solid ${WINDOW.lineSoft}` }}>
              <Typography sx={{ fontSize: '0.875rem', color: WINDOW.text }}>{check.check_id} · {check.title}</Typography>
              <Typography sx={{ fontSize: '0.75rem', color: WINDOW.faint }}>{check.evidence}</Typography>
              <Typography sx={{ fontSize: '0.75rem', color: WINDOW.amber }}>{check.status.replace('_', ' ')}</Typography>
              {canAct ? (
                <Stack direction="row" gap={1} sx={{ mt: 0.75 }}>
                  <Button size="small" disabled={busy} onClick={() => { void run(() => setTradeCatalogueCheck(token!, tradeId, { check_id: check.check_id as 'R01', status: 'passed' })); }} sx={{ color: WINDOW.text }}>
                    Pass
                  </Button>
                  <Button size="small" disabled={busy} onClick={() => { void run(() => setTradeCatalogueCheck(token!, tradeId, { check_id: check.check_id as 'R01', status: 'not_applicable' })); }} sx={{ color: WINDOW.text }}>
                    Not applicable
                  </Button>
                </Stack>
              ) : null}
            </Box>
          ))}
          {canAct && !signedByYou ? (
            <Button variant="contained" disabled={busy} onClick={() => { void run(() => signTradeCatalogue(token!, tradeId)); }} sx={{ alignSelf: 'flex-start', minHeight: 40 }}>
              Sign this schedule version
            </Button>
          ) : null}
        </Stack>
      ) : null}

      {[...groups.entries()].map(([module, gates]) => {
        const title = catalogue.modules.find((item) => item.id === module)?.title ?? module;
        return (
          <Box key={module}>
            <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600, color: WINDOW.heldText }}>{module} · {title}</Typography>
            {gates.map((gate) => (
              <GateRow
                key={gate.id}
                gate={gate}
                busy={busy}
                canAct={canAct && locked && !gate.frozen}
                onResult={(result) => { void run(() => recordCatalogueGateResult(token!, tradeId, gate.id, { result })); }}
                onObjection={(note) => { void run(() => openCatalogueObjection(token!, tradeId, gate.id, note)); }}
                onDirection={(direction, cents) => {
                  void run(() => recordCatalogueDirection(token!, tradeId, gate.id, { direction, usd_cents: cents }));
                }}
                onFile={(file) => {
                  void run(async () => {
                    const stored = await storeEvidence(token!, tradeId, file);
                    await attachCatalogueEvidence(token!, tradeId, gate.id, stored.id);
                    if (!stored.stored) {
                      setError('Document storage is not configured, so the file name was recorded and the hash is absent.');
                    }
                  });
                }}
              />
            ))}
          </Box>
        );
      })}
    </Box>
  );
}

function LegFields({
  title,
  leg,
  onChange,
}: {
  title: string;
  leg: ServerCatalogueLeg;
  onChange: (leg: ServerCatalogueLeg) => void;
}) {
  const set = (patch: Partial<ServerCatalogueLeg>) => onChange({ ...leg, ...patch });
  return (
    <Stack spacing={1}>
      <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.muted }}>{title}</Typography>
      <TextField size="small" label="Goods" value={leg.goods} onChange={(event) => set({ goods: event.target.value })} sx={fieldSx} />
      <TextField size="small" label="Price in cents" value={leg.usd_cents} onChange={(event) => set({ usd_cents: event.target.value })} sx={fieldSx} />
      <TextField size="small" label="Quantity" value={leg.quantity} onChange={(event) => set({ quantity: event.target.value })} sx={fieldSx} />
      <TextField size="small" label="Incoterm" value={leg.incoterm} onChange={(event) => set({ incoterm: event.target.value })} sx={fieldSx} />
      <TextField size="small" label="Load port" value={leg.load_port} onChange={(event) => set({ load_port: event.target.value })} sx={fieldSx} />
      <TextField size="small" label="Discharge port" value={leg.discharge_port} onChange={(event) => set({ discharge_port: event.target.value })} sx={fieldSx} />
    </Stack>
  );
}

function GateRow({
  gate,
  busy,
  canAct,
  onResult,
  onObjection,
  onDirection,
  onFile,
}: {
  gate: ServerCatalogueGate;
  busy: boolean;
  canAct: boolean;
  onResult: (result: 'pass' | 'fail' | 'adjust') => void;
  onObjection: (note: string) => void;
  onDirection: (direction: 'release' | 'partial' | 'hold' | 'refund', usdCents: string) => void;
  onFile: (file: File) => void;
}) {
  const [note, setNote] = useState('');
  const [direction, setDirection] = useState<'release' | 'partial' | 'hold' | 'refund'>('hold');
  const [cents, setCents] = useState('0');
  return (
    <Box sx={{ py: 1.25, borderTop: `1px solid ${WINDOW.lineSoft}` }}>
      <Typography sx={{ fontSize: '0.875rem', color: WINDOW.text }}>
        {gate.catalogue_id} · {gate.title}
        {gate.optional ? ' · conditional' : ''}
        {gate.leg === 2 ? ' · leg 2' : ''}
      </Typography>
      <Typography sx={{ fontSize: '0.75rem', color: WINDOW.faint }}>
        {gate.result}
        {gate.frozen ? ' · kept from the signed schedule' : ''}
        {gate.objection_note ? ` · objection: ${gate.objection_note}` : ''}
        {gate.arbiter_direction ? ` · arbiter ${gate.arbiter_direction} · ${gate.usd_cents} cents` : ''}
      </Typography>
      <Typography sx={{ fontSize: '0.75rem', color: WINDOW.amber }}>{gate.record_notice}</Typography>
      {gate.document_id ? (
        <Typography sx={{ fontSize: '0.75rem', color: WINDOW.muted }}>
          {gate.evidence_sha256 ? `File hash ${gate.evidence_sha256.slice(0, 16)}` : 'The file hash is absent.'}
        </Typography>
      ) : null}
      {canAct ? (
        <Stack spacing={1} sx={{ mt: 1 }}>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button size="small" disabled={busy || gate.result !== 'open'} onClick={() => onResult('pass')} sx={{ color: WINDOW.text }}>Pass</Button>
            <Button size="small" disabled={busy || gate.result !== 'open'} onClick={() => onResult('fail')} sx={{ color: WINDOW.text }}>Fail</Button>
            <Button size="small" disabled={busy || gate.result !== 'open'} onClick={() => onResult('adjust')} sx={{ color: WINDOW.text }}>Adjust</Button>
            <Button size="small" component="label" disabled={busy} sx={{ color: WINDOW.text }}>
              Attach evidence
              <input
                hidden
                type="file"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onFile(file);
                  event.target.value = '';
                }}
              />
            </Button>
          </Stack>
          {gate.objection_note ? null : (
            <Stack direction="row" gap={1}>
              <TextField size="small" label="One objection" value={note} onChange={(event) => setNote(event.target.value)} sx={{ ...fieldSx, flex: 1 }} />
              <Button size="small" disabled={busy || note.trim().length === 0} onClick={() => onObjection(note.trim())} sx={{ color: WINDOW.text }}>
                Object
              </Button>
            </Stack>
          )}
          {gate.arbiter_direction ? null : (
            <Stack direction="row" gap={1} flexWrap="wrap">
              <TextField select size="small" label="Arbiter direction" value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)} sx={{ ...fieldSx, minWidth: 140 }}>
                <MenuItem value="release">Release record</MenuItem>
                <MenuItem value="partial">Partial record</MenuItem>
                <MenuItem value="hold">Hold record</MenuItem>
                <MenuItem value="refund">Refund record</MenuItem>
              </TextField>
              <TextField size="small" label="Recorded cents" value={cents} onChange={(event) => setCents(event.target.value)} sx={{ ...fieldSx, width: 140 }} />
              <Button size="small" disabled={busy} onClick={() => onDirection(direction, cents)} sx={{ color: WINDOW.text }}>
                Record direction
              </Button>
            </Stack>
          )}
        </Stack>
      ) : null}
    </Box>
  );
}
