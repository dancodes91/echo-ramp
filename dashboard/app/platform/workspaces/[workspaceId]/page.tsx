'use client';

import { useParams } from 'next/navigation';

import { WorkspaceDetail } from '@/components/native/trades/WorkspaceDetail';

export default function WorkspacePage() {
  const params = useParams<{ workspaceId: string }>();
  return <WorkspaceDetail workspaceId={params.workspaceId} />;
}
