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
  ILLEGAL_TRANSITION: {
    en: 'This submission cannot move to that state.',
    ur: 'یہ جمع شدہ کام اس حالت میں نہیں جا سکتا۔',
  },
  TRANSITION_NOT_ALLOWED: {
    en: 'You cannot make this decision on this step.',
    ur: 'آپ اس مرحلے پر یہ فیصلہ نہیں کر سکتے۔',
  },
  SUBMISSION_STATE_CHANGED: {
    en: 'This submission changed meanwhile. Reload and try again.',
    ur: 'اس دوران یہ جمع شدہ کام بدل گیا۔ صفحہ دوبارہ لوڈ کر کے کوشش کریں۔',
  },
  INVALID_SNAPSHOT: {
    en: 'What was handed in does not match the step.',
    ur: 'جمع کرایا گیا کام اس مرحلے سے مطابقت نہیں رکھتا۔',
  },
  INVALID_RUBRIC_SCORES: {
    en: 'The rubric scores are not valid for this rubric.',
    ur: 'یہ نمبر اس روبرک کے مطابق درست نہیں ہیں۔',
  },
  REASON_REQUIRED: { en: 'Please give a reason.', ur: 'براہِ کرم وجہ لکھیں۔' },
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
  STEP_VERSION_CONFLICT: {
    en: 'Someone else saved this step after you opened it. Reload to see their changes.',
    ur: 'آپ کے کھولنے کے بعد کسی اور نے یہ قدم محفوظ کیا۔ ان کی تبدیلیاں دیکھنے کے لیے صفحہ دوبارہ لوڈ کریں۔',
  },
  PAYLOAD_TOO_LARGE: {
    en: 'This is too large to save. Shorten some texts or remove items.',
    ur: 'یہ محفوظ کرنے کے لیے بہت بڑا ہے۔ کچھ متن مختصر کریں یا آئٹمز ہٹائیں۔',
  },
  POOL_NOT_EMPTY: {
    en: 'Remove the questions from this pool before deleting it.',
    ur: 'اس پول کو حذف کرنے سے پہلے اس کے سوالات ہٹائیں۔',
  },
  POOL_IN_USE: {
    en: 'A published step draws more questions from this pool than would be left. Add questions first.',
    ur: 'ایک شائع شدہ قدم اس پول سے اس سے زیادہ سوالات لیتا ہے جتنے باقی رہیں گے۔ پہلے سوالات شامل کریں۔',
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
  STEP_LOCKED: {
    en: 'Finish the previous step first.',
    ur: 'پہلے پچھلا قدم مکمل کریں۔',
  },
  STEP_ALREADY_PASSED: {
    en: 'You have already passed this step.',
    ur: 'آپ یہ قدم پہلے ہی پاس کر چکے ہیں۔',
  },
  ATTEMPT_REQUIRED: {
    en: 'Try it yourself first: log what you did, then run the check.',
    ur: 'پہلے خود کوشش کریں: جو کیا وہ لکھیں، پھر جانچ چلائیں۔',
  },
  HINTS_LOCKED_TRY_FIRST: {
    en: 'Hints unlock after your first attempt. Try it yourself first.',
    ur: 'اشارے آپ کی پہلی کوشش کے بعد کھلتے ہیں۔ پہلے خود کوشش کریں۔',
  },
  HINT_LIMIT_REACHED: {
    en: 'You have used all hints for this step.',
    ur: 'آپ اس قدم کے تمام اشارے استعمال کر چکے ہیں۔',
  },
  AI_DISABLED: {
    en: 'AI help is turned off for this step.',
    ur: 'اس قدم کے لیے AI مدد بند ہے۔',
  },
  AI_MODE_NOT_ALLOWED: {
    en: 'Open chat with the AI mentor is not enabled for this step.',
    ur: 'اس قدم کے لیے AI مینٹر سے کھلی گفتگو فعال نہیں ہے۔',
  },
  AI_BUDGET_EXCEEDED: {
    en: "You have reached today's AI limit. Try again tomorrow.",
    ur: 'آج کی AI حد پوری ہو گئی ہے۔ کل دوبارہ کوشش کریں۔',
  },
  CHECK_IN_PROGRESS: {
    en: 'A check is already running for this step.',
    ur: 'اس قدم کی جانچ پہلے سے جاری ہے۔',
  },
  CHECK_TYPE_MISMATCH: {
    en: 'This step is checked differently.',
    ur: 'اس قدم کی جانچ کا طریقہ مختلف ہے۔',
  },
  TRACK_NOT_PUBLISHED: {
    en: 'This track is not open for enrollment.',
    ur: 'اس ٹریک میں داخلہ کھلا نہیں ہے۔',
  },
  ENROLLMENT_NOT_ACTIVE: {
    en: 'This enrollment is not active.',
    ur: 'یہ داخلہ فعال نہیں ہے۔',
  },
  JOIN_CODE_INVALID: {
    en: 'This class code is invalid or has expired.',
    ur: 'یہ کلاس کوڈ درست نہیں یا اس کی مدت ختم ہو گئی ہے۔',
  },
  ENROLLED_IN_OTHER_COHORT: {
    en: 'You are already in another class for this track.',
    ur: 'آپ اس ٹریک کی کسی اور کلاس میں پہلے سے شامل ہیں۔',
  },
  ASSESSMENT_NOT_OPEN: {
    en: 'This test is not open yet.',
    ur: 'یہ ٹیسٹ ابھی نہیں کھلا۔',
  },
  ASSESSMENT_ALREADY_SUBMITTED: {
    en: 'You have already submitted this test.',
    ur: 'آپ یہ ٹیسٹ پہلے ہی جمع کر چکے ہیں۔',
  },
  TIMER_REQUIRED: {
    en: 'Start the timed test before submitting.',
    ur: 'جمع کرنے سے پہلے وقت والا ٹیسٹ شروع کریں۔',
  },
  ENROLLMENT_NOT_COMPLETED: {
    en: 'Finish every step of the track first.',
    ur: 'پہلے ٹریک کے تمام قدم مکمل کریں۔',
  },
  SUBMISSION_ALREADY_REVIEWED: {
    en: 'This submission has already been reviewed.',
    ur: 'اس جمع شدہ کام کا جائزہ پہلے ہی ہو چکا ہے۔',
  },
  CANNOT_REVIEW_OWN: {
    en: 'You cannot review your own work.',
    ur: 'آپ اپنے کام کا جائزہ خود نہیں لے سکتے۔',
  },
  ATTEMPT_TOO_SHORT: {
    en: 'Describe what you tried and what happened in a sentence or two (at least 30 characters), or paste the output you got.',
    ur: 'آپ نے کیا کوشش کی اور کیا ہوا، ایک دو جملوں میں لکھیں (کم از کم 30 حروف)، یا جو آؤٹ پٹ ملا وہ پیسٹ کریں۔',
  },
  DELETE_NOT_CONFIRMED: {
    en: 'Confirm with your password to delete your account.',
    ur: 'اکاؤنٹ حذف کرنے کے لیے اپنے پاس ورڈ سے تصدیق کریں۔',
  },
  ADMIN_CANNOT_SELF_DELETE: {
    en: 'A platform admin cannot delete their own account. Ask another admin to remove the admin role first.',
    ur: 'پلیٹ فارم ایڈمن اپنا اکاؤنٹ حذف نہیں کر سکتا۔ پہلے کسی دوسرے ایڈمن سے ایڈمن کا کردار ہٹوائیں۔',
  },
  ALREADY_DECIDED: {
    en: 'This has already been decided.',
    ur: 'اس کا فیصلہ پہلے ہی ہو چکا ہے۔',
  },
  CERTIFICATE_REVOKED: {
    en: 'This certificate has been revoked.',
    ur: 'یہ سرٹیفکیٹ منسوخ کر دیا گیا ہے۔',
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
