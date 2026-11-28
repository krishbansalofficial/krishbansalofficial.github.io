// Refreshes the GitHub facts (description, stars, topics, last push) of every
// catalog item that names a `repo`. Hand-written copy (problem, metrics,
// summary) is never touched. Private or missing repos are skipped, so a
// private repo's details can't leak onto the site.
//
//   npm run sync              (GITHUB_TOKEN raises the API rate limit)
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'data', 'portfolio.json');

// Returns the item's new `github` block, or null to leave the item alone.
export function githubFacts(repo) {
  if (!repo || repo.private) return null;
  return {
    description: repo.description ?? '',
    stars: repo.stargazers_count ?? 0,
    topics: repo.topics ?? [],
    updatedAt: String(repo.pushed_at ?? '').slice(0, 10),
  };
}

// Fails closed: a repo that went private or disappeared loses its old facts.
// Returns false in that case so the caller can flag the item for review.
export function applyFacts(item, repo) {
  const facts = githubFacts(repo);
  if (facts) item.github = facts;
  else delete item.github;
  return Boolean(facts);
}

async function fetchRepo(fullName) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'portfolio-sync' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${fullName}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${fullName}: GitHub API ${res.status}`);
  return res.json();
}

async function main() {
  const text = await readFile(FILE, 'utf8');
  const catalog = JSON.parse(text);
  for (const item of catalog.items) {
    if (!item.repo) continue;
    if (!applyFacts(item, await fetchRepo(item.repo))) {
      // Its Code button may now be dead too; that's a hand edit, so fail loudly.
      console.error(`::warning::${item.repo} is private or gone; removed its GitHub facts. Check item "${item.id}".`);
      continue;
    }
    console.log(`ok   ${item.repo} (${item.github.stars}★, pushed ${item.github.updatedAt})`);
  }
  const next = `${JSON.stringify(catalog, null, 2)}\n`;
  if (next !== text.replace(/\r\n/g, '\n')) await writeFile(FILE, next);
  else console.log('no changes');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
