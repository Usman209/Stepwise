import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { FILE_KINDS } from '@stepwise/schema';

export type FileKind = (typeof FILE_KINDS)[number];

export interface FileInspection {
  sha256: string;
  sizeBytes: number;
  /** Detected from the bytes, never from the name or the declared content type. */
  kind: FileKind | null;
}

const MAGIC: [FileKind, number[]][] = [
  ['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['jpeg', [0xff, 0xd8, 0xff]],
  ['pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]], // %PDF-
  ['zip', [0x50, 0x4b, 0x03, 0x04]],
  ['zip', [0x50, 0x4b, 0x05, 0x06]], // empty archive
];

const startsWith = (head: Buffer, sig: number[]) =>
  head.length >= sig.length && sig.every((b, i) => head[i] === b);

/**
 * Streams the file once: SHA-256 of every byte, size, and kind by magic bytes.
 * Text is accepted only when the whole file is valid UTF-8 with no NUL bytes.
 * Reading stops (and the kind is null) once more than `maxBytes` arrive.
 */
export async function inspectFile(stream: Readable, maxBytes: number): Promise<FileInspection> {
  const hash = createHash('sha256');
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let head = Buffer.alloc(0);
  let size = 0;
  let text = true;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buf.length;
    if (size > maxBytes) {
      stream.destroy();
      return { sha256: hash.digest('hex'), sizeBytes: size, kind: null };
    }
    hash.update(buf);
    if (head.length < 16) head = Buffer.concat([head, buf]).subarray(0, 16);
    if (text) {
      try {
        utf8.decode(buf, { stream: true });
        if (buf.includes(0)) text = false;
      } catch {
        text = false;
      }
    }
  }
  if (text) {
    try {
      utf8.decode(); // flush: a truncated multi-byte sequence at the end is invalid
    } catch {
      text = false;
    }
  }
  const binary = MAGIC.find(([, sig]) => startsWith(head, sig))?.[0];
  const kind = binary ?? (text && size > 0 ? 'txt' : null);
  return { sha256: hash.digest('hex'), sizeBytes: size, kind };
}
