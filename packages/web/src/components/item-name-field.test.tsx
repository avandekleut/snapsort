import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ItemNameField } from './item-name-field';

const render = (label: string, unnamed: boolean) =>
  renderToStaticMarkup(
    <ItemNameField id="i1" label={label} unnamed={unnamed} onName={() => {}} />,
  );

/** Inside the field's label, so that tapping it puts the cursor in the field. */
const inLabel = (html: string) => /<label[\s\S]*<\/label>/.exec(html)![0];

describe('ItemNameField', () => {
  it('shows a pencil after a name, and no "Add a name"', () => {
    const html = inLabel(render('Azul', false));
    expect(html).toMatch(/<input[^>]*value="Azul"[\s\S]*lucide-pencil/);
    expect(html).not.toContain('Add a name');
  });

  it('asks an unnamed row for a name instead of showing the pencil', () => {
    const html = inLabel(render('Item 5', true));
    expect(html).toMatch(/<input[^>]*placeholder="Item 5"[\s\S]*Add a name/);
    expect(html).toContain('value=""');
    expect(html).not.toContain('lucide-pencil');
    expect(html).not.toContain('dashed');
  });
});
