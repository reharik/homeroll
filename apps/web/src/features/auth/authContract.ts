// Hand-authored REST contract for the unified auth flow (email → code → password).
//
// Auth is REST (Koa `/auth/*`), NOT GraphQL — there is no SDL/codegen for it. These
// types are the contract both the frontend and backend honor, the same way we'd build
// against a GraphQL contract before the resolver exists. Keep them in sync with the
// backend controllers by hand.

// ---------------------------------------------------------------------------
// Route paths — the ONE place auth path strings live. Do not scatter literals.
//
// ⚠️ These two endpoints are freshly written on the backend and may not be wired to
// routes yet (authRouter.ts currently has login/signup/logout/forgot-password/
// reset-password/publicAccess/me). Confirm the real paths with the backend and change
// them here — every call site reads from this constant, so it's a one-line fix.
// ---------------------------------------------------------------------------
export const AUTH_ROUTES = {
  // Existence-blind: request a verification code for an email. Never mints users.
  emailVerification: '/auth/email-verification',
  // Verifies the code AND sets the password in one call; server sets the session cookie.
  setPassword: '/auth/set-password',
} as const;

// ---------------------------------------------------------------------------
// email-verification endpoint — the existence-blind door.
// HTTP 200 with this shape whether the email is new or already an account. The one
// exception is a malformed address: HTTP 400 `{ error: 'INVALID_EMAIL' }`, decided from
// the input alone before any lookup, so it says nothing about existence.
// ---------------------------------------------------------------------------
export interface EmailVerificationRequest {
  email: string;
}

export interface EmailVerificationResponse {
  message: string;
}

// ---------------------------------------------------------------------------
// set-password endpoint — verifies the code AND sets the password in ONE call.
// The `firstName`/`lastName`/`phone`/`smsOptIn` fields are sent by the SIGNUP door
// only; the forgot-password door sends none. The door the user chose carries the
// create-vs-reset intent — never a response field (that would leak existence).
// ---------------------------------------------------------------------------
export interface SetPasswordRequest {
  email: string;
  code: string;
  password: string;
  firstName?: string; // signup door only
  lastName?: string; // signup door only
  phone?: string; // optional
  smsOptIn?: boolean; // optional
}

// SUCCESS: HTTP 200. Server sets an httpOnly `token` cookie (the FE cannot read it).
// Treat 200 as "logged in".
export interface SetPasswordSuccess {
  message: string;
  email: string;
}

// FAILURE (code-level only, safe to surface): HTTP 400.
// NAME_REQUIRED: the code was valid but the account has no name yet (a brand-new email or
// an invited account that never set one), so activation needs first/last name. Surfaced
// only after a valid mailed code, so it leaks no existence beyond what the inbox proves.
// INVALID_EMAIL: the address itself is malformed. Decided from the input alone, so it
// leaks nothing.
export type SetPasswordErrorReason =
  'INVALID_CODE' | 'EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'NAME_REQUIRED' | 'INVALID_EMAIL';

export interface SetPasswordError {
  error: SetPasswordErrorReason;
}

// ---------------------------------------------------------------------------
// Client-side result shapes (discriminated). The client normalizes transport +
// existence-blind responses into these so call sites never inspect HTTP status.
// ---------------------------------------------------------------------------
export type EmailVerificationResult =
  | { ok: true; message: string }
  // Never an existence signal. INVALID_EMAIL: the address is malformed (safe to say so).
  // UNAVAILABLE: the network/server broke — not "no account". Callers must not infer
  // account existence from either.
  | { ok: false; reason: 'INVALID_EMAIL' | 'UNAVAILABLE' };

export type SetPasswordResult =
  | { ok: true; email: string }
  // Code-level failure, safe to surface with friendly copy. Route the user back to
  // the code step; do not dump them out.
  | { ok: false; reason: SetPasswordErrorReason };
