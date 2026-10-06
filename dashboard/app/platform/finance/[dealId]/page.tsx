'use client';

import { useParams } from 'next/navigation';

import { FinanceDeal } from '@/components/native/finance/FinanceDeal';

export default function FinanceDealPage() {
  const params = useParams<{ dealId: string }>();
  return <FinanceDeal dealId={params.dealId ?? ''} />;
}
