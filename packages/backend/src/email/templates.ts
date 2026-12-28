import {
  renderHtml,
  renderText,
  type EmailContent,
  type RenderedEmail,
} from './layout';

/** Control characters out of anything that goes into a mail header. */
export const oneLine = (s: string) =>
  s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function ordinal(n: number): string {
  const rest = n % 100;
  if (rest >= 11 && rest <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

function build(subject: string, content: EmailContent): RenderedEmail {
  return {
    subject: oneLine(subject),
    html: renderHtml(content),
    text: renderText(content),
  };
}

/** "1234 5678" from the 8-digit code. */
export const spacedCode = (code: string) =>
  `${code.slice(0, 4)} ${code.slice(4)}`;

export function signInEmail(a: {
  appUrl: string;
  url: string;
  code: string;
  minutes: number;
}): RenderedEmail {
  const code = spacedCode(a.code);
  return build(`Your snapsort code: ${code}`, {
    appUrl: a.appUrl,
    preheader: `Your code is ${code}. It works once, for ${a.minutes} minutes.`,
    heading: 'Sign in to snapsort',
    paragraphs: ['Your code:'],
    code,
    button: { label: 'Sign in', href: a.url },
    notes: [
      'Tap the button in the same browser where you asked to sign in. On another device, or if the link says it is the wrong browser, type the code into the browser where you asked instead.',
      `The link and the code work once, for ${a.minutes} minutes. Never give the code to anyone: we will never ask for it.`,
    ],
    footer:
      'You’re getting this because someone asked to sign in to snapsort with this address. If that wasn’t you, ignore it.',
  });
}

export function inviteEmail(a: {
  appUrl: string;
  who: string;
  listName: string;
  itemCount: number;
  url: string;
}): RenderedEmail {
  const items = plural(a.itemCount, 'item');
  const headline = `${a.who} invited you to rank ${a.listName}`;
  return build(`${headline} · ${items}`, {
    appUrl: a.appUrl,
    preheader: `${items} to rank.`,
    heading: headline,
    paragraphs: [`${items} to rank. It takes a few minutes.`],
    button: { label: 'Open the list', href: a.url },
    notes: [
      'Opening the link doesn’t sign you in or tell anyone your email address; it only shows you the list.',
    ],
    footer: `You’re getting this because ${a.who} invited this address to ${a.listName}. If you weren’t expecting it, ignore it.`,
  });
}

/** What the group result means for one person. */
export type ResultsFor =
  | {
      kind: 'draft';
      /** Items they got, best first. `rank` is the choice number they ranked it at. */
      got: { label: string; rank: number | null }[];
    }
  | { kind: 'pick'; label: string; tied?: boolean }
  | { kind: 'shortlist'; labels: string[] };

export function resultsEmail(a: {
  appUrl: string;
  listName: string;
  owner: string;
  url: string;
  stopUrl: string;
  result: ResultsFor;
}): RenderedEmail {
  const r = a.result;
  let line: string;
  if (r.kind === 'draft') {
    const got = r.got.map(
      (g) => `${g.label}${g.rank ? ` (your ${ordinal(g.rank)} choice)` : ''}`,
    );
    line =
      got.length === 0
        ? 'You didn’t get an item this time.'
        : `You got ${got.length === 1 ? got[0] : `${got.slice(0, -1).join(', ')} and ${got[got.length - 1]}`}.`;
  } else if (r.kind === 'pick') {
    line = r.tied
      ? `The group is tied at the top, including ${r.label}.`
      : `The group picked ${r.label}.`;
  } else {
    line = `The group’s shortlist: ${r.labels.join(', ')}.`;
  }
  return build(`Results are in for ${a.listName}`, {
    appUrl: a.appUrl,
    preheader: line,
    heading: `Results are in for ${a.listName}`,
    paragraphs: [`${a.owner} shared the results.`, line],
    button: { label: 'See results', href: a.url },
    footer: `You’re getting this because you’re on ${a.listName}.`,
    stop: { label: 'Stop emails about this list', href: a.stopUrl },
  });
}

export function reminderEmail(a: {
  appUrl: string;
  listName: string;
  owner: string;
  percent: number;
  url: string;
  stopUrl: string;
}): RenderedEmail {
  const state =
    a.percent <= 0
      ? 'You haven’t started yet.'
      : `You’re ${Math.min(100, a.percent)}% done.`;
  return build(`${a.owner} is waiting on your ranking for ${a.listName}`, {
    appUrl: a.appUrl,
    preheader: state,
    heading: `Your ranking for ${a.listName}`,
    paragraphs: [`${a.owner} is waiting on your ranking for ${a.listName}.`, state],
    button: { label: 'Continue ranking', href: a.url },
    footer: `You’re getting this because you’re on ${a.listName}.`,
    stop: { label: 'Stop emails about this list', href: a.stopUrl },
  });
}
