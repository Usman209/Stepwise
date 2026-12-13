import { AI_MODES, STEP_TYPES, aiModeBlock } from './step';

describe('aiModeBlock: which AI modes a step may use', () => {
  const allowed = (type: (typeof STEP_TYPES)[number], aiAutoPass = false) =>
    AI_MODES.filter((m) => aiModeBlock(m, { type, aiAutoPass }) === null);

  it('practice: every mode', () => {
    expect(allowed('practice')).toEqual(['practice_full', 'graded_hint', 'disabled']);
  });
  it('graded: hints only or off', () => {
    expect(allowed('graded')).toEqual(['graded_hint', 'disabled']);
    expect(aiModeBlock('practice_full', { type: 'graded', aiAutoPass: false })).toBe(
      'graded_no_full_help',
    );
  });
  it('no-AI test: off only', () => {
    expect(allowed('no_ai_test')).toEqual(['disabled']);
  });
  it('AI auto-pass needs full help', () => {
    expect(allowed('practice', true)).toEqual(['practice_full']);
    expect(aiModeBlock('graded_hint', { type: 'practice', aiAutoPass: true })).toBe(
      'ai_auto_pass_needs_full_help',
    );
  });
});
