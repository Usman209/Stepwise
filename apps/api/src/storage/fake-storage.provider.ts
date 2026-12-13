import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  assertValidKey,
  assertValidSignedUrlOptions,
  ObjectHead,
  PutObjectOptions,
  SignedUrlOptions,
  StorageError,
  StorageProvider,
} from './storage-provider';

interface Stored {
  body: Buffer;
  contentType: string;
  etag: string;
}

/** In-memory StorageProvider for tests. Mirrors S3 behaviour the callers depend on. */
export class FakeStorageProvider implements StorageProvider {
  private readonly objects = new Map<string, Stored>();

  constructor(private readonly now: () => number = Date.now) {}

  async putObject(key: string, stream: Readable, options: PutObjectOptions) {
    assertValidKey(key);
    if (!Number.isInteger(options.sizeBytes) || options.sizeBytes < 0) {
      throw new StorageError('INVALID_OPTIONS', 'sizeBytes must be a non-negative integer');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
      size += buf.length;
      if (size > options.sizeBytes) break; // stop reading an oversized stream early
      chunks.push(buf);
    }
    if (size !== options.sizeBytes) {
      throw new StorageError(
        'SIZE_MISMATCH',
        `Expected ${options.sizeBytes} bytes, got ${size > options.sizeBytes ? 'more' : size}`,
      );
    }
    const body = Buffer.concat(chunks);
    const etag = `"${createHash('md5').update(body).digest('hex')}"`;
    this.objects.set(key, { body, contentType: options.contentType, etag });
    return { key, etag };
  }

  async getSignedUrl(key: string, options: SignedUrlOptions) {
    assertValidKey(key);
    assertValidSignedUrlOptions(options);
    const url = new URL(`memory://fake-bucket/${key}`);
    url.searchParams.set(
      'expires',
      String(Math.floor(this.now() / 1000) + options.expiresInSeconds),
    );
    url.searchParams.set(
      'disposition',
      options.disposition.type === 'inline'
        ? 'inline'
        : `attachment; filename="${options.disposition.fileName}"`,
    );
    return url.toString();
  }

  async headObject(key: string): Promise<ObjectHead> {
    assertValidKey(key);
    const o = this.objects.get(key);
    return o
      ? { exists: true, sizeBytes: o.body.length, contentType: o.contentType }
      : { exists: false, sizeBytes: null, contentType: null };
  }

  async getObjectStream(key: string): Promise<Readable | null> {
    assertValidKey(key);
    const o = this.objects.get(key);
    // Several chunks, like a real network stream.
    return o ? Readable.from([o.body.subarray(0, 3), o.body.subarray(3)]) : null;
  }

  async deleteObject(key: string) {
    assertValidKey(key);
    this.objects.delete(key);
  }

  /** Test helper: the stored bytes. */
  read(key: string): Buffer | undefined {
    return this.objects.get(key)?.body;
  }
}
