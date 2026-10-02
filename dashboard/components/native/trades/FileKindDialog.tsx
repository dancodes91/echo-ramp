'use client';

import {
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
import { useEffect, useState } from 'react';

import {
  DOCUMENT_KIND_LABEL,
  DOCUMENT_KINDS,
  guessDocumentKind,
  type DocumentKind,
} from '@/lib/trades/model';

export function FileKindDialog({
  files,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  files: File[] | null;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (items: { file: File; kind: DocumentKind }[]) => void;
}) {
  const [kinds, setKinds] = useState<DocumentKind[]>([]);

  useEffect(() => {
    setKinds((files ?? []).map((file) => guessDocumentKind(file.name)));
  }, [files]);

  return (
    <Dialog open={files != null && files.length > 0} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>File these documents</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {(files ?? []).map((file, index) => (
            <Stack key={`${file.name}-${index}`} spacing={1}>
              <TextField label="File" value={file.name} fullWidth disabled />
              <TextField
                select
                label="Kind"
                value={kinds[index] ?? 'other'}
                onChange={(event) => {
                  const next = [...kinds];
                  next[index] = event.target.value as DocumentKind;
                  setKinds(next);
                }}
                fullWidth
              >
                {DOCUMENT_KINDS.map((kind) => (
                  <MenuItem key={kind} value={kind}>
                    {DOCUMENT_KIND_LABEL[kind]}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          ))}
          {error ? <Typography color="error">{error}</Typography> : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={busy}
          onClick={() => {
            if (!files) {
              return;
            }
            onConfirm(files.map((file, index) => ({ file, kind: kinds[index] ?? 'other' })));
          }}
        >
          Add to the trade
        </Button>
      </DialogActions>
    </Dialog>
  );
}
