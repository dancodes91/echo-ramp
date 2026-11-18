/**
 * AWS Signature Version 4 query-string presigning for S3.
 *
 * Only presigned URLs are produced: the browser uploads and downloads with
 * them, and the server reads object metadata with a presigned HEAD. The
 * payload is never signed (UNSIGNED-PAYLOAD); integrity comes from the signed
 * x-amz-checksum-sha256 header, which S3 verifies against the uploaded bytes.
 */
import { createHash, createHmac } from 'node:crypto';

const ALGORITHM = 'AWS4-HMAC-SHA256';
const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';
const MAX_EXPIRES_SECS = 7 * 24 * 60 * 60;

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface PresignInput {
  method: 'GET' | 'PUT' | 'HEAD';
  host: string;
  /** Unencoded object path starting with `/`. */
  path: string;
  region: string;
  service: string;
  credentials: AwsCredentials;
  now: Date;
  expiresSecs: number;
  /** Headers the caller must send exactly. `host` is always signed. */
  signedHeaders?: Record<string, string>;
  query?: Record<string, string>;
}

/** RFC 3986 unreserved characters stay; everything else is percent-encoded. */
export function awsUriEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodePath(path: string): string {
  return path.split('/').map(awsUriEncode).join('/');
}

function amzDate(now: Date): { stamp: string; date: string } {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return { stamp, date: stamp.slice(0, 8) };
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function presignUrl(input: PresignInput): string {
  if (!Number.isInteger(input.expiresSecs) || input.expiresSecs < 1 || input.expiresSecs > MAX_EXPIRES_SECS) {
    throw new Error('Presigned URL lifetime must be between 1 second and 7 days');
  }
  const { stamp, date } = amzDate(input.now);
  const scope = `${date}/${input.region}/${input.service}/aws4_request`;

  const headers: Record<string, string> = { host: input.host };
  for (const [name, value] of Object.entries(input.signedHeaders ?? {})) {
    headers[name.toLowerCase()] = value.trim();
  }
  const headerNames = Object.keys(headers).sort();
  const signedHeaderList = headerNames.join(';');
  const canonicalHeaders = headerNames.map((name) => `${name}:${headers[name]}\n`).join('');

  const query: Record<string, string> = {
    ...(input.query ?? {}),
    'X-Amz-Algorithm': ALGORITHM,
    'X-Amz-Credential': `${input.credentials.accessKeyId}/${scope}`,
    'X-Amz-Date': stamp,
    'X-Amz-Expires': String(input.expiresSecs),
    'X-Amz-SignedHeaders': signedHeaderList,
  };
  if (input.credentials.sessionToken) {
    query['X-Amz-Security-Token'] = input.credentials.sessionToken;
  }
  const canonicalQuery = Object.entries(query)
    .map(([key, value]) => [awsUriEncode(key), awsUriEncode(value)] as const)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');

  const encodedPath = encodePath(input.path);
  const canonicalRequest = [
    input.method,
    encodedPath,
    canonicalQuery,
    canonicalHeaders,
    signedHeaderList,
    UNSIGNED_PAYLOAD,
  ].join('\n');
  const stringToSign = [ALGORITHM, stamp, scope, sha256Hex(canonicalRequest)].join('\n');

  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${input.credentials.secretAccessKey}`, date), input.region), input.service),
    'aws4_request',
  );
  const signature = createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');
  return `https://${input.host}${encodedPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
