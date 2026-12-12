export type Lang = 'en' | 'ur';

/**
 * Error messages shown to end users. Keep them short and free of internal detail.
 * Urdu strings should be reviewed by a native speaker before launch.
 */
export const MESSAGES = {
  VALIDATION_FAILED: { en: 'Some fields are invalid.', ur: 'کچھ معلومات درست نہیں ہیں۔' },
  UNAUTHENTICATED: { en: 'Please sign in.', ur: 'براہِ کرم سائن اِن کریں۔' },
  INVALID_CREDENTIALS: { en: 'Email or password is incorrect.', ur: 'ای میل یا پاس ورڈ غلط ہے۔' },
  REFRESH_TOKEN_INVALID: {
    en: 'Your session has expired. Please sign in again.',
    ur: 'آپ کا سیشن ختم ہو گیا ہے۔ دوبارہ سائن اِن کریں۔',
  },
  FORBIDDEN: {
    en: 'You do not have permission to do this.',
    ur: 'آپ کو یہ کرنے کی اجازت نہیں ہے۔',
  },
  NOT_FOUND: { en: 'Not found.', ur: 'نہیں ملا۔' },
  CONFLICT: { en: 'This already exists.', ur: 'یہ پہلے سے موجود ہے۔' },
  EMAIL_TAKEN: {
    en: 'An account with this email already exists.',
    ur: 'اس ای میل سے اکاؤنٹ پہلے سے موجود ہے۔',
  },
  INVITATION_INVALID: {
    en: 'This invitation is invalid or has expired.',
    ur: 'یہ دعوت نامہ درست نہیں یا اس کی مدت ختم ہو گئی ہے۔',
  },
  INVITATION_EMAIL_MISMATCH: {
    en: 'This invitation was sent to a different email address.',
    ur: 'یہ دعوت نامہ کسی اور ای میل پر بھیجا گیا تھا۔',
  },
  FEATURE_DISABLED: { en: 'This feature is not enabled.', ur: 'یہ سہولت فعال نہیں ہے۔' },
  RATE_LIMITED: {
    en: 'Too many requests. Please wait a moment.',
    ur: 'بہت زیادہ درخواستیں۔ تھوڑی دیر انتظار کریں۔',
  },
  LAST_ADMIN: {
    en: 'An institution must keep at least one admin.',
    ur: 'ادارے میں کم از کم ایک ایڈمن ہونا ضروری ہے۔',
  },
  CONTENT_LOCKED: {
    en: 'Only draft content can be edited. Create a new revision to make changes.',
    ur: 'صرف ڈرافٹ میں ترمیم ہو سکتی ہے۔ تبدیلی کے لیے نیا ورژن بنائیں۔',
  },
  CONTENT_NOT_READY: {
    en: 'This track is not ready for review yet. See details.',
    ur: 'یہ ٹریک ابھی جائزے کے لیے تیار نہیں۔ تفصیل دیکھیں۔',
  },
  INVALID_TRANSITION: {
    en: 'This action is not allowed in the current state.',
    ur: 'موجودہ حالت میں یہ عمل ممکن نہیں۔',
  },
  REVISION_EXISTS: {
    en: 'An open revision of this track already exists.',
    ur: 'اس ٹریک کا ایک زیرِ کار ورژن پہلے سے موجود ہے۔',
  },
  CHECK_CONFIG_INVALID: {
    en: 'The check configuration is invalid.',
    ur: 'جانچ کی ترتیب درست نہیں۔',
  },
  AI_UNAVAILABLE: {
    en: 'The AI service is not available right now. Please try again later.',
    ur: 'اے آئی سروس ابھی دستیاب نہیں۔ بعد میں کوشش کریں۔',
  },
  INTERNAL: {
    en: 'Something went wrong. Please try again.',
    ur: 'کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔',
  },
} as const satisfies Record<string, Record<Lang, string>>;

export type ErrorCode = keyof typeof MESSAGES;

export function pickLang(acceptLanguage: string | undefined): Lang {
  return acceptLanguage?.toLowerCase().startsWith('ur') ? 'ur' : 'en';
}
