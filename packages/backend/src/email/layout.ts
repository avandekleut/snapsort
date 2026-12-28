/**
 * The one shell every email uses: a single narrow column, inline styles, a
 * plain-text twin. Email clients need literal hex, so the colours below are
 * the app's tokens (web/src/index.css) converted from oklch.
 */

const LIGHT = {
  /** --background */
  page: '#fcfaf6',
  /** --card */
  card: '#ffffff',
  /** --foreground */
  ink: '#171a24',
  /** --muted-foreground */
  muted: '#646975',
  /** --border */
  hairline: '#e1ded7',
  /** --primary and --primary-foreground */
  accent: '#555de3',
  accentInk: '#ffffff',
  /** --accent: the code box */
  tint: '#e0e6ff',
} as const;

const DARK = {
  page: '#0f1118',
  card: '#191d27',
  ink: '#f1eee7',
  muted: '#999eab',
  hairline: '#2f333d',
  accent: '#8393ff',
  accentInk: '#080b14',
  tint: '#262c4a',
} as const;

const FONT =
  "system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

/** HTML-escapes text (also safe inside a double-quoted attribute). */
export function esc(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface EmailContent {
  /** The origin of the site, for the logo. */
  appUrl: string;
  /** Hidden preview text some clients show after the subject. */
  preheader?: string;
  heading: string;
  /** Plain paragraphs. */
  paragraphs: string[];
  /** A short secret shown large (the sign-in code). */
  code?: string;
  /** The one button. Its raw link is printed under it. */
  button?: { label: string; href: string };
  /** Small print under the button. */
  notes?: string[];
  /** Why this was sent; the last line of the email. */
  footer: string;
  /** Only on emails a person can opt out of. */
  stop?: { label: string; href: string };
}

const DARK_CSS = `
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    @media (prefers-color-scheme: dark) {
      .em-page { background-color: ${DARK.page} !important; }
      .em-card { background-color: ${DARK.card} !important; border-color: ${DARK.hairline} !important; }
      .em-ink { color: ${DARK.ink} !important; }
      .em-muted, .em-muted a { color: ${DARK.muted} !important; }
      .em-accent { color: ${DARK.accent} !important; }
      .em-tint { background-color: ${DARK.tint} !important; }
      .em-button { background-color: ${DARK.accent} !important; }
      .em-button a { color: ${DARK.accentInk} !important; }
      .em-rule { border-color: ${DARK.hairline} !important; }
    }
    [data-ogsb] .em-page { background-color: ${DARK.page} !important; }
    [data-ogsb] .em-card { background-color: ${DARK.card} !important; }
    [data-ogsb] .em-tint { background-color: ${DARK.tint} !important; }
    [data-ogsb] .em-button { background-color: ${DARK.accent} !important; }
    [data-ogsc] .em-ink { color: ${DARK.ink} !important; }
    [data-ogsc] .em-muted, [data-ogsc] .em-muted a { color: ${DARK.muted} !important; }
    [data-ogsc] .em-accent { color: ${DARK.accent} !important; }
    [data-ogsc] .em-button a { color: ${DARK.accentInk} !important; }
    @media only screen and (max-width: 480px) {
      .em-pad { padding-left: 20px !important; padding-right: 20px !important; }
    }`;

/** The HTML part. Every interpolated string is escaped here. */
export function renderHtml(c: EmailContent): string {
  const p = (text: string) =>
    `<p class="em-ink" style="margin:0 0 16px;font-size:16px;line-height:1.5;color:${LIGHT.ink};">${esc(text)}</p>`;
  const code = c.code
    ? `<div class="em-tint" style="margin:8px 0 24px;padding:18px 12px;background-color:${LIGHT.tint};border-radius:10px;text-align:center;"><span class="em-accent" style="font-family:${MONO};font-size:32px;line-height:1.2;font-weight:700;letter-spacing:4px;color:${LIGHT.accent};white-space:nowrap;">${esc(c.code)}</span></div>`
    : '';
  const button = c.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 12px;"><tr><td class="em-button" align="center" bgcolor="${LIGHT.accent}" style="background-color:${LIGHT.accent};border-radius:10px;"><a href="${esc(c.button.href)}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:16px;font-weight:600;line-height:1.2;color:${LIGHT.accentInk};text-decoration:none;border-radius:10px;">${esc(c.button.label)}</a></td></tr></table>
              <p class="em-muted" style="margin:0 0 16px;font-size:13px;line-height:1.5;color:${LIGHT.muted};word-break:break-all;">Or paste this link into your browser:<br><a href="${esc(c.button.href)}" class="em-accent" style="color:${LIGHT.accent};">${esc(c.button.href)}</a></p>`
    : '';
  const notes = (c.notes ?? [])
    .map(
      (n) =>
        `<p class="em-muted" style="margin:0 0 12px;font-size:13px;line-height:1.5;color:${LIGHT.muted};">${esc(n)}</p>`,
    )
    .join('\n              ');
  const stop = c.stop
    ? ` <a href="${esc(c.stop.href)}" class="em-muted" style="color:${LIGHT.muted};text-decoration:underline;">${esc(c.stop.label)}</a>`
    : '';
  const logo = `${c.appUrl.replace(/\/$/, '')}/email-logo.png`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${esc(c.heading)}</title>
  <style>${DARK_CSS}
  </style>
</head>
<body class="em-page" style="margin:0;padding:0;background-color:${LIGHT.page};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(c.preheader ?? c.heading)}</div>
  <table role="presentation" class="em-page" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${LIGHT.page}" style="background-color:${LIGHT.page};">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
          <tr>
            <td style="padding:0 4px 16px;font-family:${FONT};">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                <td style="vertical-align:middle;padding-right:8px;"><img src="${esc(logo)}" width="32" height="32" alt="" style="display:block;border:0;"></td>
                <td style="vertical-align:middle;font-family:${FONT};font-size:22px;font-weight:700;letter-spacing:-0.3px;"><span class="em-ink" style="color:${LIGHT.ink};">snap</span><span class="em-accent" style="color:${LIGHT.accent};">sort</span></td>
              </tr></table>
            </td>
          </tr>
          <tr>
            <td class="em-card em-pad" bgcolor="${LIGHT.card}" style="background-color:${LIGHT.card};border:1px solid ${LIGHT.hairline};border-radius:14px;padding:28px 28px 16px;font-family:${FONT};">
              <h1 class="em-ink" style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:700;color:${LIGHT.ink};">${esc(c.heading)}</h1>
              ${c.paragraphs.map(p).join('\n              ')}
              ${code}
              ${button}
              ${notes}
            </td>
          </tr>
          <tr>
            <td class="em-pad" style="padding:16px 8px 0;font-family:${FONT};">
              <p class="em-muted" style="margin:0;font-size:12px;line-height:1.5;color:${LIGHT.muted};">${esc(c.footer)}${stop}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

/** The plain-text part: the same content, no markup. */
export function renderText(c: EmailContent): string {
  const lines: string[] = [c.heading, ''];
  for (const p of c.paragraphs) lines.push(p, '');
  if (c.code) lines.push(c.code, '');
  if (c.button) lines.push(`${c.button.label}: ${c.button.href}`, '');
  for (const n of c.notes ?? []) lines.push(n, '');
  lines.push('--', c.footer);
  if (c.stop) lines.push(`${c.stop.label}: ${c.stop.href}`);
  return lines.join('\n') + '\n';
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}
