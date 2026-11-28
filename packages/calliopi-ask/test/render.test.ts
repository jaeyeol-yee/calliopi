import assert from 'node:assert/strict';
import test from 'node:test';
import { visibleWidth } from '@earendil-works/pi-tui';
import { fromXml } from '#lib/layout/xml.ts';
import { asContainer, normalize } from '#lib/layout/tree.ts';
import { draw, split, heightAt, type Paint } from '#lib/layout/render.ts';

const tree = (src: string) => normalize(asContainer(fromXml(src).tree!));
const show = (src: string, width: number) => draw(tree(src), width).join('\n');

const SIMPLE = '<row><col flex="1" title="Nav"><list><item>Home</item><item>Reports</item><item>Settings</item></list></col><col flex="3"><text style="muted">Active users</text><text style="title">1,284</text><placeholder>line chart</placeholder></col></row>';
const DASH = '<row><col flex="1" title="Nav"><list><item>Home</item><item>Reports</item><item>Settings</item></list></col><col flex="3"><text style="title">Active users 1,284</text><row><col title="Signups"><text>312</text></col><col title="Churn"><text>2.1%</text></col></row></col></row>';
const ORDER = '<col title="Order"><table><tr><th>Item</th><th>Qty</th></tr><tr><td>Mug</td><td>2</td></tr><tr><td>티셔츠</td><td>1</td></tr></table><divider/><field label="Total">$34</field><row><input>Coupon</input><button>Pay</button></row></col>';

test('split: flex shares, leftovers to the largest flex first', () => {
  assert.deepEqual(split(59, [1, 3]), [14, 45]);
  assert.deepEqual(split(10, [1, 1, 1]), [4, 3, 3]);
  assert.deepEqual(split(10, [1, 2, 1]), [2, 6, 2]);
});

test('row at 60 columns: flex 1:3, boxes, boxes stretch to the row height', () => {
  assert.equal(show(SIMPLE, 60), [
    '┌ Nav ───────┐ Active users                                 ',
    '│ • Home     │ 1,284                                        ',
    '│ • Reports  │ ┌───────────────────────────────────────────┐',
    '│ • Settings │ │                line chart                 │',
    '└────────────┘ └───────────────────────────────────────────┘',
  ].join('\n'));
  assert.equal(show(DASH, 60), [
    '┌ Nav ───────┐ Active users 1,284                           ',
    '│ • Home     │ ┌ Signups ───────────┐ ┌ Churn ─────────────┐',
    '│ • Reports  │ │ 312                │ │ 2.1%               │',
    '│ • Settings │ └────────────────────┘ └────────────────────┘',
    '└────────────┘                                              ',
  ].join('\n'));
});

test('a row too narrow for a child becomes a column; inner rows that fit stay rows', () => {
  assert.equal(show(DASH, 40), [
    '┌ Nav ─────────────────────────────────┐',
    '│ • Home                               │',
    '│ • Reports                            │',
    '│ • Settings                           │',
    '└──────────────────────────────────────┘',
    '                                        ',
    'Active users 1,284                      ',
    '┌ Signups ─────────┐ ┌ Churn ──────────┐',
    '│ 312              │ │ 2.1%            │',
    '└──────────────────┘ └─────────────────┘',
  ].join('\n'));
});

test('table, divider, field, input and button; wide characters count two columns', () => {
  assert.equal(show(ORDER, 30), [
    '┌ Order ─────────────────────┐',
    '│ Item   │ Qty               │',
    '│ ───────┼────               │',
    '│ Mug    │ 2                 │',
    '│ 티셔츠 │ 1                 │',
    '│ ────────────────────────── │',
    '│ Total                  $34 │',
    '│ [ Coupon __ ] [ Pay ]      │',
    '└────────────────────────────┘',
  ].join('\n'));
});

test('every line is exactly the width, at any width', () => {
  for (const src of [SIMPLE, DASH, ORDER, '<row><text>아주 긴 한국어 문장이 좁은 칸에서 줄바꿈되는지 확인합니다</text><text align="right">right</text></row>']) {
    for (const w of [12, 20, 33, 47, 80, 120]) for (const l of draw(tree(src), w)) assert.equal(visibleWidth(l), w, `${w}: ${l}`);
  }
});

test('styles only colour', () => {
  const paint: Paint = (s, t) => `\x1b[${s.length}m${t}\x1b[0m`;
  const coloured = draw(tree(DASH), 60, paint).map((l) => l.replace(/\x1b\[\d+m/g, ''));
  assert.deepEqual(coloured, draw(tree(DASH), 60));
  assert.equal(heightAt(tree(DASH), 60), 5);
  assert.equal(heightAt(tree(DASH), 30), 10);
});
