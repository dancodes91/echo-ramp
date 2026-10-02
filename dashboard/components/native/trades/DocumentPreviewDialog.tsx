'use client';

import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { useEffect, useState } from 'react';

import { isPreviewable, type TradeDocument } from '@/lib/trades/model';

export function DocumentPreviewDialog({
  document,
  load,
  onClose,
}: {
  document: TradeDocument | null;
  load: (id: string) => Promise<Blob | null>;
  onClose: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!document) {
      setUrl(null);
      setMissing(false);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setUrl(null);
    setMissing(false);
    void load(document.id)
      .then((blob) => {
        if (cancelled) {
          return;
        }
        if (!blob) {
          setMissing(true);
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setMissing(true);
        }
      });
    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [document, load]);

  const preview = document != null && isPreviewable(document.mediaType);

  return (
    <Dialog open={document != null} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{document?.name ?? 'Document'}</DialogTitle>
      <DialogContent>
        {missing ? <Typography color="text.secondary">This file is not in this browser.</Typography> : null}
        {preview && url && document?.mediaType === 'application/pdf' ? (
          <Box component="iframe" title={document.name} src={url} sx={{ width: '100%', height: 480, border: 0 }} />
        ) : null}
        {preview && url && document && document.mediaType.startsWith('image/') ? (
          <Box
            component="img"
            alt={document.name}
            src={url}
            sx={{ width: '100%', height: 'auto', borderRadius: '8px' }}
          />
        ) : null}
        {!preview && document ? (
          <Typography color="text.secondary">This file can be downloaded.</Typography>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        {url && document ? (
          <Button variant="outlined" component="a" href={url} download={document.name}>
            Download
          </Button>
        ) : null}
        <Button variant="contained" onClick={onClose}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
