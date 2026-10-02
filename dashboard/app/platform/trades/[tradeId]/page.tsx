'use client';

import { useParams } from 'next/navigation';

import { TradeRoom } from '@/components/native/trades/TradeRoom';

export default function TradeRoomPage() {
  const params = useParams<{ tradeId: string }>();
  const tradeId = params.tradeId ?? '';
  return <TradeRoom tradeId={tradeId} />;
}
