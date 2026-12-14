/**
 * Email parsing shared by the web app and the server. Keep this file free of
 * Node-only imports: the web app imports it through the `@packages/infrastructure/email`
 * subpath, so that the package's root barrel (winston, the rate limiter) stays out of
 * the browser bundle.
 */

/** A lowercased, validated address. Only the functions in this file produce one. */
export type Email = string & { readonly __brand: 'Email' };

// Characters that can never be part of an address we accept, but that commonly wrap
// one when it is copied out of a mail client: `"a@b.com"`, `<a@b.com>`,
// `Name, <"a@b.com">`, `mailto:a@b.com`, `(a@b.com)`, `[a@b.com]`.
// The apostrophe is deliberately absent: it is legal in the local part (o'brien@…).
const WRAP = String.raw`\s<>"(),;:\[\]`;
const LOCAL = `[^${WRAP}@]+`;
const LABEL = `[^${WRAP}@.']+`;
const ADDRESS = `${LOCAL}@${LABEL}(?:\\.${LABEL})+`;

// An address must start at the beginning of the text or right after a wrapping
// character, and end at the end of the text or right before one (or a trailing
// period or apostrophe). Without those edges, `a@b@c.com` would yield `b@c.com`.
// Not exported: a global regex is stateful under `.test()` and `.exec()`. `matchAll`
// works on a copy, so it is safe.
const EMAIL_IN_TEXT = new RegExp(`(?:^|[${WRAP}])(${ADDRESS})(?=$|[${WRAP}.'])`, 'g');

// Zero-width characters that ride along in text copied from chat apps. `\s` does not
// cover them, and left in they create look-alike duplicates.
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

const MAX_LENGTH = 254;

/**
 * Every distinct address found in `text`, lowercased, in order of appearance.
 * Use for paste fields that take several recipients.
 *
 * @example
 * extractEmails('a@b.com; "Kahlil" <K@Gmail.com>'); // ['a@b.com', 'k@gmail.com']
 */
export const extractEmails = (text: string): Email[] => {
  const found = new Set<string>();
  for (const match of text.replace(INVISIBLE, '').matchAll(EMAIL_IN_TEXT)) {
    // A leading apostrophe is a wrapping quote ('a@b.com'), not part of the address.
    const address = match[1].replace(/^'+/, '').toLowerCase();
    if (address.startsWith('@') || address.length > MAX_LENGTH) {
      continue;
    }
    found.add(address);
  }
  return Array.from(found) as Email[];
};

/**
 * The single address in `input`, dropping whatever surrounds it (quotes, angle
 * brackets, a display name, `mailto:`, a trailing period).
 *
 * Returns `undefined` when `input` holds no address, or more than one: with two
 * candidates there is no safe way to pick. Use for one pasted recipient.
 *
 * @example
 * extractEmail('"Harik, Kahlil" <Harik.Kahlil@Gmail.com>'); // 'harik.kahlil@gmail.com'
 * extractEmail('a@b.com, c@d.org'); // undefined
 */
export const extractEmail = (input: string): Email | undefined => {
  const found = extractEmails(input);
  return found.length === 1 ? found[0] : undefined;
};

/**
 * Strict: `value` must be an address and nothing else, apart from surrounding
 * whitespace and letter case. Use where a person types their own address (signup,
 * login, reset) and at every server write and lookup. Rejects instead of salvaging.
 *
 * @example
 * parseEmail(' Imadfas@icloud.com '); // 'imadfas@icloud.com'
 * parseEmail('<a@b.com>'); // undefined
 */
export const parseEmail = (value: unknown): Email | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }
  const cleaned = value.replace(INVISIBLE, '').trim().toLowerCase();
  const found = extractEmails(cleaned);
  return found.length === 1 && found[0] === cleaned ? found[0] : undefined;
};
