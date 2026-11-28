import assert from 'node:assert/strict';
import test from 'node:test';
import { visibleWidth } from '@earendil-works/pi-tui';
import { FooterSlot, joinSegments, slotForms, withForms, withSlot } from '#lib/ui-override/footer-slot.ts';

const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '').replace(/\x1b\]8;[^\x07]*\x07/g, '');

test('withSlot: right-aligned on the first line, GAP columns kept free, unchanged without room', () => {
  assert.equal(strip(withSlot('~/calliopi (main)', 'onto o/r#4 open', 60)), `~/calliopi (main)${' '.repeat(60 - 17 - 15)}onto o/r#4 open`);
  assert.equal(withSlot('x'.repeat(44), 'onto o/r#4 open', 60), 'x'.repeat(44), '44 + 15 + 2 > 60');
  assert.equal(strip(withSlot('x'.repeat(43), 'onto o/r#4 open', 60)).length, 60, '43 + 2 + 15 = 60');
  assert.equal(withSlot('~/r', '', 60), '~/r');
  // Trailing padding (also inside styles) does not count as text.
  assert.equal(strip(withSlot('\x1b[2m~/r (main)     \x1b[22m', 'S', 20)), `~/r (main)${' '.repeat(9)}S`);
  assert.equal(visibleWidth(withSlot('\x1b[2m~/r\x1b[22m', '\x1b[1mS\x1b[0m', 10)), 10);
  assert.equal(joinSegments(new Map([['b', 'B'], ['a', 'A']])), 'A  B');
});

class Footer {
  lines = ['~/calliopi (main)', 'stats                                         demo • medium'];
  render(_width: number) { return this.lines; }
}

test('mount wraps the footer render, set redraws, unmount restores it', () => {
  const original = Footer.prototype.render;
  const redraws: unknown[] = [];
  const ui = { setStatus: (k: string, t: string | undefined) => redraws.push([k, t]) };
  const footer = new Footer();
  const slot = new FooterSlot(Footer);
  slot.mount(ui);
  assert.equal(slot.mounted, true);
  assert.deepEqual(footer.render(60), footer.lines, 'nothing set yet');
  slot.set('b', 'onto o/r#4 open');
  const rows = footer.render(60).map(strip);
  assert.equal(rows[0], `~/calliopi (main)${' '.repeat(60 - 17 - 15)}onto o/r#4 open`);
  assert.equal(rows[1], footer.lines[1], 'the stats line is untouched');
  assert.notEqual(footer.render(60), footer.lines, 'a new array; the footer output is not modified');
  assert.deepEqual(footer.lines[0], '~/calliopi (main)');
  footer.lines = ['~/' + 'x'.repeat(45), footer.lines[1]!];
  assert.equal(footer.render(60).some((l) => l.includes('onto')), false, 'no room');
  slot.set('b', undefined);
  footer.lines = ['~/r', footer.lines[1]!];
  assert.equal(footer.render(60).some((l) => l.includes('onto')), false, 'no segments');
  assert.ok(redraws.length >= 3 && redraws.every((r) => JSON.stringify(r) === JSON.stringify(['calliopi-footer-slot', undefined])));
  slot.unmount();
  assert.equal(Footer.prototype.render, original);
  assert.equal(slot.mounted, false);
  slot.set('b', 'x');
  assert.deepEqual(footer.render(60), footer.lines, 'unmounted: no slot');
});

test('a second mount (reload) does not wrap twice', () => {
  const original = Footer.prototype.render;
  const ui = { setStatus() {} };
  const a = new FooterSlot(Footer); a.mount(ui);
  const wrapped = Footer.prototype.render;
  const b = new FooterSlot(Footer); b.mount(ui);
  assert.equal(Footer.prototype.render, wrapped);
  b.set('k', 'S');
  assert.ok(strip(new Footer().render(60)[0]!).endsWith('S'), 'the newest slot draws');
  b.unmount();
  assert.equal(Footer.prototype.render, original);
  a.unmount();
});

test('narrower forms are drawn when the widest does not fit', () => {
  const forms = slotForms(new Map([['b', ['onto o/r#4 open', 'r#4 open', '#4 open']], ['a', ['A']]]));
  assert.deepEqual(forms, ['A  onto o/r#4 open', 'A  r#4 open', 'A  #4 open']);
  const first = '~/' + 'x'.repeat(38);                    // 40 columns of text
  assert.match(strip(withForms(first, forms, 60)), /A {2}onto o\/r#4 open$/);
  assert.match(strip(withForms(first, forms, 55)), /A {2}r#4 open$/);
  assert.match(strip(withForms(first, forms, 52)), /A {2}#4 open$/);
  assert.equal(withForms(first, forms, 51), first, 'none fits: unchanged');
  const ui = { setStatus() {} };
  class F { render(_w: number) { return [first, 'stats']; } }
  const slot = new FooterSlot(F); slot.mount(ui);
  slot.set('b', ['onto o/r#4 open', 'r#4 open']);
  assert.match(strip(new F().render(55)[0]!), / r#4 open$/);
  assert.match(strip(new F().render(60)[0]!), /onto o\/r#4 open$/);
  slot.unmount();
});
