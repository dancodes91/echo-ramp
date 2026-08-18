import { redirect } from 'next/navigation';

export default function LegacyWalletsPage() {
  redirect('/platform/crypto');
}
