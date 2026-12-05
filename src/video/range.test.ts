// Run: npx ts-node src/video/range.test.ts
import assert from 'assert';
import { parseRange } from './routes';

const SIZE = 1000;
const cases: [string | undefined, ReturnType<typeof parseRange>][] = [
  [undefined, null],
  ['bytes=0-99', { start: 0, end: 99 }],
  ['bytes=900-', { start: 900, end: 999 }],
  ['bytes=-500', { start: 500, end: 999 }],      // last 500 bytes
  ['bytes=-5000', { start: 0, end: 999 }],       // suffix longer than file
  ['bytes=900-5000', { start: 900, end: 999 }],  // end clamped to file
  ['bytes=5000-6000', 'unsatisfiable'],
  ['bytes=1000-', 'unsatisfiable'],
  ['bytes=-0', 'unsatisfiable'],
  ['bytes=abc', null],                           // malformed → whole file
  ['bytes=0-1,5-9', null],                       // multi-range → whole file
  ['items=0-5', null],
  ['bytes=50-10', null],
  ['bytes=-', null],
];

for (const [header, expected] of cases) {
  assert.deepStrictEqual(parseRange(header, SIZE), expected, `Range: ${header}`);
}
console.log(`parseRange: ${cases.length} cases passed`);
process.exit(0);
