import { redirect } from 'next/navigation';

export default function LegacyBanksPage() {
  redirect('/platform/cash');
}
