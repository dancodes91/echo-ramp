/**
 * Object storage for trade document bytes.
 *
 * The browser moves the bytes with short-lived URLs; the API never proxies a
 * file. Every upload is bound to the SHA-256 the uploader declared, and the
 * server re-reads the stored object before it counts as attached.
 */
export type DocumentStorageProviderId = 'local' | 's3';

export interface DocumentUploadTarget {
  method: 'PUT';
  url: string;
  /** Headers the browser must send exactly; they are part of the signature. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface DocumentDownloadTarget {
  url: string;
  expiresAt: Date;
}

export interface StoredDocumentSnapshot {
  sizeBytes: number;
  /** Lowercase hex, or null when the store did not record a SHA-256. */
  sha256Hex: string | null;
}

export interface DocumentStorageProvider {
  readonly id: DocumentStorageProviderId;
  createUploadTarget(input: {
    key: string;
    mediaType: string;
    sizeBytes: number;
    sha256Hex: string;
  }): Promise<DocumentUploadTarget>;
  createDownloadTarget(input: { key: string; fileName: string; mediaType: string }): Promise<DocumentDownloadTarget>;
  /** Null when no object exists at the key. */
  inspect(key: string): Promise<StoredDocumentSnapshot | null>;
}

/** `attachment` plus an RFC 5987 UTF-8 name, so a hostile file name cannot break the header. */
export function attachmentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_').slice(0, 150) || 'document';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
