// Guards the content file: a recruiter should never see a dead button, an
// empty metric, or a "Code" link to a private repo.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { applyFacts, githubFacts } from '../scripts/sync-github.js';

const catalog = JSON.parse(readFileSync(new URL('../data/portfolio.json', import.meta.url), 'utf8'));
const items = new Map(catalog.items.map((i) => [i.id, i]));
const LINK_KINDS = new Set(['live', 'code', 'demo', 'request']);
// Projects with a problem statement are the ones the terminal's `featured`
// command lists and the detail modal shows metrics for.
const featured = catalog.items.filter((i) => i.problem);
const onRecruiterView = new Set(catalog.profiles.find((p) => p.id === 'recruiter').rows.flatMap((r) => r.items));

describe('catalog schema', () => {
  it('has unique ids and the fields every card needs', () => {
    assert.equal(items.size, catalog.items.length, 'duplicate item id');
    for (const item of catalog.items) {
      for (const key of ['id', 'type', 'title', 'summary']) {
        assert.ok(typeof item[key] === 'string' && item[key].trim(), `${item.id}: missing ${key}`);
      }
      assert.ok(item.art?.from && item.art?.to, `${item.id}: missing art colors`);
    }
  });

  it('owner has the above-the-fold contact details', () => {
    const { owner } = catalog;
    assert.ok(owner.headline);
    assert.match(owner.email, /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/);
    assert.ok(existsSync(new URL(`../public/${owner.resumeUrl}`, import.meta.url)), 'resume PDF missing');
    const urls = owner.links.map((l) => l.url);
    assert.ok(urls.some((u) => u.startsWith('https://www.linkedin.com/in/')), 'LinkedIn link missing');
    assert.ok(urls.some((u) => u.startsWith('https://github.com/')), 'GitHub link missing');
  });

  it('featured projects have a problem, stack, and 1–2 metrics', () => {
    assert.ok(featured.length > 0, 'no featured projects');
    for (const item of featured) {
      assert.equal(item.type, 'project', `${item.id}: featured items must be projects`);
      assert.ok(onRecruiterView.has(item.id), `${item.id}: not shown on the recruiter view`);
      assert.ok(item.problem?.trim(), `${item.id}: missing problem`);
      assert.ok(item.tags?.length, `${item.id}: missing stack`);
      assert.ok(Array.isArray(item.metrics) && item.metrics.length >= 1 && item.metrics.length <= 2, `${item.id}: needs 1–2 metrics`);
      for (const m of item.metrics) assert.ok(typeof m === 'string' && m.trim(), `${item.id}: empty metric`);
    }
  });

  it('every featured button points somewhere real', () => {
    for (const item of featured) {
      for (const link of item.links ?? []) {
        assert.ok(LINK_KINDS.has(link.kind), `${item.id}: unknown link kind ${link.kind}`);
        assert.ok(link.label?.trim(), `${item.id}: link without label`);
        assert.match(link.url, link.kind === 'request' ? /^mailto:/ : /^https:\/\/\S+$/, `${item.id}: bad ${link.kind} url`);
      }
    }
  });

  it('private projects never link to code or name a repo', () => {
    for (const item of catalog.items.filter((i) => i.private)) {
      assert.equal(item.repo, undefined, `${item.id}: private item must not set repo`);
      for (const link of item.links ?? []) {
        assert.notEqual(link.kind, 'code', `${item.id}: private item has a Code button`);
        assert.doesNotMatch(link.url, /github\.com/, `${item.id}: private item links to GitHub`);
      }
    }
  });

  it('code links match the synced repo', () => {
    for (const item of catalog.items.filter((i) => i.repo)) {
      assert.match(item.repo, /^[\w.-]+\/[\w.-]+$/, `${item.id}: bad repo`);
      for (const link of (item.links ?? []).filter((l) => l.kind === 'code')) {
        assert.equal(link.url, `https://github.com/${item.repo}`, `${item.id}: code link and repo disagree`);
      }
    }
  });
});

describe('githubFacts', () => {
  it('skips private and missing repos', () => {
    assert.equal(githubFacts(null), null);
    assert.equal(githubFacts({ private: true, description: 'secret' }), null);
  });

  it('removes stale facts when a repo goes private', () => {
    const item = { github: { description: 'old', stars: 1, topics: [], updatedAt: '2026-01-01' } };
    assert.equal(applyFacts(item, { private: true, description: 'secret' }), false);
    assert.equal(item.github, undefined);
  });

  it('keeps only the public facts the site shows', () => {
    const facts = githubFacts({
      private: false, description: 'd', stargazers_count: 3, topics: ['go'],
      pushed_at: '2026-11-28T04:13:56Z', owner: { login: 'x' },
    });
    assert.deepEqual(facts, { description: 'd', stars: 3, topics: ['go'], updatedAt: '2026-11-28' });
  });
});
