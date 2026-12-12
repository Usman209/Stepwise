import { PageQueryDto, toPage } from './pagination';

const q = (limit: number): PageQueryDto => Object.assign(new PageQueryDto(), { limit });

describe('toPage', () => {
  it('returns a cursor when an extra row was fetched', () => {
    const page = toPage([{ id: 'c' }, { id: 'b' }, { id: 'a' }], q(2));
    expect(page.items.map((i) => i.id)).toEqual(['c', 'b']);
    expect(page.nextCursor).toBe('b');
  });

  it('returns no cursor on the last page', () => {
    expect(toPage([{ id: 'a' }], q(2)).nextCursor).toBeNull();
  });
});
