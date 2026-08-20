'use client';

import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import {
  Box,
  Divider,
  Drawer,
  IconButton,
  Link as MuiLink,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import type { ReactNode } from 'react';
import { useState } from 'react';

import { copyText } from '@/lib/platformApi';

export function DetailSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      PaperProps={{ sx: { width: { xs: '100%', sm: 420 }, p: 0 } }}
    >
      <Box sx={{ p: 2.5, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Box>
          <Typography variant="h6">{title}</Typography>
          {subtitle ? (
            <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: '0.85rem' }}>
              {subtitle}
            </Typography>
          ) : null}
        </Box>
        <IconButton onClick={onClose} size="small" aria-label="Close">
          <CloseIcon />
        </IconButton>
      </Box>
      <Divider />
      <Box sx={{ p: 2.5, flex: 1, overflow: 'auto' }}>{children}</Box>
      {footer ? (
        <>
          <Divider />
          <Box sx={{ p: 2.5 }}>{footer}</Box>
        </>
      ) : null}
    </Drawer>
  );
}

export function DetailCopyRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 1 }}>
        <Box sx={{ minWidth: 0, pr: 1 }}>
          <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
            {label}
          </Typography>
          <Typography
            sx={{
              fontFamily: mono ? 'ui-monospace, monospace' : 'inherit',
              wordBreak: 'break-all',
            }}
          >
            {value}
          </Typography>
        </Box>
        <IconButton
          size="small"
          aria-label={`Copy ${label}`}
          onClick={() => {
            void copyText(value).then(() => setCopied(true));
          }}
        >
          <ContentCopyIcon fontSize="small" />
        </IconButton>
      </Stack>
      <Snackbar
        open={copied}
        autoHideDuration={1600}
        onClose={() => setCopied(false)}
        message="Copied"
      />
    </>
  );
}

export function DetailLinkRow({ label, href, text }: { label: string; href: string; text: string }) {
  return (
    <Stack sx={{ py: 1 }}>
      <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
        {label}
      </Typography>
      <MuiLink href={href} target="_blank" rel="noopener noreferrer" sx={{ wordBreak: 'break-all' }}>
        {text}
      </MuiLink>
    </Stack>
  );
}
