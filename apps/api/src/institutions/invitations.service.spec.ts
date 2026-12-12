import { canInvite } from './invitations.service';

describe('canInvite (invitation permissions)', () => {
  it('lets institution admins invite any role', () => {
    for (const role of ['learner', 'teacher', 'author', 'inst_admin'] as const) {
      expect(canInvite(['inst_admin'], role, false)).toBe(true);
    }
  });

  it('lets teachers invite learners only', () => {
    expect(canInvite(['teacher'], 'learner', false)).toBe(true);
    expect(canInvite(['teacher'], 'teacher', false)).toBe(false);
    expect(canInvite(['teacher'], 'inst_admin', false)).toBe(false);
  });

  it('never lets authors or learners invite', () => {
    expect(canInvite(['author'], 'learner', false)).toBe(false);
    expect(canInvite(['learner'], 'learner', false)).toBe(false);
  });

  it('lets platform admins invite anyone', () => {
    expect(canInvite([], 'inst_admin', true)).toBe(true);
  });
});
