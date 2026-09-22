'use client';

import { Box, Card, CardContent, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export function CatalogCard({
  preview,
  title,
  body,
  meta,
  action,
}: {
  preview?: ReactNode;
  title: string;
  body?: string;
  meta?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack spacing={1.5}>
          {preview ? (
            <Box
              sx={{
                height: 88,
                borderRadius: 1,
                bgcolor: 'background.paperElevation',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {preview}
            </Box>
          ) : null}
          <Box>
            <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
            {body ? (
              <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: '0.85rem', lineHeight: 1.5 }}>
                {body}
              </Typography>
            ) : null}
          </Box>
          {meta || action ? (
            <Stack
              direction="row"
              spacing={1}
              justifyContent="space-between"
              alignItems="center"
              flexWrap="wrap"
              useFlexGap
            >
              <Box sx={{ minWidth: 0 }}>{meta}</Box>
              {action}
            </Stack>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}
