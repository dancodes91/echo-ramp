'use client';

import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useRef, useState } from 'react';

import { formatWhen } from '@/lib/trades/display';
import { WINDOW } from '@/lib/trades/window';
import {
  authorDisplayName,
  DOCUMENT_KIND_LABEL,
  DOCUMENT_KINDS,
  formatFileSize,
  isPreviewable,
  type DocumentKind,
  type TradeDocument,
  type TradeView,
} from '@/lib/trades/model';

export function DocumentFolder({
  view,
  onAdd,
  onOpen,
  onDownload,
  onRemove,
  appearance = 'app',
  canAttach = true,
  allowRemove = true,
}: {
  view: TradeView;
  onAdd: (files: File[]) => void;
  onOpen: (document: TradeDocument) => void;
  onDownload: (document: TradeDocument) => void;
  onRemove: (documentId: string) => void;
  appearance?: 'app' | 'window';
  canAttach?: boolean;
  allowRemove?: boolean;
}) {
  const [kind, setKind] = useState<DocumentKind | 'all'>('all');
  const [over, setOver] = useState(false);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const visible =
    kind === 'all' ? view.documents : view.documents.filter((document) => document.kind === kind);
  const pending = view.documents.find((document) => document.id === removeId) ?? null;
  const windowed = appearance === 'window';

  return (
    <Box
      component="section"
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (!canAttach) {
          return;
        }
        const files = Array.from(event.dataTransfer.files);
        if (files.length > 0) {
          onAdd(files);
        }
      }}
      sx={{
        p: windowed ? 0 : 1.5,
        borderRadius: '8px',
        border: windowed ? 0 : '1px solid',
        borderColor: over ? 'primary.main' : 'divider',
        bgcolor: windowed ? 'transparent' : 'background.paper',
        color: windowed ? WINDOW.text : 'inherit',
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
        <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600, color: windowed ? WINDOW.text : 'text.primary' }}>
          {windowed ? 'Shared folder' : 'Documents'}
        </Typography>
        {canAttach ? (
          <Button size="small" variant="text" onClick={() => fileRef.current?.click()} sx={{ minHeight: 28, px: 1, color: windowed ? WINDOW.heldText : undefined }}>
            {windowed ? 'Add evidence' : 'Add'}
          </Button>
        ) : null}
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            const list = event.target.files;
            if (list && list.length > 0) {
              onAdd(Array.from(list));
            }
            event.target.value = '';
          }}
        />
      </Stack>
      <Typography sx={{ display: 'block', mb: 1, fontSize: '0.75rem', color: windowed ? WINDOW.faint : 'text.secondary' }}>
        Shared with both parties. Drop files here to add more. This does not move funds.
      </Typography>
      <TextField
        select
        size="small"
        label="Kind"
        value={kind}
        onChange={(event) => setKind(event.target.value as DocumentKind | 'all')}
        sx={{ mb: 0.5, maxWidth: 220 }}
      >
        <MenuItem value="all">All kinds</MenuItem>
        {DOCUMENT_KINDS.map((item) => (
          <MenuItem key={item} value={item}>
            {DOCUMENT_KIND_LABEL[item]}
          </MenuItem>
        ))}
      </TextField>
      {visible.length === 0 ? (
        <Typography variant="body2" sx={{ color: windowed ? WINDOW.faint : 'text.secondary' }}>
          {kind === 'all' ? 'No documents yet.' : 'No files of this kind.'}
        </Typography>
      ) : (
        visible.map((document) => {
          const preview = isPreviewable(document.mediaType);
          return (
            <Box
              key={document.id}
              sx={{
                py: 1,
                borderTop: '1px solid',
                borderColor: windowed ? WINDOW.lineSoft : 'divider',
              }}
            >
              <Typography sx={{ fontSize: '0.8125rem', fontWeight: 500, overflowWrap: 'anywhere', color: windowed ? WINDOW.text : 'text.primary' }}>
                {document.name}
              </Typography>
              <Typography sx={{ fontSize: '0.75rem', color: windowed ? WINDOW.faint : 'text.secondary' }}>
                {DOCUMENT_KIND_LABEL[document.kind]} · {formatFileSize(document.sizeBytes)} ·{' '}
                {(document.addedByParticipantId
                  ? view.participants.find((person) => person.id === document.addedByParticipantId)?.name ?? 'Guest'
                  : authorDisplayName(view, view.viewingAs, document.addedBy))} · {formatWhen(document.addedAt)}
              </Typography>
              <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }}>
                {preview ? (
                  <Button size="small" variant="text" onClick={() => onOpen(document)} sx={{ minHeight: 32 }}>
                    Open
                  </Button>
                ) : null}
                <Button size="small" variant="text" onClick={() => onDownload(document)} sx={{ minHeight: 32 }}>
                  Download
                </Button>
                {allowRemove && !document.addedByParticipantId && document.addedBy === view.viewingAs ? (
                  <Button
                    size="small"
                    variant="text"
                    color="inherit"
                    onClick={() => setRemoveId(document.id)}
                    sx={{ minHeight: 32 }}
                  >
                    Remove
                  </Button>
                ) : null}
              </Stack>
            </Box>
          );
        })
      )}
      <Dialog open={pending != null} onClose={() => setRemoveId(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Remove this file?</DialogTitle>
        <DialogContent>
          <Typography color="text.secondary">
            {pending ? `${pending.name} leaves the shared folder.` : ''}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="outlined" onClick={() => setRemoveId(null)}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              if (pending) {
                onRemove(pending.id);
              }
              setRemoveId(null);
            }}
          >
            Remove
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
