import { normalizeMeetingUrl } from '../../src/utils/meetingUrl';

describe('normalizeMeetingUrl', () => {
  test.each([
    ['https://meet.google.com/abc-defg-hij', 'https://meet.google.com/abc-defg-hij'],
    ['  https://meet.google.com/abc-defg-hij  ', 'https://meet.google.com/abc-defg-hij'],
    ['https://zoom.us/j/123456789', 'https://zoom.us/j/123456789'],
    ['https://us02web.zoom.us/j/123456789?pwd=abc', 'https://us02web.zoom.us/j/123456789?pwd=abc'],
    ['https://MEET.GOOGLE.COM/abc-defg-hij', 'https://meet.google.com/abc-defg-hij'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeMeetingUrl(input)).toBe(expected);
  });

  test.each([
    'http://meet.google.com/abc-defg-hij', // not https
    'https://meet.google.com', // no meeting path
    'https://zoom.us/',
    'https://meet.google.com.evil.com/abc',
    'https://evilzoom.us/j/1',
    'https://meet.google.com@evil.com/abc',
    'https://meet.skillhood.app/abc',
    'javascript:alert(1)',
    'not a url',
    '',
  ])('rejects %s', (input) => {
    expect(normalizeMeetingUrl(input)).toBeNull();
  });
});
