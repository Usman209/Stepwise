import { Readable } from 'node:stream';
import { FakeStorageProvider } from './fake-storage.provider';
import { StorageError } from './storage-provider';

const body = (text: string) => Readable.from([Buffer.from(text)]);

describe('FakeStorageProvider', () => {
  let storage: FakeStorageProvider;
  beforeEach(() => (storage = new FakeStorageProvider(() => 1_000_000)));

  it('stores, reads metadata, and deletes idempotently', async () => {
    const put = await storage.putObject('tenants/t1/uploads/a.png', body('hello'), {
      contentType: 'image/png',
      sizeBytes: 5,
    });
    expect(put).toEqual({
      key: 'tenants/t1/uploads/a.png',
      etag: '"5d41402abc4b2a76b9719d911017c592"',
    });
    expect(await storage.headObject(put.key)).toEqual({
      exists: true,
      sizeBytes: 5,
      contentType: 'image/png',
    });
    expect(storage.read(put.key)?.toString()).toBe('hello');
    const chunks: Buffer[] = [];
    for await (const c of (await storage.getObjectStream(put.key))!) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('hello');
    expect(await storage.getObjectStream('tenants/t1/missing.png')).toBeNull();
    await storage.deleteObject(put.key);
    await storage.deleteObject(put.key);
    expect(await storage.headObject(put.key)).toEqual({
      exists: false,
      sizeBytes: null,
      contentType: null,
    });
  });

  it('putting the same key again replaces the object (safe to retry)', async () => {
    await storage.putObject('k', body('one'), { contentType: 'text/plain', sizeBytes: 3 });
    const again = await storage.putObject('k', body('one'), {
      contentType: 'text/plain',
      sizeBytes: 3,
    });
    expect(again.etag).toBe('"f97c5d29941bfb1b2fdab0874906ab82"');
    expect((await storage.headObject('k')).sizeBytes).toBe(3);
  });

  it('rejects a stream whose size differs from the declared size', async () => {
    await expect(
      storage.putObject('k', body('hello'), { contentType: 'text/plain', sizeBytes: 4 }),
    ).rejects.toMatchObject({
      code: 'SIZE_MISMATCH',
    });
    await expect(
      storage.putObject('k', body('hi'), { contentType: 'text/plain', sizeBytes: 4 }),
    ).rejects.toThrow(StorageError);
    expect((await storage.headObject('k')).exists).toBe(false);
  });

  it.each(['', '/abs', 'a/../b', 'a//b', 'a/./b', 'with space', 'x'.repeat(1025)])(
    'rejects key %j',
    async (key) => {
      await expect(storage.headObject(key)).rejects.toMatchObject({ code: 'INVALID_KEY' });
    },
  );

  it('signs URLs with expiry and disposition, within limits', async () => {
    const inline = await storage.getSignedUrl('a/b.pdf', {
      expiresInSeconds: 60,
      disposition: { type: 'inline' },
    });
    expect(new URL(inline).searchParams.get('expires')).toBe('1060');
    const download = await storage.getSignedUrl('a/b.pdf', {
      expiresInSeconds: 60,
      disposition: { type: 'attachment', fileName: 'report.pdf' },
    });
    expect(new URL(download).searchParams.get('disposition')).toBe(
      'attachment; filename="report.pdf"',
    );
    await expect(
      storage.getSignedUrl('a', {
        expiresInSeconds: 8 * 24 * 3600,
        disposition: { type: 'inline' },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
    await expect(
      storage.getSignedUrl('a', {
        expiresInSeconds: 60,
        disposition: { type: 'attachment', fileName: 'a"\r\nb' },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
  });
});
