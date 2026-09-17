import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', 'src');
const read = (rel) => readFileSync(path.join(SRC, rel), 'utf8');

/**
 * A creator's payout details must never reach a brand.
 *
 * The Bank & Payments section writes `payoutMethod` onto `CreatorProfile`, the
 * same document discovery serves to brands. That is a deliberate design — the
 * wallet already worked this way — but it means the *only* thing standing
 * between a brand and a creator's bank account is a projection on every read.
 *
 * A projection is easy to forget on a new endpoint, and the failure is silent:
 * the API returns more than it should and nothing errors. So this asserts both
 * that the projection excludes the right fields, and that every discovery read
 * which returns a creator profile actually applies it.
 */

test('the private-field projection excludes payout details', async (t) => {
  const source = read('modules/discovery/discovery.controller.js');

  const match = source.match(/const PRIVATE_CREATOR_FIELDS\s*=\s*'([^']+)'/);
  assert.ok(match, 'PRIVATE_CREATOR_FIELDS must exist');

  const excluded = match[1].split(/\s+/).filter(Boolean);

  await t.test('payoutMethod is excluded', () => {
    assert.ok(excluded.includes('-payoutMethod'),
      'a brand must never receive a creator bank account or UPI id');
  });

  await t.test('the other sensitive fields are still excluded', () => {
    for (const field of ['-pan', '-phone', '-email', '-kyc']) {
      assert.ok(excluded.includes(field), `${field} must stay excluded`);
    }
  });

  await t.test('every entry is an exclusion', () => {
    // Mongoose refuses a mixed inclusion/exclusion projection at runtime; one
    // stray field without its minus turns the whole thing into an inclusion
    // projection and the exclusions stop applying.
    for (const field of excluded) {
      assert.ok(field.startsWith('-'), `${field} must start with "-"`);
    }
  });
});

test('every discovery read that returns a creator applies the projection', async () => {
  const source = read('modules/discovery/discovery.controller.js');

  /*
    Each `CreatorProfile.find/findById/findOne` is checked against the ~200
    characters that follow it — long enough to span a chained `.select(...)`
    across line breaks. Two shapes are acceptable:

      .select(PRIVATE_CREATOR_FIELDS)   the projection
      .select('user')                   an id lookup that returns no profile
                                        data at all (save/unsave)
  */
  const calls = [...source.matchAll(/CreatorProfile\.(find|findById|findOne)\(/g)];
  assert.ok(calls.length >= 4, 'expected several creator reads to check');

  const offenders = [];
  for (const call of calls) {
    const after = source.slice(call.index, call.index + 240);
    const projected = after.includes('PRIVATE_CREATOR_FIELDS');
    const idOnly = /\.select\(\s*'user'\s*\)/.test(after);
    if (!projected && !idOnly) {
      offenders.push(source.slice(0, call.index).split('\n').length);
    }
  }

  assert.deepEqual(offenders, [],
    `CreatorProfile read(s) at line(s) ${offenders.join(', ')} return profile data `
    + 'without PRIVATE_CREATOR_FIELDS — a brand would receive payout details');
});

test('the payout endpoint is creator-only and authenticated', async (t) => {
  const routes = read('modules/wallet/wallet.routes.js');

  await t.test('the wallet router authenticates every route', () => {
    assert.match(routes, /router\.use\(authenticate\)/,
      'payout details must never be reachable unauthenticated');
  });

  await t.test('setting a payout method is a creator-only action', () => {
    const controller = read('modules/wallet/wallet.controller.js');
    const fn = controller.slice(controller.indexOf('export const setPayoutMethod ='));
    assert.match(fn.slice(0, 400), /role !== 'creator'/,
      'a brand must not be able to write a payout method');
  });
});

/**
 * The profile editor must not send payout details back on an ordinary save.
 *
 * `GET /me/profile` returns the whole creator document including
 * `payoutMethod`, and the obvious way to write a section is to spread the
 * loaded profile into the payload. That would put a bank account into the body
 * of every "save my bio" request — where it does not belong, and where it ends
 * up in request logs.
 */
test('PersonalInfo sends an explicit payload, not a spread of the profile', async () => {
  const section = readFileSync(
    path.join(HERE, '..', '..', '..', 'frontend', 'src', 'components', 'profile',
      'sections', 'PersonalInfo.jsx'),
    'utf8',
  );

  const save = section.slice(section.indexOf('api.updateCreator({'));
  const body = save.slice(0, save.indexOf('});'));

  assert.ok(!/\.\.\.form\b/.test(body),
    'spreading the loaded profile would send payoutMethod on every profile save');
  assert.ok(!/payoutMethod/.test(body),
    'payout details must only be sent by the Bank & Payments section');
});