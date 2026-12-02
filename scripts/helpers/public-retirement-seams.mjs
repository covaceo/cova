import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Reconstruct only the reviewed retirement edits before applying older frozen-source checks.
const seams = JSON.parse(readFileSync(new URL('../fixtures/public-retirement-seams.json', import.meta.url), 'utf8'));
export function beforePublicRetirement(path, source) {
  if (!Object.hasOwn(seams, path)) return source;
  let value = source.replaceAll('\r\n', '\n');
  for (const { current, previous } of seams[path]) {
    assert.equal(value.split(current).length, 2, `Missing or changed retirement seam: ${path}`);
    value = value.replace(current, () => previous);
  }
  return value;
}
