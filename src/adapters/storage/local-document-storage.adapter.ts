/**
 * Development-only document storage on the API host's disk.
 *
 * It mirrors the S3 contract: the browser PUTs and GETs bytes with signed,
 * expiring URLs, and an upload whose bytes do not hash to the declared SHA-256
 * is refused. Startup refuses this adapter outside stub mode.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

import type {
  DocumentDownloadTarget,
  DocumentStorageProvider,
  DocumentUploadTarget,
  StoredDocumentSnapshot,
} from '../contracts/document-storage.provider.js';

const ROUTE_PREFIX = '/v1/dev/document-storage';
const KEY_PATTERN = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

type UploadGrant = { op: 'put'; key: string; sha256: string; size: number; type: string; exp: number };
type DownloadGrant = { op: 'get'; key: string; name: string; type: string; exp: number };
type Grant = UploadGrant | DownloadGrant;

export class LocalStorageRefusal extends Error {
  constructor(message: string, readonly status: 400 | 403 | 404 | 409) {
    super(message);
    this.name = 'LocalStorageRefusal';
  }
}

export interface LocalDocumentStorageOptions {
  directory: string;
  publicBaseUrl: string;
  signingSecret: string;
  urlTtlSecs: number;
  now?: () => number;
}

export class LocalDocumentStorage implements DocumentStorageProvider {
  readonly id = 'local' as const;
  private readonly root: string;
  private readonly now: () => number;

  constructor(private readonly options: LocalDocumentStorageOptions) {
    this.root = resolve(options.directory);
    this.now = options.now ?? Date.now;
  }

  private pathFor(key: string): string {
    if (!KEY_PATTERN.test(key)) {
      throw new LocalStorageRefusal('Storage key is not valid', 400);
    }
    const target = resolve(this.root, ...key.split('/'));
    if (!target.startsWith(this.root + sep)) {
      throw new LocalStorageRefusal('Storage key is not valid', 400);
    }
    return target;
  }

  private sign(grant: Grant): string {
    const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');
    const mac = createHmac('sha256', `document-storage:${this.options.signingSecret}`).update(payload).digest('base64url');
    return `${payload}.${mac}`;
  }

  private verify(token: string): Grant {
    const [payload, mac] = token.split('.');
    if (!payload || !mac) {
      throw new LocalStorageRefusal('Storage link is not valid', 403);
    }
    const expected = createHmac('sha256', `document-storage:${this.options.signingSecret}`).update(payload).digest('base64url');
    const left = Buffer.from(mac);
    const right = Buffer.from(expected);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new LocalStorageRefusal('Storage link is not valid', 403);
    }
    let grant: Grant;
    try {
      grant = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Grant;
    } catch {
      throw new LocalStorageRefusal('Storage link is not valid', 403);
    }
    if (typeof grant.exp !== 'number' || grant.exp < this.now()) {
      throw new LocalStorageRefusal('Storage link has expired', 403);
    }
    return grant;
  }

  private url(token: string): string {
    return `${this.options.publicBaseUrl.replace(/\/$/, '')}${ROUTE_PREFIX}/${token}`;
  }

  private expiry(): number {
    return this.now() + this.options.urlTtlSecs * 1000;
  }

  async createUploadTarget(input: {
    key: string;
    mediaType: string;
    sizeBytes: number;
    sha256Hex: string;
  }): Promise<DocumentUploadTarget> {
    this.pathFor(input.key);
    const exp = this.expiry();
    const token = this.sign({ op: 'put', key: input.key, sha256: input.sha256Hex, size: input.sizeBytes, type: input.mediaType, exp });
    return { method: 'PUT', url: this.url(token), headers: { 'content-type': input.mediaType }, expiresAt: new Date(exp) };
  }

  async createDownloadTarget(input: { key: string; fileName: string; mediaType: string }): Promise<DocumentDownloadTarget> {
    this.pathFor(input.key);
    const exp = this.expiry();
    const token = this.sign({ op: 'get', key: input.key, name: input.fileName, type: input.mediaType, exp });
    return { url: this.url(token), expiresAt: new Date(exp) };
  }

  async inspect(key: string): Promise<StoredDocumentSnapshot | null> {
    const path = this.pathFor(key);
    try {
      await stat(path);
    } catch {
      return null;
    }
    const bytes = await readFile(path);
    return { sizeBytes: bytes.length, sha256Hex: createHash('sha256').update(bytes).digest('hex') };
  }

  /** Accepts the bytes only when they match the size and hash in the signed link. */
  async acceptUpload(token: string, body: Buffer): Promise<void> {
    const grant = this.verify(token);
    if (grant.op !== 'put') {
      throw new LocalStorageRefusal('This link does not allow an upload', 403);
    }
    if (body.length !== grant.size) {
      throw new LocalStorageRefusal('The upload size does not match the declared size', 400);
    }
    if (createHash('sha256').update(body).digest('hex') !== grant.sha256) {
      throw new LocalStorageRefusal('The upload does not match the declared SHA-256', 400);
    }
    const path = this.pathFor(grant.key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }

  async openDownload(token: string): Promise<{ bytes: Buffer; fileName: string; mediaType: string }> {
    const grant = this.verify(token);
    if (grant.op !== 'get') {
      throw new LocalStorageRefusal('This link does not allow a download', 403);
    }
    const path = this.pathFor(grant.key);
    try {
      return { bytes: await readFile(path), fileName: grant.name, mediaType: grant.type };
    } catch {
      throw new LocalStorageRefusal('Document not found', 404);
    }
  }
}
