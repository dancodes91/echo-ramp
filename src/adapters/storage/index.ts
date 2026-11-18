import { config } from '../../config/index.js';
import type { DocumentStorageProvider } from '../contracts/document-storage.provider.js';
import { LocalDocumentStorage } from './local-document-storage.adapter.js';
import { S3DocumentStorage } from './s3-document-storage.adapter.js';

let cached: DocumentStorageProvider | null | undefined;
let local: LocalDocumentStorage | null = null;

/** Null when DOCUMENT_STORAGE_PROVIDER is none. Startup checks guarantee the rest of the config. */
export function documentStorage(): DocumentStorageProvider | null {
  if (cached !== undefined) return cached;
  if (config.DOCUMENT_STORAGE_PROVIDER === 's3') {
    cached = new S3DocumentStorage({
      bucket: config.S3_DOCUMENTS_BUCKET ?? '',
      region: config.S3_REGION ?? '',
      credentials: {
        accessKeyId: config.S3_ACCESS_KEY_ID ?? '',
        secretAccessKey: config.S3_SECRET_ACCESS_KEY ?? '',
        sessionToken: config.S3_SESSION_TOKEN,
      },
      urlTtlSecs: config.DOCUMENT_URL_TTL_SECS,
    });
  } else if (config.DOCUMENT_STORAGE_PROVIDER === 'local') {
    cached = localDocumentStorage();
  } else {
    cached = null;
  }
  return cached;
}

export function localDocumentStorage(): LocalDocumentStorage {
  if (!local) {
    local = new LocalDocumentStorage({
      directory: config.DOCUMENT_STORAGE_LOCAL_DIR,
      publicBaseUrl: config.DOCUMENT_STORAGE_LOCAL_PUBLIC_URL ?? `http://localhost:${config.PORT}`,
      signingSecret: config.HMAC_SECRET_SALT,
      urlTtlSecs: config.DOCUMENT_URL_TTL_SECS,
    });
  }
  return local;
}
