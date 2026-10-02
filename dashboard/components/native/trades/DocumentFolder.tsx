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
}: {
  view: TradeView;
  onAdd: (files: File[]) => void;
  onOpen: (document: TradeDocument) => void;
  onDownload: (document: TradeDocument) => void;
  onRemove: (documentId: string) => void;
}) {
  const [kind, setKind] = useState<DocumentKind | 'all'>('all');
  const [over, setOver] = useState(false);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const visible =
    kind === 'all' ? view.documents : view.documents.filter((document) => document.kind === kind);
  const pending = view.documents.find((document) => document.id === removeId) ?? null;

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
        const files = Array.from(event.dataTransfer.files);
        if (files.length > 0) {
          onAdd(files);
        }
      }}
      sx={{
        p: 1.5,
        borderRadius: '8px',
        border: '1px solid',
        borderColor: over ? 'primary.main' : 'divider',
        bgcolor: 'background.paper',
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
        <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600 }}>Documents</Typography>
        <Button size="small" variant="text" onClick={() => fileRef.current?.click()} sx={{ minHeight: 28, px: 1 }}>
          Add
        </Button>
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
      <Typography sx={{ display: 'block', mb: 1, fontSize: '0.75rem', color: 'text.secondary' }}>
        Shared with both parties. Drop files here to add more.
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
        <Typography variant="body2" color="text.secondary">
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
                borderColor: 'divider',
              }}
            >
              <Typography sx={{ fontSize: '0.8125rem', fontWeight: 500, overflowWrap: 'anywhere' }}>
                {document.name}
              </Typography>
              <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>
                {DOCUMENT_KIND_LABEL[document.kind]} · {formatFileSize(document.sizeBytes)} ·{' '}
                {authorDisplayName(view, view.viewingAs, document.addedBy)} · {formatWhen(document.addedAt)}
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
                {document.addedBy === view.viewingAs ? (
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
