import { SAMPLE_DOCUMENT_IDS, SEED_TRADES } from './fixtures';
import { deleteTradeFile, getTradeFile, putTradeFile } from './files';
import { isTradeRecord, withEscrowDefaults, type TradeRecord } from './model';
import { sampleBillOfLadingBlob, sampleInvoicePdfBytes } from './sample-files';

const STORAGE_KEY = 'rheza.trade-review.v2';
const LEGACY_KEY = 'rheza.trade-review.v1';

type StoredTrades = {
  version: 1 | 2;
  trades: TradeRecord[];
};

export function createId(): string {
  return crypto.randomUUID();
}

export async function loadTrades(): Promise<TradeRecord[]> {
  const stored = readStored();
  let trades = stored ?? SEED_TRADES.map((trade) => structuredClone(trade));
  const discussion = SEED_TRADES.find((trade) => trade.id === 'trade-discussion');
  const missingDiscussion = discussion != null && !trades.some((trade) => trade.id === discussion.id);
  if (missingDiscussion && discussion) {
    trades = [...trades, structuredClone(discussion)];
  }
  try {
    await ensureSampleFiles(trades);
    if (!stored || missingDiscussion) {
      trades = await stampSampleSizes(trades);
      writeStored(trades);
    }
  } catch {
    if (!stored || missingDiscussion) {
      writeStored(trades);
    }
  }
  const repaired = repairSamples(trades);
  if (repaired.changed) {
    writeStored(repaired.trades);
  }
  return repaired.trades;
}

const SAMPLE_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Restores sample deadlines and the sample guest when an older browser copy omitted them. */
function repairSamples(trades: TradeRecord[]): { trades: TradeRecord[]; changed: boolean } {
  let changed = false;
  const next = trades.map((trade) => {
    const seed = SEED_TRADES.find((item) => item.id === trade.id);
    if (!seed) {
      return trade;
    }
    let current = trade;
    if (!SAMPLE_DAY.test(current.fundingDeadline) || !SAMPLE_DAY.test(current.performanceDeadline)) {
      changed = true;
      current = {
        ...current,
        fundingDeadline: SAMPLE_DAY.test(current.fundingDeadline) ? current.fundingDeadline : seed.fundingDeadline,
        performanceDeadline: SAMPLE_DAY.test(current.performanceDeadline) ? current.performanceDeadline : seed.performanceDeadline,
      };
    }
    if (current.participants.length === 0 && seed.participants.length > 0) {
      changed = true;
      current = { ...current, participants: structuredClone(seed.participants) };
    }
    return current;
  });
  return { trades: next, changed };
}

export function saveTrades(trades: TradeRecord[]): void {
  writeStored(trades);
}

/** Adds RH-24091 when that trade is not already stored. Leaves every other trade in place. */
export async function insertSampleTrade(trades: TradeRecord[]): Promise<TradeRecord[]> {
  if (trades.some((trade) => trade.id === 'trade-cocoa' || trade.reference === 'RH-24091')) {
    return trades;
  }
  const sample = SEED_TRADES.find((trade) => trade.id === 'trade-cocoa');
  if (!sample) {
    return trades;
  }
  const next = [...trades, structuredClone(sample)];
  try {
    await ensureSampleFiles(next);
    const stamped = await stampSampleSizes(next);
    writeStored(stamped);
    return stamped;
  } catch {
    writeStored(next);
    return next;
  }
}

async function ensureSampleFiles(trades: TradeRecord[]): Promise<void> {
  const present = new Set(trades.flatMap((trade) => trade.documents.map((document) => document.id)));
  for (const id of SAMPLE_DOCUMENT_IDS) {
    if (!present.has(id)) {
      continue;
    }
    const existing = await getTradeFile(id);
    if (existing) {
      continue;
    }
    const blob = await sampleBlob(id);
    await putTradeFile(id, blob);
  }
}

async function stampSampleSizes(trades: TradeRecord[]): Promise<TradeRecord[]> {
  const sizes = new Map<string, number>();
  for (const id of SAMPLE_DOCUMENT_IDS) {
    const blob = await getTradeFile(id);
    if (blob) {
      sizes.set(id, blob.size);
    }
  }
  return trades.map((trade) => ({
    ...trade,
    documents: trade.documents.map((document) =>
      sizes.has(document.id) ? { ...document, sizeBytes: sizes.get(document.id) ?? document.sizeBytes } : document,
    ),
  }));
}

async function sampleBlob(id: (typeof SAMPLE_DOCUMENT_IDS)[number]): Promise<Blob> {
  if (id === 'doc-bol-cocoa') {
    return sampleBillOfLadingBlob();
  }
  const title = id === 'doc-invoice-textiles' ? 'Invoice RH-24102' : 'Invoice RH-24091';
  const bytes = sampleInvoicePdfBytes(title);
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return new Blob([copy], { type: 'application/pdf' });
}

export async function removeStoredFile(id: string): Promise<void> {
  await deleteTradeFile(id);
}

function readStored(): TradeRecord[] | null {
  const current = readKey(STORAGE_KEY);
  if (current) {
    return current;
  }
  const legacy = readKey(LEGACY_KEY);
  if (!legacy) {
    return null;
  }
  writeStored(legacy);
  return legacy;
}

function readKey(key: string): TradeRecord[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredTrades>;
    if ((parsed.version !== 1 && parsed.version !== 2) || !Array.isArray(parsed.trades)) {
      return null;
    }
    const trades = parsed.trades.filter(isTradeRecord).map(withEscrowDefaults);
    return trades.length > 0 ? trades : null;
  } catch {
    return null;
  }
}

function writeStored(trades: TradeRecord[]): void {
  const payload: StoredTrades = { version: 2, trades };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    throw new Error('This browser could not save the trade.');
  }
}
