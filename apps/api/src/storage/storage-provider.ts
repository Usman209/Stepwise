import type { Readable } from 'node:stream';

/*
 * Object storage (uploads, snapshots). Implemented by MinIO/S3 in Phase 7c; FakeStorageProvider
 * (in-memory) is for tests. Keys are opaque paths such as "tenants/<id>/uploads/<uuid>".
 * Nothing outside this interface talks to the bucket.
 */

export interface PutObjectOptions {
  contentType: string;
  /** Exact size of the stream. A mismatch rejects the upload. */
  sizeBytes: number;
}

export interface SignedUrlOptions {
  /** 1 s to 7 days (the S3 limit). */
  expiresInSeconds: number;
  /** inline: show in the browser; attachment: download with the given file name. */
  disposition: { type: 'inline' } | { type: 'attachment'; fileName: string };
}

export interface ObjectHead {
  exists: boolean;
  sizeBytes: number | null;
  contentType: string | null;
}

export interface StorageProvider {
  putObject(
    key: string,
    stream: Readable,
    options: PutObjectOptions,
  ): Promise<{ key: string; etag: string }>;
  /** A short-lived URL for one object. Never returns credentials. */
  getSignedUrl(key: string, options: SignedUrlOptions): Promise<string>;
  headObject(key: string): Promise<ObjectHead>;
  /** The object's bytes, or null when it does not exist. Callers must consume or destroy it. */
  getObjectStream(key: string): Promise<Readable | null>;
  /** Idempotent: deleting a missing object succeeds. */
  deleteObject(key: string): Promise<void>;
}

/** Nest injection token. */
export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

export class StorageError extends Error {
  constructor(
    readonly code: 'INVALID_KEY' | 'SIZE_MISMATCH' | 'INVALID_OPTIONS',
    message: string,
  ) {
    super(message);
    this.name = 'StorageError';
  }
}

export const MAX_SIGNED_URL_SECONDS = 7 * 24 * 60 * 60;
const KEY_RE = /^[A-Za-z0-9!_.*'()-]+(\/[A-Za-z0-9!_.*'()-]+)*$/;

/** Shared rules for every implementation: S3-safe characters, no empty or dot segments. */
export function assertValidKey(key: string): void {
  const ok =
    key.length > 0 &&
    key.length <= 1024 &&
    KEY_RE.test(key) &&
    key.split('/').every((s) => s !== '.' && s !== '..');
  if (!ok) throw new StorageError('INVALID_KEY', 'Invalid object key');
}

export function assertValidSignedUrlOptions(options: SignedUrlOptions): void {
  const s = options.expiresInSeconds;
  if (!Number.isInteger(s) || s < 1 || s > MAX_SIGNED_URL_SECONDS) {
    throw new StorageError(
      'INVALID_OPTIONS',
      `expiresInSeconds must be 1..${MAX_SIGNED_URL_SECONDS}`,
    );
  }
  if (
    options.disposition.type === 'attachment' &&
    !/^[^\r\n"\\/]{1,255}$/.test(options.disposition.fileName)
  ) {
    throw new StorageError('INVALID_OPTIONS', 'Invalid attachment file name');
  }
}
