import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SignInForm } from './sign-in-form';

const emailField = (html: string) =>
  /<input[^>]*type="email"[^>]*>/.exec(html)![0];

describe('SignInForm', () => {
  it('starts with the address it is given, still editable', () => {
    const field = emailField(
      renderToStaticMarkup(<SignInForm defaultEmail="sam@example.test" />),
    );
    expect(field).toContain('value="sam@example.test"');
    expect(field).not.toMatch(/readonly|disabled/i);
  });

  it('starts empty without one', () => {
    const field = emailField(renderToStaticMarkup(<SignInForm />));
    expect(field).toContain('value=""');
  });
});
