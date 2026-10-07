'use client';

import { Alert, Box, Button, Drawer, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { PageSkeleton } from '@/components/system/QueryState';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { otherRole, formatUsdFromCents, projectTradeView, type TradeDocument } from '@/lib/trades/model';
import { useTradeStore } from '@/lib/trades/use-trades';

import { DocumentPreviewDialog } from './DocumentPreviewDialog';
import { FileKindDialog } from './FileKindDialog';
import { FinanceDrawer } from './FinanceDrawer';
import { TradeChat } from './TradeChat';
import { TradeDetails } from './TradeDetails';

export function TradeRoom({ tradeId }: { tradeId: string }) {
  const store = useTradeStore();
  const record = store.trades?.find((trade) => trade.id === tradeId) ?? null;
  const [seeingOther, setSeeingOther] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [filing, setFiling] = useState(false);
  const [preview, setPreview] = useState<TradeDocument | null>(null);
  const [signId, setSignId] = useState<string | null>(null);
  const [refundOpen, setRefundOpen] = useState(false);

  useEffect(() => {
    setSeeingOther(false);
    setFinanceOpen(false);
    setDetailsOpen(false);
    setSignId(null);
    setRefundOpen(false);
  }, [tradeId]);

  if (store.trades == null) {
    return store.error ? <Alert severity="error">{store.error}</Alert> : <PageSkeleton />;
  }

  if (!record) {
    return (
      <Stack spacing={2}>
        <Typography>This trade is not in this browser.</Typography>
        <Button component={Link} href="/platform/trades" variant="outlined">
          Back to trades
        </Button>
      </Stack>
    );
  }

  const viewingAs = seeingOther ? otherRole(record.yourRole) : record.yourRole;
  const view = projectTradeView(record, viewingAs);
  const signing = view.milestones.find((milestone) => milestone.id === signId) ?? null;

  const openDocument = (documentId: string) => {
    const document = view.documents.find((item) => item.id === documentId) ?? null;
    setPreview(document);
  };

  const download = async (document: TradeDocument) => {
    const blob = await store.getFile(document.id);
    if (!blob) {
      return;
    }
    const url = URL.createObjectURL(blob);
    const anchor = window.document.createElement('a');
    anchor.href = url;
    anchor.download = document.name;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const details = () => (
    <TradeDetails
      view={view}
      counterpartyName={record.counterpartyName}
      seeingOther={seeingOther}
      onSeeingOther={setSeeingOther}
      onSign={setSignId}
      onMarkFunded={() => store.recordFunded(record.id, viewingAs)}
      onMarkReleased={() => store.recordReleased(record.id)}
      onRecordRefund={() => setRefundOpen(true)}
      onAddFiles={(files) => {
        store.clearError();
        setPendingFiles(files);
      }}
      onOpenDocument={setPreview}
      onDownload={(document) => {
        void download(document);
      }}
      onRemove={(documentId) => {
        void store.removeFile(record.id, viewingAs, documentId);
      }}
    />
  );

  return (
    <Box
      sx={{
        height: { xs: 'calc(100dvh - 188px)', md: 'calc(100dvh - 128px)' },
        minHeight: 480,
        display: 'flex',
        minWidth: 0,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: '8px',
        overflow: 'hidden',
        bgcolor: 'background.paper',
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <Stack
          direction="row"
          alignItems="flex-start"
          justifyContent="space-between"
          gap={2}
          sx={{ px: { xs: 2, md: 3 }, py: 2, borderBottom: '1px solid', borderColor: 'divider' }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Button
              component={Link}
              href="/platform/trades"
              variant="text"
              size="small"
              sx={{ minHeight: 32, px: 0, mb: 0.5 }}
            >
              Trades
            </Button>
            <Typography variant="h4" sx={{ fontSize: { xs: '1.35rem', sm: '1.75rem' } }}>
              {view.reference}
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 0.5 }}>
              {view.goods}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1} sx={{ flexShrink: 0, pt: 3 }}>
            <Button
              size="small"
              variant="outlined"
              sx={{ display: { xs: 'inline-flex', md: 'none' } }}
              onClick={() => setDetailsOpen(true)}
            >
              Details
            </Button>
            <Button size="small" variant="contained" onClick={() => setFinanceOpen(true)}>
              Your finance
            </Button>
          </Stack>
        </Stack>
        {store.error ? (
          <Alert severity="error" onClose={store.clearError} sx={{ m: 2 }}>
            {store.error}
          </Alert>
        ) : null}
        <Box sx={{ flex: 1, minHeight: 0 }}>
          <TradeChat
            view={view}
            onSend={(body) => store.send(record.id, viewingAs, body)}
            onAttach={(files) => {
              store.clearError();
              setPendingFiles(files);
            }}
            onOpenDocument={openDocument}
          />
        </Box>
      </Box>

      <Box
        sx={{
          display: { xs: 'none', md: 'flex' },
          width: 340,
          flexShrink: 0,
          flexDirection: 'column',
          minHeight: 0,
          borderLeft: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.default',
          overflowY: 'auto',
        }}
      >
        {details()}
      </Box>

      <Drawer
        anchor="right"
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        slotProps={{
          paper: {
            sx: {
              width: { xs: '100%', sm: 380 },
              bgcolor: 'background.default',
            },
          },
        }}
      >
        <Stack direction="row" justifyContent="flex-end" sx={{ px: 1, pt: 1 }}>
          <Button variant="text" size="small" onClick={() => setDetailsOpen(false)}>
            Close
          </Button>
        </Stack>
        {details()}
      </Drawer>

      <FinanceDrawer
        open={financeOpen}
        view={view}
        onClose={() => setFinanceOpen(false)}
        onRequestBridge={(amountCents, tenorDays) =>
          store.requestImporterBridge(record.id, viewingAs, amountCents, tenorDays)
        }
        onRequestFactoring={(invoiceAmountCents, advanceAmountCents) =>
          store.requestExporterFactoring(record.id, viewingAs, invoiceAmountCents, advanceAmountCents)
        }
      />
      <FileKindDialog
        files={pendingFiles}
        busy={filing}
        error={store.error}
        onClose={() => {
          if (!filing) {
            setPendingFiles(null);
          }
        }}
        onConfirm={(items) => {
          setFiling(true);
          void store.shareFiles(record.id, viewingAs, items).then((ok) => {
            setFiling(false);
            if (ok) {
              setPendingFiles(null);
            }
          });
        }}
      />
      <DocumentPreviewDialog document={preview} load={store.getFile} onClose={() => setPreview(null)} />
      <ConfirmMoneyDialog
        open={signing != null}
        title="Sign this milestone"
        description="This records your agreement on this screen. It does not move money."
        confirmLabel="Sign"
        rows={
          signing
            ? [
                { label: 'Milestone', value: signing.title },
                { label: 'Trade', value: view.reference },
              ]
            : []
        }
        onClose={() => setSignId(null)}
        onConfirm={() => {
          if (signing) {
            store.sign(record.id, viewingAs, signing.id);
          }
          setSignId(null);
        }}
      />
      <ConfirmMoneyDialog
        open={refundOpen}
        title="Record a refund"
        description="This records the escrow as refunded on this screen. It does not move money, and it cannot be released afterwards."
        confirmLabel="Record refund"
        rows={[
          { label: 'Trade', value: view.reference },
          { label: 'Amount', value: `USD ${formatUsdFromCents(view.amountCents)}` },
        ]}
        onClose={() => setRefundOpen(false)}
        onConfirm={() => {
          store.recordRefunded(record.id);
          setRefundOpen(false);
        }}
      />
    </Box>
  );
}
