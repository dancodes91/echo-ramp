'use client';

import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { Box, IconButton, Stack, Typography } from '@mui/material';

import { copyText } from '@/lib/platformApi';

export function CopyField({
  label,
  value,
  mono = true,
  onCopied,
}: {
  label?: string;
  value: string;
  mono?: boolean;
  onCopied?: () => void;
}) {
  return (
    <Box>
      {label ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.75rem', mb: 0.75, fontWeight: 600 }}>
          {label}
        </Typography>
      ) : null}
      <Stack
        direction="row"
        alignItems="center"
        spacing={1}
        sx={{
          px: 2,
          py: 1.25,
          borderRadius: 2,
          bgcolor: 'background.paperElevation',
          border: '1px solid',
          borderColor: 'divider',
        }}
      >
        <Typography
          sx={{
            flex: 1,
            minWidth: 0,
            fontFamily: mono ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : 'inherit',
            fontSize: '0.8rem',
            wordBreak: 'break-all',
          }}
        >
          {value}
        </Typography>
        <IconButton
          size="small"
          aria-label={label ? `Copy ${label}` : 'Copy'}
          onClick={() => {
            void copyText(value).then(() => onCopied?.());
          }}
        >
          <ContentCopyIcon fontSize="small" />
        </IconButton>
      </Stack>
    </Box>
  );
}
