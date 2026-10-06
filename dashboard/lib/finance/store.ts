import { SEED_FINANCE_BOOK } from './fixtures';
import { isFinanceBook, type FinanceBook } from './model';

const STORAGE_KEY = 'rheza.finance-review.v1';

type StoredBook = {
  version: 1;
  book: FinanceBook;
};

export function createFinanceId(): string {
  return crypto.randomUUID();
}

export function loadFinanceBook(): FinanceBook {
  if (typeof window === 'undefined') {
    return structuredClone(SEED_FINANCE_BOOK);
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = structuredClone(SEED_FINANCE_BOOK);
      writeFinanceBook(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as StoredBook;
    if (parsed?.version === 1 && isFinanceBook(parsed.book)) {
      return parsed.book;
    }
  } catch {
    // Fall through to a fresh sample book.
  }
  const seed = structuredClone(SEED_FINANCE_BOOK);
  writeFinanceBook(seed);
  return seed;
}

export function writeFinanceBook(book: FinanceBook): void {
  if (typeof window === 'undefined') {
    return;
  }
  const stored: StoredBook = { version: 1, book };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
}
