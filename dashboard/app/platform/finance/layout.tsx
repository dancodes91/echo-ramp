import type { ReactNode } from 'react';

import { FinancePreviewProvider } from '@/components/native/finance/FinancePreview';

export default function FinanceLayout({ children }: { children: ReactNode }) {
  return <FinancePreviewProvider>{children}</FinancePreviewProvider>;
}
