import { Transform } from 'class-transformer';

// ASCII control characters except tab (\x09), newline (\x0A) and carriage return (\x0D).
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/** Trims strings and strips control characters. Non-strings pass through for the validators to reject. */
export const Sanitize = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replace(CONTROL_CHARS, '').trim() : value,
  );

export const LowerTrim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );
