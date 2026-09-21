'use client';

import { Box } from '@mui/material';

import { chainIconShape, chainIconSrc, tokenIconSrc } from '@/lib/cryptoIcons';

type Size = number;

function FallbackGlyph({ label, size }: { label: string; size: Size }) {
  return (
    <Box
      aria-hidden
      sx={{
        width: size,
        height: size,
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'background.paperElevation',
        color: 'text.primary',
        fontWeight: 800,
        fontSize: Math.max(9, Math.round(size * 0.28)),
        letterSpacing: '-0.02em',
        flexShrink: 0,
      }}
    >
      {label.slice(0, 4)}
    </Box>
  );
}

function IconImg({
  src,
  alt,
  size,
}: {
  src: string;
  alt: string;
  size: Size;
}) {
  return (
    // Local public SVG/PNG — plain img avoids Next Image SVG restrictions.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      style={{ width: size, height: size, display: 'block', objectFit: 'contain' }}
    />
  );
}

export function TokenIcon({
  asset,
  size = 28,
  alt,
}: {
  asset: string | null | undefined;
  size?: Size;
  alt?: string;
}) {
  const src = tokenIconSrc(asset);
  const label = asset?.trim() || '?';
  if (!src) {
    return <FallbackGlyph label={label} size={size} />;
  }
  return (
    <Box
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: '50%',
        overflow: 'hidden',
        bgcolor: 'background.paper',
      }}
    >
      <IconImg src={src} alt={alt ?? label} size={size} />
    </Box>
  );
}

export function ChainIcon({
  chain,
  size = 18,
  alt,
}: {
  chain: string | null | undefined;
  size?: Size;
  alt?: string;
}) {
  const src = chainIconSrc(chain);
  const label = chain?.trim() || '?';
  const shape = chainIconShape(chain);
  const radius = shape === 'squircle' ? '25%' : '50%';

  if (!src) {
    return <FallbackGlyph label={label} size={size} />;
  }

  return (
    <Box
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: radius,
        overflow: 'hidden',
        bgcolor: 'transparent',
        // Circular icons get a hairline ring; Base’s blue squircle is the border.
        border: shape === 'circle' ? '1px solid' : 'none',
        borderColor: shape === 'circle' ? 'divider' : undefined,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        lineHeight: 0,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt ?? label}
        width={size}
        height={size}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          objectFit: 'cover',
          borderRadius: radius,
        }}
      />
    </Box>
  );
}

/** Token mark with a small network badge (wallet / asset cards). */
export function TokenWithChainIcon({
  asset,
  chain,
  size = 40,
  chainSize = 18,
}: {
  asset: string | null | undefined;
  chain: string | null | undefined;
  size?: Size;
  chainSize?: Size;
}) {
  const shape = chainIconShape(chain);
  const radius = shape === 'squircle' ? '25%' : '50%';

  return (
    <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <TokenIcon asset={asset} size={size} />
      {chainIconSrc(chain) || chain ? (
        <Box
          sx={{
            position: 'absolute',
            right: -2,
            bottom: -2,
            lineHeight: 0,
            bgcolor: 'background.paper',
            borderRadius: radius,
            p: '1px',
          }}
        >
          <ChainIcon chain={chain} size={chainSize} />
        </Box>
      ) : null}
    </Box>
  );
}
