// Keep the existing public release gate, now testing retirement in the actual app.
import test from 'node:test';

test('removed public Passport showcase and offers stay absent across the customer journey', async () => {
  await import('./public-passport-retirement-browser.mjs');
});
