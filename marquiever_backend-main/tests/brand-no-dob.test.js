import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.join(HERE, '..', '..', '..', 'frontend', 'src');

const stripComments = (s) => s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const { signupSchema } = await import('../src/modules/auth/auth.controller.js');

/**
 * Date of birth is a creator field.
 *
 * The frontend already asked for it only from creators; the backend still
 * required it from both, and the schema is `.strict()`. Brand registration was
 * therefore closed — a 422 naming a field that is not on the brand form — and
 * two further gates would have blocked brands even after that was fixed. All
 * three are covered here because they fail independently.
 */

const base = {
    verificationToken: 'v'.repeat(40),
    acceptedPolicies: ['terms-of-use'],
};

test('a brand can register without a date of birth', () => {
    const result = signupSchema.safeParse({
        ...base, role: 'brand', profile: { companyName: 'Acme Labs' },
    });

    assert.ok(result.success, result.success ? '' : JSON.stringify(
        result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    ));
});

test('a brand that sends a date of birth anyway is not rejected for it', () => {
    // `.strict()` refuses unknown keys, so the field has to remain *known*.
    const result = signupSchema.safeParse({
        ...base, role: 'brand', dob: '1990-01-01', ageDeclared18Plus: true,
    });
    assert.ok(result.success);
});

test('a creator still cannot register without one', () => {
    const result = signupSchema.safeParse({ ...base, role: 'creator' });
    assert.equal(result.success, false);

    const fields = result.error.issues.map((i) => i.path.join('.'));
    assert.ok(fields.includes('dob'), 'the error belongs on the date field');
    assert.ok(fields.includes('ageDeclared18Plus'));
});

test('a creator with a date of birth still registers', () => {
    assert.ok(signupSchema.safeParse({
        ...base, role: 'creator', dob: '2000-09-15', ageDeclared18Plus: true,
    }).success);
});

test('the under-18 check runs for creators only', () => {
    const src = readFileSync(
        path.join(HERE, '..', 'src', 'modules', 'auth', 'auth.controller.js'), 'utf8',
    );
    // isAdult(undefined) is false, so an unguarded call threw UNDER_18 at a company.
    assert.match(src, /role === 'creator' && !isAdult\(dob\)/);
});

test('a brand is not sent to the age declaration page', () => {
    const src = stripComments(readFileSync(
        path.join(HERE, '..', 'src', 'modules', 'auth', 'auth.service.js'), 'utf8',
    ));

    // /onboarding/age asks for a date of birth. Sending a brand there is a loop:
    // the page cannot produce the field the condition wants from that role.
    assert.match(
        src,
        /user\.role === 'creator' && \(!user\.dob \|\| !user\.ageDeclared18Plus\)/,
        'the age step must be creator-only',
    );
});

test('the compliance gate does not lock brands out of every deal action', () => {
    const src = stripComments(readFileSync(
        path.join(HERE, '..', 'src', 'middleware', 'policyGate.js'), 'utf8',
    ));

    // requireAdult is part of requireCompliance, which guards the deal routes.
    // With no dob on a brand it returned 403 AGE_DECLARATION_REQUIRED for
    // invitations, counters, escrow funding and approvals alike.
    assert.match(src, /user\.role === 'admin' \|\| user\.role === 'brand'/);
    assert.match(src, /export const requireCompliance = \[requireAdult,/,
        'this test only matters while requireAdult is in that list');
});

test('a brand account is stored with no age fields at all', () => {
    const src = stripComments(readFileSync(
        path.join(HERE, '..', 'src', 'modules', 'auth', 'auth.controller.js'), 'utf8',
    ));

    assert.ok(
        !/createAccount\(\{\s*\n?\s*verification, role, dob, ageDeclared18Plus: true/.test(src),
        'a brand must not be written with ageDeclared18Plus: true and no date behind it',
    );
    assert.match(src, /\.\.\.\(role === 'creator' \? \{ dob, ageDeclared18Plus: true \} : \{\}\)/);
});

test('the signup form asks for a date of birth from creators only', () => {
    const src = stripComments(readFileSync(
        path.join(FRONTEND, 'pages', 'auth', 'SignupPage.jsx'), 'utf8',
    ));

    assert.match(src, /role === 'creator' && \(\s*<CustomDatePicker/,
        'the picker is rendered for creators only');
    assert.match(src, /\.\.\.\(role === 'creator' && \{[\s\S]{0,120}?dob,/,
        'and sent for creators only');
});