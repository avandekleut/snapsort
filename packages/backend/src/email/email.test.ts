import { describe, expect, it } from 'vitest';
import { esc, renderHtml, renderText } from './layout';
import {
  inviteEmail,
  ordinal,
  reminderEmail,
  resultsEmail,
  signInEmail,
} from './templates';

const appUrl = 'http://localhost:5183';

describe('esc', () => {
  it('escapes markup and quotes', () => {
    expect(esc(`<img src="x" onerror='a'>&`)).toBe(
      '&lt;img src=&quot;x&quot; onerror=&#39;a&#39;&gt;&amp;',
    );
  });
});

describe('the shell', () => {
  const nasty = '<script>alert(1)</script>"&';
  const content = {
    appUrl,
    heading: nasty,
    paragraphs: [nasty],
    code: nasty,
    button: { label: nasty, href: `http://x.test/?a="1"&b=<2>` },
    notes: [nasty],
    footer: nasty,
    stop: { label: nasty, href: 'http://x.test/stop?t="1"' },
  };

  it('escapes every interpolated string', () => {
    const html = renderHtml(content);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('a="1"');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('has a dark mode, a logo from the site origin and a raw link', () => {
    const html = renderHtml(content);
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('data-ogsc');
    expect(html).toContain(`src="${appUrl}/email-logo.png"`);
    expect(html).toContain('Or paste this link');
  });

  it('keeps the plain text free of markup', () => {
    const text = renderText({ ...content, heading: 'Hi' });
    expect(text).toContain('http://x.test/stop?t="1"');
    expect(text).not.toMatch(/<(p|a|table)\b/);
  });
});

describe('the emails', () => {
  it('sign-in leads with the code in the subject', () => {
    const m = signInEmail({
      appUrl,
      url: 'http://localhost:5183/api/auth/verify?token=abc',
      code: '12345678',
      minutes: 15,
    });
    expect(m.subject).toBe('Your snapsort code: 1234 5678');
    expect(m.text).toMatch(/^1234 5678$/m);
    expect(m.text).toContain('Sign in: http://localhost:5183/api/auth/verify');
    expect(m.html).toContain('1234 5678');
    expect(m.html).not.toContain('Stop emails');
    expect(m.text).not.toContain('Stop emails');
  });

  it('invite keeps the old subject and has no opt-out', () => {
    const m = inviteEmail({
      appUrl,
      who: 'Alex',
      listName: 'Lego night',
      itemCount: 1,
      url: 'http://localhost:5183/j/k7m3x-q9tfa',
    });
    expect(m.subject).toBe('Alex invited you to rank Lego night · 1 item');
    expect(m.text).toContain(
      'Open the list: http://localhost:5183/j/k7m3x-q9tfa',
    );
    expect(m.text).not.toContain('Stop emails');
  });

  it('strips line breaks from subjects', () => {
    const m = inviteEmail({
      appUrl,
      who: 'A\r\nBcc: x',
      listName: 'L',
      itemCount: 2,
      url: 'u',
    });
    expect(m.subject).not.toMatch(/[\r\n]/);
  });

  const base = {
    appUrl,
    listName: 'Lego night',
    owner: 'Alex',
    url: 'http://localhost:5183/lists/l',
    stopUrl: 'http://localhost:5183/api/mail/stop?t=z',
  };

  it('results: draft, pick and shortlist wording', () => {
    const draft = resultsEmail({
      ...base,
      result: {
        kind: 'draft',
        got: [
          { label: 'Castle', rank: 1 },
          { label: 'Dragon', rank: 3 },
        ],
      },
    });
    expect(draft.subject).toBe('Results are in for Lego night');
    expect(draft.text).toContain(
      'You got Castle (your 1st choice) and Dragon (your 3rd choice).',
    );
    expect(draft.text).toContain('Stop emails about this list: http://');
    expect(draft.html).toContain('Stop emails about this list');
    expect(
      resultsEmail({ ...base, result: { kind: 'pick', label: 'Castle' } }).text,
    ).toContain('The group picked Castle.');
    expect(
      resultsEmail({
        ...base,
        result: { kind: 'shortlist', labels: ['A', 'B'] },
      }).text,
    ).toContain('shortlist: A, B.');
  });

  it('reminder says how far along they are', () => {
    const m = reminderEmail({ ...base, percent: 40 });
    expect(m.subject).toBe('Alex is waiting on your ranking for Lego night');
    expect(m.text).toContain('You’re 40% done.');
    expect(m.text).toContain('Continue ranking: ');
    expect(m.text).toContain('Stop emails about this list');
    expect(reminderEmail({ ...base, percent: 0 }).text).toContain(
      'haven’t started',
    );
  });

  it('ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '101st',
    ]);
  });
});
