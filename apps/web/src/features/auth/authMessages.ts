import type { EmailVerificationResult, SetPasswordErrorReason } from './authContract';

// Shown when the server rejects the address as malformed. Judged from the input alone,
// so it reveals nothing about whether an account exists.
export const INVALID_EMAIL_MESSAGE = "That doesn't look like a valid email address.";

// Friendly copy for the code-level set-password failures. Shared by BOTH doors so the
// mapping can't drift — identical response → identical message, per the existence-blind
// guardrail. These reasons are code-level (never existence signals), so surfacing them
// is safe. Route the user back to the code step; never dump them out.
const SET_PASSWORD_ERROR_COPY: Record<SetPasswordErrorReason, string> = {
  INVALID_CODE: "That code isn't right.",
  // TODO(ticket): EXPIRED is unreachable — the backend's `getValidVerification` filters on
  // `expires_at > now()`, so an expired code returns no row and collapses to INVALID_CODE; the
  // server never emits EXPIRED. Either surface a distinct expired state server-side or delete this.
  EXPIRED: 'Code expired — resend.',
  TOO_MANY_ATTEMPTS: 'Too many tries — resend a new code.',
  // Screens that support the in-place name reveal key off the NAME_REQUIRED reason and
  // render their own inline prompt; this is the fallback for any screen that just shows copy.
  NAME_REQUIRED: 'We just need your name to finish setting up your account.',
  INVALID_EMAIL: INVALID_EMAIL_MESSAGE,
};

export const setPasswordErrorMessage = (reason: SetPasswordErrorReason): string =>
  SET_PASSWORD_ERROR_COPY[reason];

// Generic, existence-blind fallback for a transport/server fault on the request-code
// call. Says nothing about whether an account exists.
export const REQUEST_CODE_FAILURE_MESSAGE =
  'Something went wrong sending your code. Please try again.';

export const requestCodeErrorMessage = (
  result: Extract<EmailVerificationResult, { ok: false }>,
): string =>
  result.reason === 'INVALID_EMAIL' ? INVALID_EMAIL_MESSAGE : REQUEST_CODE_FAILURE_MESSAGE;

// Neutral confirmation shown after the code is sent, identical for every email.
export const CODE_SENT_MESSAGE = 'If we can reach that email, a 6-digit code is on its way.';
