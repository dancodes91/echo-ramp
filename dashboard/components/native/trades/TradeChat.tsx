'use client';

import { Box, Button, Stack, Typography } from '@mui/material';
import { Paperclip, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { dayKey, formatDay, formatWhen } from '@/lib/trades/display';
import { WINDOW } from '@/lib/trades/window';
import {
  authorDisplayName,
  type ChatMessage,
  type FileMessage,
  type TextMessage,
  type TradeView,
} from '@/lib/trades/model';

type Spoke = TextMessage | FileMessage;

type ThreadRow =
  | { type: 'date'; key: string; label: string }
  | { type: 'system'; message: ChatMessage & { kind: 'system' } }
  | { type: 'group'; key: string; author: string; messages: Spoke[] };

function threadRows(messages: ChatMessage[]): ThreadRow[] {
  const rows: ThreadRow[] = [];
  let lastDay = '';
  let group: Extract<ThreadRow, { type: 'group' }> | null = null;

  const flush = () => {
    if (group) {
      rows.push(group);
      group = null;
    }
  };

  messages.forEach((message, index) => {
    const day = dayKey(message.at);
    if (day !== lastDay) {
      flush();
      rows.push({ type: 'date', key: `day-${day}-${index}`, label: formatDay(message.at) });
      lastDay = day;
    }
    if (message.kind === 'system') {
      flush();
      rows.push({ type: 'system', message });
      return;
    }
    const speaker = message.participantId ? `guest:${message.participantId}` : message.author;
    if (!group || group.author !== speaker) {
      flush();
      group = { type: 'group', key: message.id, author: speaker, messages: [message] };
      return;
    }
    group.messages.push(message);
  });
  flush();
  return rows;
}

export function TradeChat({
  view,
  onSend,
  onAttach,
  onOpenDocument,
  appearance = 'app',
  canAttach = true,
  viewingParticipantId = null,
}: {
  view: TradeView;
  onSend: (body: string) => boolean | Promise<boolean>;
  onAttach: (files: File[]) => void;
  onOpenDocument: (documentId: string) => void;
  appearance?: 'app' | 'window';
  canAttach?: boolean;
  viewingParticipantId?: string | null;
}) {
  const [draft, setDraft] = useState('');
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const rows = threadRows(view.messages);
  const windowed = appearance === 'window';

  useEffect(() => {
    stickRef.current = true;
  }, [view.id, view.viewingAs]);

  useEffect(() => {
    if (!stickRef.current) {
      return;
    }
    const scroller = scrollerRef.current;
    if (scroller) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }, [view.messages, view.viewingAs]);

  const send = () => {
    if (draft.trim() === '') {
      return;
    }
    void Promise.resolve(onSend(draft)).then((sent) => {
      if (sent) {
        setDraft('');
      }
    });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
      <Box
        ref={scrollerRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          stickRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        }}
        sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, py: 2 }}
      >
        {rows.length === 0 ? (
          <Typography sx={{ color: windowed ? WINDOW.muted : 'text.secondary' }}>
            {windowed
              ? 'The thread is open. Write the first note. Nothing is paid from this window.'
              : 'No messages yet. Write the first note on this trade.'}
          </Typography>
        ) : (
          <Stack spacing={1.5}>
            {rows.map((row) => {
              if (row.type === 'date') {
                return (
                  <Typography key={row.key} variant="caption" textAlign="center" sx={{ color: windowed ? WINDOW.faint : 'text.secondary' }}>
                    {row.label}
                  </Typography>
                );
              }
              if (row.type === 'system') {
                return (
                  <Stack key={row.message.id} direction="row" spacing={1.5} alignItems="flex-start">
                    <Box sx={{ width: 8, alignSelf: 'stretch', borderLeft: '2px solid', borderColor: 'divider' }} />
                    <Box>
                      <Typography variant="caption" sx={{ color: windowed ? WINDOW.faint : 'text.secondary' }}>
                        {row.message.body}
                      </Typography>
                      <Typography variant="caption" sx={{ display: 'block', color: windowed ? WINDOW.faint : 'text.secondary' }}>
                        {formatWhen(row.message.at)}
                      </Typography>
                    </Box>
                  </Stack>
                );
              }
              const guestId = row.messages[0]?.participantId ?? null;
              const mine = guestId
                ? guestId === viewingParticipantId
                : !viewingParticipantId && row.author === view.viewingAs;
              const guestName = guestId ? view.participants.find((person) => person.id === guestId)?.name : null;
              const name = guestName
                ?? (row.author === 'importer' || row.author === 'exporter'
                  ? authorDisplayName(view, view.viewingAs, row.author)
                  : 'Guest');
              const last = row.messages[row.messages.length - 1];
              return (
                <Stack key={row.key} alignItems={mine ? 'flex-end' : 'flex-start'} spacing={0.5}>
                  {mine ? null : (
                    <Typography variant="caption" sx={{ color: windowed ? WINDOW.faint : 'text.secondary' }}>
                      {name}
                    </Typography>
                  )}
                  {row.messages.map((message) => (
                    <Box
                      key={message.id}
                      sx={{
                        maxWidth: '88%',
                        px: 1.5,
                        py: 1,
                        borderRadius: '8px',
                        bgcolor: windowed ? (mine ? WINDOW.held : WINDOW.lineSoft) : mine ? 'primary.main' : 'background.paperElevation',
                        color: windowed ? WINDOW.text : mine ? 'primary.contrastText' : 'text.primary',
                      }}
                    >
                      {message.kind === 'text' ? (
                        <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.95rem' }}>
                          {message.body}
                        </Typography>
                      ) : (
                        <FileChip
                          message={message}
                          removed={!view.documents.some((document) => document.id === message.documentId)}
                          onOpen={() => onOpenDocument(message.documentId)}
                        />
                      )}
                    </Box>
                  ))}
                  {last ? (
                    <Typography variant="caption" sx={{ color: windowed ? WINDOW.faint : 'text.secondary' }}>
                      {formatWhen(last.at)}
                    </Typography>
                  ) : null}
                </Stack>
              );
            })}
          </Stack>
        )}
      </Box>
      <Stack
        direction="row"
        spacing={1}
        alignItems="flex-end"
        sx={{ p: 1.5, borderTop: '1px solid', borderColor: windowed ? WINDOW.line : 'divider' }}
      >
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            const list = event.target.files;
            if (list && list.length > 0) {
              onAttach(Array.from(list));
            }
            event.target.value = '';
          }}
        />
        {canAttach ? (
          <Button
            variant="outlined"
            aria-label="Add a file"
            onClick={() => fileRef.current?.click()}
            sx={{ minWidth: 40, width: 40, px: 0 }}
          >
            <Paperclip size={18} strokeWidth={1.5} />
          </Button>
        ) : null}
        <Box
          component="textarea"
          value={draft}
          aria-label="Message"
          placeholder="Message the trade"
          rows={1}
          onChange={(event) => {
            setDraft(event.target.value);
            const field = event.currentTarget;
            field.style.height = 'auto';
            field.style.height = `${Math.min(field.scrollHeight, 120)}px`;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
          sx={{
            flex: 1,
            resize: 'none',
            border: '1px solid',
            borderColor: windowed ? WINDOW.line : 'divider',
            borderRadius: '8px',
            bgcolor: windowed ? WINDOW.canvas : 'background.default',
            color: windowed ? WINDOW.text : 'text.primary',
            font: 'inherit',
            fontSize: '0.95rem',
            px: 1.5,
            py: 1,
            minHeight: 40,
            maxHeight: 120,
            overflowY: 'auto',
            '&:focus': { outline: '2px solid', outlineColor: 'secondary.main', outlineOffset: 2 },
          }}
        />
        <Button
          variant="contained"
          aria-label="Send"
          onClick={send}
          disabled={draft.trim() === ''}
          sx={{ minWidth: 40, width: 40, px: 0 }}
        >
          <Send size={18} strokeWidth={1.5} />
        </Button>
      </Stack>
    </Box>
  );
}

function FileChip({
  message,
  removed,
  onOpen,
}: {
  message: FileMessage;
  removed: boolean;
  onOpen: () => void;
}) {
  if (removed) {
    return <Typography sx={{ fontSize: '0.9rem' }}>File removed</Typography>;
  }
  return (
    <Button
      size="small"
      variant="outlined"
      onClick={onOpen}
      sx={{
        color: 'inherit',
        borderColor: 'currentColor',
        textTransform: 'none',
        justifyContent: 'flex-start',
        maxWidth: '100%',
      }}
    >
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {message.name}
      </Box>
    </Button>
  );
}
