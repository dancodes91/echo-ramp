'use client';

import BusinessIcon from '@mui/icons-material/Business';
import CloseIcon from '@mui/icons-material/Close';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import PersonIcon from '@mui/icons-material/Person';
import SearchIcon from '@mui/icons-material/Search';
import {
  Avatar,
  Box,
  Chip,
  IconButton,
  InputAdornment,
  Popover,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';

const STORAGE_KEY = 'accountSelectorTooltipShown';

export function AccountSelector() {
  const { accounts, activeAccount, switchAccount } = usePlatform();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [tooltipAnchor, setTooltipAnchor] = useState<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  const showSearch = accounts.length > 5;
  const open = Boolean(anchorEl);

  useEffect(() => {
    if (accounts.length <= 1) {
      return;
    }
    let shown = localStorage.getItem(STORAGE_KEY);
    if (!shown) {
      localStorage.setItem(STORAGE_KEY, 'true');
      shown = 'true';
    }
    if (shown !== 'true') {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setTooltipAnchor(triggerRef.current);
    }, 500);
    return () => window.clearTimeout(timeoutId);
  }, [accounts.length]);

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return accounts;
    }
    return accounts.filter((account) => account.display_name.toLowerCase().includes(query));
  }, [accounts, searchQuery]);

  if (accounts.length <= 1 || !activeAccount) {
    return null;
  }

  const isBusiness = activeAccount.type.toLowerCase() === 'business';

  return (
    <>
      <Box
        ref={triggerRef}
        onClick={(event) => setAnchorEl(event.currentTarget)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 1.25,
          py: 0.75,
          borderRadius: '9999px',
          bgcolor: 'background.paperElevation',
          cursor: 'pointer',
          '&:hover': { bgcolor: 'background.paperElevationHigher', outline: '1px solid', outlineColor: 'divider' },
        }}
      >
        <Avatar sx={{ width: 32, height: 32, bgcolor: 'background.paper' }}>
          {isBusiness ? <BusinessIcon fontSize="small" /> : <PersonIcon fontSize="small" />}
        </Avatar>
        <Typography sx={{ fontSize: '0.75rem', fontWeight: 700, letterSpacing: 0.4, maxWidth: 160 }} noWrap>
          {activeAccount.display_name.toUpperCase()}
        </Typography>
        {activeAccount.status !== 'active' ? (
          <Chip size="small" label="Rheza financial eligibility unavailable" sx={{ height: 20, fontSize: '0.65rem' }} />
        ) : null}
        <KeyboardArrowDownIcon fontSize="small" />
      </Box>
      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={() => {
          setAnchorEl(null);
          setSearchQuery('');
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: 1, width: 280, p: 1, borderRadius: 2, border: '1px solid', borderColor: 'divider' } } }}
      >
        {showSearch ? (
          <TextField
            size="small"
            placeholder="Search accounts"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            fullWidth
            autoFocus
            sx={{ mb: 1 }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
        ) : null}
        <Stack spacing={0.5}>
          {filtered.map((account) => {
            const business = account.type.toLowerCase() === 'business';
            const selected = account.account_id === activeAccount.account_id;
            return (
              <Box
                key={account.account_id}
                onClick={() => {
                  void switchAccount(account.account_id);
                  setAnchorEl(null);
                }}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  px: 1.25,
                  py: 1,
                  borderRadius: '9999px',
                  cursor: 'pointer',
                  bgcolor: selected ? 'background.paperElevation' : 'transparent',
                  '&:hover': { bgcolor: 'background.paperElevation' },
                }}
              >
                {business ? (
                  <BusinessIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                ) : (
                  <PersonIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                )}
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }} noWrap>
                  {account.display_name.toUpperCase()}
                </Typography>
                {account.status !== 'active' ? (
                  <Chip size="small" label="Eligibility unavailable" sx={{ height: 18, fontSize: '0.65rem', ml: 'auto' }} />
                ) : null}
              </Box>
            );
          })}
          {filtered.length === 0 ? (
            <Typography color="text.secondary" sx={{ px: 1.5, py: 1, fontSize: '0.85rem' }}>
              No accounts found
            </Typography>
          ) : null}
        </Stack>
      </Popover>
      <Popover
        open={Boolean(tooltipAnchor)}
        anchorEl={tooltipAnchor}
        onClose={() => {
          setTooltipAnchor(null);
          localStorage.setItem(STORAGE_KEY, 'false');
        }}
        anchorOrigin={{ vertical: 'center', horizontal: 'right' }}
        transformOrigin={{ vertical: 'center', horizontal: 'left' }}
        slotProps={{ paper: { sx: { ml: 1.5, p: 2, width: 260, borderRadius: 2 } } }}
      >
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
          <Typography sx={{ fontWeight: 700, mb: 0.5 }}>Find all your accounts here</Typography>
          <IconButton
            size="small"
            onClick={() => {
              setTooltipAnchor(null);
              localStorage.setItem(STORAGE_KEY, 'false');
            }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
          Use the account switcher to access all your accounts and spaces in one place.
        </Typography>
      </Popover>
    </>
  );
}
