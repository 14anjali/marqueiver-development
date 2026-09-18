import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', 'src');
const FRONTEND = path.join(HERE, '..', '..', '..', 'frontend', 'src');

const stripComments = (s) => s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

const code = (rel) => stripComments(readFileSync(path.join(SRC, rel), 'utf8'));
const jsx = (...p) => stripComments(readFileSync(path.join(FRONTEND, ...p), 'utf8'));

/** One function's body, anchored on its declaration, not on a call to it. */
const fn = (src, name) => {
    const m = new RegExp(`^(export )?(async )?function ${name}\\b`, 'm').exec(src);
    assert.ok(m, `${name} is gone`);
    const next = src.slice(m.index + 1).search(/^(export )?(async )?function \w/m);
    return next === -1 ? src.slice(m.index) : src.slice(m.index, m.index + 1 + next);
};

/** The body of one `export const x = catchAsync(...)` route handler. */
const handler = (src, name) => {
    const from = src.indexOf(`export const ${name} = `);
    assert.notEqual(from, -1, `${name} is gone`);
    const next = src.indexOf('\nexport ', from + 1);
    return src.slice(from, next === -1 ? src.length : next);
};

const {
    REVIEW_CRITERIA, LEGACY_BRAND_CRITERIA, REVIEW_CRITERION_LABELS,
} = await import('../src/models/Review.js');

const REVIEWS = code('modules/reviews/reviews.controller.js');
const REVIEW_MODEL = code('models/Review.js');
const COMPLETION = code('modules/deals/completion.service.js');
const ADMIN = code('modules/admin/admin.controller.js');
const CAMPAIGNS = code('modules/campaigns/campaigns.controller.js');
const CAMPAIGN_ROUTES = code('modules/campaigns/campaigns.routes.js');
const REVIEW_ROUTES = code('modules/reviews/reviews.routes.js');

/**
 * Reviews, and when a campaign is actually over.
 *
 * What these guard:
 *
 *   each side is asked the questions that side can answer
 *   nobody reviews work that has not finished, and nobody reviews twice
 *   a hidden review stops counting towards the score it inflated
 *   a campaign does not close while somebody is unpaid, undelivered or disputing
 */

/* ── 1. the two forms ──────────────────────────────────────────────────────── */

test('the brand is asked about the work, the creator about the client', () => {
    assert.deepEqual(REVIEW_CRITERIA.brand_to_creator,
        ['contentQuality', 'communication', 'timeliness', 'professionalism']);
    assert.deepEqual(REVIEW_CRITERIA.creator_to_brand,
        ['communication', 'requirementClarity', 'paymentExperience', 'professionalism']);
});

test('neither side is asked a question only the other can answer', () => {
    const brand = new Set(REVIEW_CRITERIA.brand_to_creator);
    const creator = new Set(REVIEW_CRITERIA.creator_to_brand);

    // A creator did not commission anything, so cannot rate content quality or
    // whether the work was on time.
    for (const k of ['contentQuality', 'timeliness']) assert.ok(!creator.has(k), k);
    // A brand did not pay itself, and wrote the brief it would be rating.
    for (const k of ['paymentExperience', 'requirementClarity']) assert.ok(!brand.has(k), k);

    // What both can honestly answer.
    for (const k of ['communication', 'professionalism']) {
        assert.ok(brand.has(k) && creator.has(k), `${k} belongs to both`);
    }
});

test('every criterion shown has a label, including the retired ones', () => {
    for (const k of [...REVIEW_CRITERIA.brand_to_creator,
        ...REVIEW_CRITERIA.creator_to_brand, ...LEGACY_BRAND_CRITERIA]) {
        assert.ok(REVIEW_CRITERION_LABELS[k], `${k} would render as its own key`);
    }
});

test('the retired criteria are readable and nothing collects them', () => {
    assert.deepEqual(LEGACY_BRAND_CRITERIA,
        ['paymentReliability', 'campaignExperience', 'repeatCollaboration']);

    // Still on the schema: the reviews and the brand scores that used them exist.
    for (const k of LEGACY_BRAND_CRITERIA) {
        assert.match(REVIEW_MODEL, new RegExp(`${k}: Number`), `${k} must stay readable`);
    }
    // But never asked for again.
    const live = [...REVIEW_CRITERIA.brand_to_creator, ...REVIEW_CRITERIA.creator_to_brand];
    for (const k of LEGACY_BRAND_CRITERIA) assert.ok(!live.includes(k));
});

test('the wrong side\'s ratings are refused, not quietly dropped', () => {
    assert.match(REVIEWS, /const breakdownFor = \(direction\) => z\.object\([\s\S]{0,260}\)\.strict\(\)/,
        'without .strict() an unknown criterion is stripped and silently lost');

    const body = handler(REVIEWS, 'createReview');
    assert.match(body, /breakdownFor\(direction\)\.safeParse/,
        'the breakdown must be validated against the direction, not in general');
    assert.match(body, /do not belong on this review/,
        'and the refusal has to say so');
});

/* ── 2. when a review may be written ───────────────────────────────────────── */

test('only a finished collaboration can be reviewed', () => {
    const body = handler(REVIEWS, 'createReview');
    assert.match(body, /if \(deal\.state !== 'completed'\)[\s\S]{0,320}unprocessable/,
        'a review written mid-collaboration rates half an experience');
    assert.match(body, /the final payment has been made and the creator has been paid/,
        'the refusal says what "complete" means, because the brief made it specific');
});

test('only the two parties may review, and only once each', () => {
    const body = handler(REVIEWS, 'createReview');
    assert.match(body, /if \(!isBrand && !isCreator\) throw ApiError\.forbidden/);

    assert.match(body, /Review\.findOne\(\{ deal: deal\._id, author: me \}\)[\s\S]{0,160}already reviewed/,
        'a readable refusal for the ordinary case');
    assert.match(body, /err\?\.code === 11000[\s\S]{0,120}already reviewed/,
        'and the unique index for the two-tabs case');
    assert.match(REVIEW_MODEL, /index\(\{ deal: 1, author: 1 \}, \{ unique: true \}\)/,
        'the index is what actually holds under a race');
});

test('the direction and the target come from the deal, never from the request', () => {
    const body = handler(REVIEWS, 'createReview');
    assert.match(body, /const direction = isBrand \? 'brand_to_creator' : 'creator_to_brand'/);
    assert.match(body, /const target = isBrand \? deal\.creator : deal\.brand/,
        'a target taken from the body is a way to review a stranger');
});

/* ── 3. the aggregates ─────────────────────────────────────────────────────── */

test('a creator is rated on their profile, a brand on its trust score', () => {
    assert.match(fn(REVIEWS, 'recomputeCreatorRating'),
        /CreatorProfile\.updateOne\([\s\S]{0,200}'rating\.overall'/);
    assert.match(fn(REVIEWS, 'recomputeBrandTrust'),
        /BrandProfile\.updateOne\([\s\S]{0,200}'trust\.overall'/);

    assert.match(REVIEWS, /direction === 'creator_to_brand'[\s\S]{0,120}recomputeBrandTrust/,
        'the side being rated decides which aggregate moves');
});

test('the scores are recomputed from the reviews, never incremented', () => {
    for (const name of ['recomputeBrandTrust', 'recomputeCreatorRating']) {
        const body = fn(REVIEWS, name);
        assert.match(body, /Review\.find\(\{[\s\S]{0,160}hidden: false/,
            `${name} must read the reviews, and only the visible ones`);
        assert.ok(!/\$inc/.test(body),
            `${name} must not increment — an incremental average cannot un-count a hidden review`);
        assert.match(body, /reviewCount': reviews\.length/,
            'the count comes from the same read as the average');
    }
});

test('a brand keeps the score it earned under the old criteria', () => {
    assert.match(fn(REVIEWS, 'recomputeBrandTrust'),
        /\[\.\.\.REVIEW_CRITERIA\.creator_to_brand, \.\.\.LEGACY_BRAND_CRITERIA\]/,
        'both vocabularies are averaged in the same pass');
});

test('hiding a review takes it out of the score', () => {
    const body = handler(ADMIN, 'moderateReview');

    assert.match(body, /review\.hidden = /);
    assert.match(body, /recomputeBrandTrust|recomputeCreatorRating/,
        'without a recompute the review vanishes from the page and still counts in the number on it');
    assert.ok(body.indexOf('review.save()') < body.indexOf('recompute'),
        'the flip has to be saved before the reads that depend on it');
});

/* ── 4. campaign closure — the four conditions ─────────────────────────────── */

const READINESS = fn(COMPLETION, 'campaignClosureReadiness');

test('a live collaboration keeps the campaign open', () => {
    assert.match(READINESS, /const running = deals\.filter\(\(d\) => !TERMINAL\.includes\(d\.state\)\)/);
    assert.match(READINESS, /if \(running\.length\)[\s\S]{0,200}key: 'collaborations'/);
});

test('money that was taken and has not landed keeps it open', () => {
    assert.match(READINESS, /d\.escrow\?\.funded && !d\.escrow\?\.releasedAt/,
        'escrow funded and never released is the brand\'s money still held');
    assert.match(READINESS, /bal\?\.amount > 0 && !bal\.funded/,
        'a 50/50 deal whose second half was never collected is not settled');
    assert.match(READINESS, /key: 'payments'/);
});

test('a creator who has not been paid keeps it open', () => {
    assert.match(READINESS, /Payout\.find\(\{ deal: \{ \$in: settled\.map/,
        'released escrow is not the same as money in a creator\'s bank');
    assert.match(READINESS, /p && p\.status !== 'paid'/,
        'only a confirmed payout counts as paid');
    assert.match(READINESS, /latestPayout/,
        'a superseded failed attempt must not make a settled deal look unpaid');
});

test('an open dispute keeps it open', () => {
    assert.match(READINESS, /d\.state === 'disputed'/);
    assert.match(READINESS, /d\.dispute\?\.raisedAt && !d\.dispute\?\.resolvedAt/,
        'a dispute raised on a deal that has since moved on is still open');
    assert.match(READINESS, /d\.escrow\?\.needsAdminReview/,
        'and anything waiting on an admin is a dispute by another name');
    assert.match(READINESS, /key: 'disputes'/);
});

test('a deliverable waiting for approval keeps it open', () => {
    assert.match(READINESS, /outstandingDeliverables\(d\)\.length > 0/,
        'a collaboration nobody itemised has nothing pending — allDeliverablesApproved '
        + 'would answer false for it and block every such campaign forever');
    assert.match(READINESS, /key: 'deliverables'/);
});

test('every blocker says which one it is and why', () => {
    for (const key of ['collaborations', 'payments', 'disputes', 'deliverables']) {
        /*
          `[^}]*` rather than a character budget: it stops at the end of this
          blocker's own object, so a missing reason cannot be satisfied by the
          next blocker's reason a few lines further down.
        */
        assert.match(READINESS, new RegExp(`key: '${key}',[^}]*reason:`),
            `${key} must come with a reason — a blocked campaign with no explanation is a support ticket`);
    }
});

test('the closure ignores how many creators the brief asked for', () => {
    assert.ok(!/creatorCount/.test(READINESS),
        'a campaign that wanted three and hired two is finished when those two are — '
        + 'holding it open for an unfilled slot means it never closes on its own');
});

test('a campaign that is not open is not closed out from under anyone', () => {
    const close = fn(COMPLETION, 'closeCampaignIfFinished');
    assert.match(close, /if \(!readiness\.ready\)[\s\S]{0,140}closed: false/);
    assert.match(close, /if \(campaign\.status !== 'open'\)[\s\S]{0,140}closed: false/);
    assert.match(close, /campaign\.closedAt = new Date\(\)/,
        'a closed campaign should say when');
});

test('closing by hand stamps the same field', () => {
    assert.match(CAMPAIGNS, /campaign\.status = 'closed';\s*campaign\.closedAt = new Date\(\)/,
        'two ways to close and only one of them dated is a reporting bug');
});

test('the brand can ask whether the campaign can close, and only the owner can', () => {
    const body = handler(CAMPAIGNS, 'getClosureReadiness');
    assert.match(body, /campaign\.brand\.toString\(\) !== req\.auth\.sub\) throw ApiError\.forbidden/);
    assert.match(body, /campaignClosureReadiness\(campaign\._id\)/,
        'the panel and the closure must share one answer, or they will disagree');
    assert.match(CAMPAIGN_ROUTES, /'\/:id\/closure'/);
});

/* ── 5. the workspace ──────────────────────────────────────────────────────── */

test('the review form asks what the server says to ask', () => {
    const panel = jsx('components', 'deals', 'ReviewPanel.jsx');

    assert.match(panel, /data\.criteria\.map/,
        'the criteria come from the response — a form that chose its own could post '
        + 'ratings the API rejects, or worse, accepts');
    assert.ok(!/brand_to_creator|creator_to_brand/.test(panel.slice(0, panel.indexOf('function Stars'))),
        'the direction rule is a permission and belongs on the server');
    assert.match(panel, /if \(!rating\)/, 'an overall rating is the one thing required');
    assert.match(panel, /filter\(\[, v\]|filter\(\(\[, v\]\) => Number\(v\) > 0\)/,
        'an unrated criterion is left out rather than sent as zero');
});

test('the review panel appears only once the collaboration is complete', () => {
    const page = jsx('pages', 'DealDetailPage.jsx');

    assert.match(page, /import ReviewPanel from '\.\.\/components\/deals\/ReviewPanel'/);
    const at = page.search(/<ReviewPanel\s/);
    assert.notEqual(at, -1, 'the review panel is not rendered anywhere');

    const gate = page.slice(Math.max(0, at - 200), at);
    assert.match(gate, /deal\.state === 'completed'/,
        'offering the form earlier is asking people to rate a payment that has not happened');
});

test('the closure panel lists all four conditions', () => {
    const panel = jsx('components', 'campaign', 'CampaignClosure.jsx');

    for (const key of ['collaborations', 'payments', 'disputes', 'deliverables']) {
        assert.ok(panel.includes(`'${key}'`), `the ${key} condition is not shown`);
    }
    assert.match(panel, /b\.reason/, 'the server\'s reason is what is printed, not a guess');
    assert.match(panel, /err\.status === 403/,
        'a brand looking at somebody else\'s campaign should see nothing, not an error');
    assert.match(panel, /Collaborations already running carry on/,
        'closing to applicants must not read as cancelling live work');
});

test('the workspace can reach both new endpoints', () => {
    const apiJs = jsx('lib', 'api.js');

    assert.match(apiJs, /dealReviews: \(dealId\) => req\(`\/api\/reviews\/deal\/\$\{dealId\}`\)/);
    assert.match(apiJs, /campaignClosure: \(id\) => req\(`\/api\/campaigns\/\$\{id\}\/closure`\)/);
    assert.match(REVIEW_ROUTES, /router\.get\('\/deal\/:dealId', c\.getDealReviews\)/);
});