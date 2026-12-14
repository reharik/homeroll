import { extractEmail } from './emailHelpers';

describe('extractEmail', () => {
  it.each([
    ['harik.kahlil@gmail.com', 'harik.kahlil@gmail.com'],
    ['  Harik.Kahlil@Gmail.COM  ', 'harik.kahlil@gmail.com'],
    ['"harik.kahlil@gmail.com"', 'harik.kahlil@gmail.com'],
    ["'harik.kahlil@gmail.com'", 'harik.kahlil@gmail.com'],
    ['<harik.kahlil@gmail.com>', 'harik.kahlil@gmail.com'],
    ['<"harik.kahlil@gmail.com">', 'harik.kahlil@gmail.com'],
    ['kahlil harik, <"harik.kahlil@gmail.com">', 'harik.kahlil@gmail.com'],
    ['"Harik, Kahlil" <harik.kahlil@gmail.com>', 'harik.kahlil@gmail.com'],
    ['mailto:harik.kahlil@gmail.com', 'harik.kahlil@gmail.com'],
    ['(harik.kahlil@gmail.com)', 'harik.kahlil@gmail.com'],
    ['harik.kahlil@gmail.com.', 'harik.kahlil@gmail.com'],
    ['harik.kahlil@gmail.com,', 'harik.kahlil@gmail.com'],
    ['first+tag@sub.example.co.uk', 'first+tag@sub.example.co.uk'],
  ])('extracts %s', (input, expected) => {
    expect(extractEmail(input)).toBe(expected);
  });

  it.each([
    [''],
    ['   '],
    ['kahlil harik'],
    ['harik.kahlil'],
    ['harik.kahlil@gmail'],
    ['@gmail.com'],
    ['harik@@gmail.com'],
    ['a@x.com b@y.com'],
    ['a@x.com, b@y.com'],
  ])('rejects %j', (input) => {
    expect(extractEmail(input)).toBeUndefined();
  });
});
