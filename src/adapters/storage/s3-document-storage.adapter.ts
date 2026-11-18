import type {
  DocumentDownloadTarget,
  DocumentStorageProvider,
  DocumentUploadTarget,
  StoredDocumentSnapshot,
} from '../contracts/document-storage.provider.js';
import { attachmentDisposition } from '../contracts/document-storage.provider.js';
import { presignUrl, type AwsCredentials } from '../../lib/aws-sigv4.js';

const SERVICE = 's3';

export interface S3DocumentStorageOptions {
  bucket: string;
  region: string;
  credentials: AwsCredentials;
  urlTtlSecs: number;
  now?: () => Date;
  fetchImpl?: typeof fetch;
}

export class S3StorageError extends Error {
  constructor(message: string, readonly status: number | null) {
    super(message);
    this.name = 'S3StorageError';
  }
}

function hexToBase64(hex: string): string {
  return Buffer.from(hex, 'hex').toString('base64');
}

function base64ToHex(value: string): string | null {
  const bytes = Buffer.from(value, 'base64');
  return bytes.length === 32 ? bytes.toString('hex') : null;
}

export class S3DocumentStorage implements DocumentStorageProvider {
  readonly id = 's3' as const;
  private readonly host: string;
  private readonly now: () => Date;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: S3DocumentStorageOptions) {
    this.host = `${options.bucket}.s3.${options.region}.amazonaws.com`;
    this.now = options.now ?? (() => new Date());
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private presign(
    method: 'GET' | 'PUT' | 'HEAD',
    key: string,
    extra: { signedHeaders?: Record<string, string>; query?: Record<string, string> } = {},
  ): { url: string; expiresAt: Date } {
    const now = this.now();
    const url = presignUrl({
      method,
      host: this.host,
      path: `/${key}`,
      region: this.options.region,
      service: SERVICE,
      credentials: this.options.credentials,
      now,
      expiresSecs: this.options.urlTtlSecs,
      signedHeaders: extra.signedHeaders,
      query: extra.query,
    });
    return { url, expiresAt: new Date(now.getTime() + this.options.urlTtlSecs * 1000) };
  }

  async createUploadTarget(input: {
    key: string;
    mediaType: string;
    sizeBytes: number;
    sha256Hex: string;
  }): Promise<DocumentUploadTarget> {
    const headers = {
      'content-type': input.mediaType,
      'x-amz-checksum-sha256': hexToBase64(input.sha256Hex),
    };
    const signed = this.presign('PUT', input.key, { signedHeaders: headers });
    return { method: 'PUT', url: signed.url, headers, expiresAt: signed.expiresAt };
  }

  async createDownloadTarget(input: { key: string; fileName: string; mediaType: string }): Promise<DocumentDownloadTarget> {
    return this.presign('GET', input.key, {
      query: {
        'response-content-disposition': attachmentDisposition(input.fileName),
        'response-content-type': input.mediaType,
      },
    });
  }

  async inspect(key: string): Promise<StoredDocumentSnapshot | null> {
    const checksumMode = { 'x-amz-checksum-mode': 'ENABLED' };
    const signed = this.presign('HEAD', key, { signedHeaders: checksumMode });
    let response: Response;
    try {
      response = await this.fetchImpl(signed.url, { method: 'HEAD', headers: checksumMode });
    } catch {
      // The URL carries a signature; keep it out of the error.
      throw new S3StorageError('S3 HEAD request failed', null);
    }
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new S3StorageError('S3 HEAD request was refused', response.status);
    }
    const length = Number(response.headers.get('content-length'));
    if (!Number.isSafeInteger(length) || length < 0) {
      throw new S3StorageError('S3 HEAD response had no content length', response.status);
    }
    const checksum = response.headers.get('x-amz-checksum-sha256');
    return { sizeBytes: length, sha256Hex: checksum ? base64ToHex(checksum) : null };
  }
}
