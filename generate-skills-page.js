#!/usr/bin/env node
/**
 * Renders agent-skills.html from skills-data.json (single source of truth).
 *
 * Workflow for weekly updates:
 *   1. Refresh star counts / add / remove entries in skills-data.json
 *   2. node generate-skills-page.js
 *   3. node generate-sitemap.js && node tests/run-all.js
 *   4. commit & push
 *
 * Why data-driven: the weekly trending analysis (WorkBuddy automation) can
 * propose entry changes as data patches; comparison pages, a Chinese edition
 * and llms.txt can all render from the same records later.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'skills-data.json');
const OUT = path.join(ROOT, 'agent-skills.html');

const SITE_URL = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.json'), 'utf8')).url.replace(/\/+$/, '');
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));

function esc(s) {
  return String(s).replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+);)/g, '&amp;');
}

// ---- Biggest movers -------------------------------------------------------
// Derived from git history: compare the committed snapshot (HEAD) with the
// working-tree one. No extra data file, no manual bookkeeping — each weekly
// refresh automatically produces a "who grew fastest" ranking, which is what
// gives this page a reason to be revisited and re-crawled.
function parseStars(s) {
  const m = String(s).trim().match(/^([\d.]+)\s*([KMB]?)$/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1;
  return Math.round(parseFloat(m[1]) * mult);
}

function fmtStars(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

// Walk back through the file's git history and use the most recent version
// whose STAR VALUES actually differ from the working tree. Comparing only the
// star map (not the raw text) matters: a commit that merely fixes a verdict
// string would otherwise be picked as "previous", produce an all-zero diff,
// and silently drop the movers block from the page.
function starMapOf(obj) {
  const m = new Map();
  for (const c of obj.categories) for (const e of c.entries) m.set(e.repo, String(e.stars));
  return m;
}

// Entries added or removed between snapshots (size mismatch) must not count
// as a star change: comparing only shared repos keeps the walk-back looking
// for the last version where an ACTUAL star value moved.
function sameStars(a, b) {
  for (const [k, v] of a) {
    const other = b.get(k);
    if (other !== undefined && other !== v) return false;
  }
  for (const [k, v] of b) {
    const other = a.get(k);
    if (other !== undefined && other !== v) return false;
  }
  return true;
}

function prevSnapshot() {
  try {
    const current = starMapOf(data);
    const shas = execSync('git log --format=%H -- skills-data.json', {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .trim()
      .split('\n')
      .filter(Boolean);

    for (const sha of shas) {
      const raw = execSync(`git show ${sha}:skills-data.json`, {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      let obj;
      try {
        obj = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!sameStars(starMapOf(obj), current)) return obj;
    }
    return null;
  } catch (e) {
    return null;
  }
}

function monthDay(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function computeMovers() {
  const prev = prevSnapshot();
  if (!prev) return { list: [], since: '' };

  const before = new Map();
  for (const c of prev.categories) for (const e of c.entries) before.set(e.repo, parseStars(e.stars));

  const list = [];
  for (const c of data.categories) {
    for (const e of c.entries) {
      const now = parseStars(e.stars);
      const was = before.get(e.repo);
      if (now == null || was == null || was <= 0) continue;
      const gain = now - was;
      if (gain <= 0) continue;
      list.push({ repo: e.repo, now, was, gain, pct: gain / was });
    }
  }

  list.sort((a, b) => b.gain - a.gain);
  return { list: list.slice(0, 5), since: prev.updated ? monthDay(prev.updated) : '' };
}

const { list: movers, since: moversSince } = computeMovers();

function moversBlock() {
  if (!movers.length) return '';

  const rows = movers
    .map((m, i) => {
      const hot = m.pct >= 0.2 ? ' <span class="mover-hot">hot</span>' : '';
      return `      <li class="mover">
        <span class="mover-rank">${i + 1}</span>
        <a class="mover-repo" href="https://github.com/${m.repo}">${esc(m.repo)}</a>
        <span class="mover-gain">+${fmtStars(m.gain)}${hot}</span>
        <span class="mover-total">${fmtStars(m.now)}</span>
      </li>`;
    })
    .join('\n');

  return `  <section class="movers" aria-labelledby="movers-title">
    <h2 class="movers-title" id="movers-title">Biggest Movers</h2>
    <p class="movers-desc">Fastest-growing projects since the ${moversSince} snapshot, ranked by absolute star gain. Refreshed every Monday &mdash; if a repo shows up here twice, it is genuinely trending, not a one-week spike.</p>
    <ol class="movers-list">
${rows}
    </ol>
  </section>`;
}

// Parse a display value like "35.4M" / "588" into an integer for JSON-LD.
function parseCount(s) {
  const m = String(s || '').trim().match(/^([\d.]+)\s*([KMB]?)$/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1;
  return Math.round(parseFloat(m[1]) * mult);
}

function card(e) {
  const tags = e.tags.map(t => `<span class="skill-tag">${esc(t)}</span>`).join('');
  const installs = e.installs
    ? `<a class="skill-installs" href="https://www.skills.sh/${e.repo}" target="_blank" rel="noopener" title="Verified install count from skills.sh telemetry">&#8681; ${esc(e.installs)} installs <span class="evidence-src">evidence</span></a>`
    : '';
  return `    <div class="skill-card">
      <div class="skill-head"><a href="https://github.com/${e.repo}">${esc(e.repo)}</a><span class="skill-stars">&#9733; ${esc(e.stars)}</span></div>
      <div class="skill-evidence">${installs}</div>
      <div class="skill-desc">${e.desc}</div>
      <div class="skill-verdict">${e.verdict}</div>
      <div class="skill-tags">${tags}</div>
    </div>`;
}

function section(cat) {
  return `  <h2 class="skill-cat">${cat.title}</h2>
  <p class="skill-cat-desc">${cat.desc}</p>
  <div class="skill-grid">
${cat.entries.map(card).join('\n')}
  </div>`;
}

const entryCount = data.categories.reduce((n, c) => n + c.entries.length, 0);
const sections = data.categories.map(section).join('\n\n');

// Structured data with real, verifiable evidence: each item carries its
// skills.sh install count as an interactionStatistic — AI answer engines can
// cite a number that is sourced, not an editorial opinion.
const ldItems = [];
let ldPos = 1;
for (const c of data.categories) {
  for (const e of c.entries) {
    const item = {
      '@type': 'SoftwareApplication',
      name: e.repo,
      url: `https://github.com/${e.repo}`,
      applicationCategory: 'DeveloperApplication',
    };
    const installs = parseCount(e.installs);
    if (installs != null) {
      item.interactionStatistic = {
        '@type': 'InteractionStatistic',
        interactionType: 'https://schema.org/InstallAction',
        userInteractionCount: installs,
      };
    }
    ldItems.push({ '@type': 'ListItem', position: ldPos++, item });
  }
}
const itemListLD = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  '@id': '#skills-list',
  name: 'Agent Skills Directory (ranked by verified installs)',
  url: `${SITE_URL}/agent-skills`,
  numberOfItems: ldItems.length,
  itemListElement: ldItems,
}, null, 2);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Best Agent Skills &amp; Plugins Directory (2026) | GetToolkit</title>
  <meta name="description" content="A hand-picked directory of the best agent skills and plugins for Claude Code, Cursor, Codex and Gemini CLI &mdash; categorized, with star counts and compatibility notes.">
  <link rel="canonical" href="${SITE_URL}/agent-skills">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <meta name="twitter:card" content="summary_large_image">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="GetToolkit">
  <meta property="og:title" content="Best Agent Skills &amp; Plugins Directory (2026)">
  <meta property="og:description" content="The ${entryCount} agent skills and plugins actually worth installing, categorized for Claude Code, Cursor, Codex and Gemini CLI.">
  <meta property="og:url" content="${SITE_URL}/agent-skills">
  <meta property="og:image" content="${SITE_URL}/og-image.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <link rel="stylesheet" href="css/style.css">
  <script src="js/theme.js"></script>
  <style>
    /* Page-scoped styles, built on the site's theme tokens so dark mode just works */
    .skill-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(430px, 1fr));
      gap: 14px;
      margin-top: 16px;
    }
    @media (max-width: 700px) {
      .skill-grid { grid-template-columns: 1fr; }
    }
    .skill-card {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 18px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      transition: border-color var(--transition), box-shadow var(--transition);
    }
    .skill-card:hover {
      border-color: var(--primary);
      box-shadow: var(--shadow-md);
    }
    .skill-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
    }
    .skill-head a {
      font-weight: 600;
      color: var(--text);
      font-family: var(--font-mono);
      font-size: 13.5px;
      word-break: break-all;
    }
    .skill-head a:hover { color: var(--primary); }
    .skill-stars {
      flex: 0 0 auto;
      font-size: 12.5px;
      color: var(--text-muted);
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
    }
    .skill-evidence { min-height: 0; }
    .skill-evidence:empty { display: none; }
    .skill-installs {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
      color: var(--primary);
      text-decoration: none;
      border: 1px solid var(--primary-soft);
      background: var(--primary-soft);
      border-radius: 4px;
      padding: 2px 8px;
    }
    .skill-installs:hover { text-decoration: underline; }
    .evidence-src {
      font-family: var(--font-sans, sans-serif);
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      opacity: 0.7;
    }
    .method-box {
      margin-top: 20px;
      padding: 18px 22px;
      background: var(--bg-alt);
      border: 1px solid var(--border);
      border-left: 3px solid var(--primary);
      border-radius: var(--radius-lg);
    }
    .method-box h2 { font-size: 15px; font-weight: 700; margin-bottom: 8px; color: var(--text); }
    .method-box p { font-size: 13px; color: var(--text-muted); line-height: 1.6; margin-bottom: 6px; }
    .method-box a { color: var(--primary); }
    .skill-desc { font-size: 14px; color: var(--text); line-height: 1.55; }
    .skill-verdict {
      font-size: 13px;
      color: var(--text-muted);
      border-left: 3px solid var(--primary);
      padding-left: 10px;
      line-height: 1.55;
    }
    .skill-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
    .skill-tag {
      font-size: 12px;
      background: var(--primary-soft);
      color: var(--primary);
      border-radius: 4px;
      padding: 2px 8px;
    }
    .skill-cat {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.01em;
      margin: 40px 0 2px;
      color: var(--text);
    }
    .skill-cat-desc { font-size: 14px; color: var(--text-muted); margin-bottom: 6px; }
    .install-box {
      margin-top: 48px;
      padding: 22px;
      background: var(--bg-alt);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
    }
    .install-box h2 {
      font-size: 18px;
      font-weight: 700;
      margin-bottom: 12px;
      color: var(--text);
    }
    .install-box ol { padding-left: 22px; }
    .install-box li { font-size: 14px; color: var(--text-muted); margin-bottom: 8px; line-height: 1.6; }
    .install-box code {
      font-family: var(--font-mono);
      font-size: 12.5px;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--bg);
      border: 1px solid var(--border-soft);
      color: var(--text);
    }
    .install-box li strong { color: var(--text); }

    /* Biggest Movers — compact leaderboard above the directory */
    .movers {
      margin-top: 32px;
      padding: 20px 22px;
      background: var(--bg-alt);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
    }
    .movers-title { font-size: 17px; font-weight: 700; margin-bottom: 4px; color: var(--text); }
    .movers-desc {
      font-size: 13px;
      color: var(--text-muted);
      line-height: 1.55;
      margin-bottom: 14px;
    }
    .movers-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; }
    .mover {
      display: grid;
      grid-template-columns: 20px 1fr auto auto;
      align-items: baseline;
      gap: 10px;
      padding: 7px 0;
      border-bottom: 1px solid var(--border-soft);
      font-size: 13.5px;
    }
    .mover:last-child { border-bottom: none; padding-bottom: 0; }
    .mover-rank {
      color: var(--text-muted);
      font-family: var(--font-mono);
      font-size: 12px;
      text-align: right;
    }
    .mover-repo {
      font-family: var(--font-mono);
      color: var(--text);
      word-break: break-all;
    }
    .mover-repo:hover { color: var(--primary); }
    .mover-gain {
      color: var(--primary);
      font-family: var(--font-mono);
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .mover-hot {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      background: var(--primary-soft);
      border-radius: 3px;
      padding: 1px 5px;
      margin-left: 4px;
      vertical-align: 1px;
      font-weight: 500;
    }
    .mover-total {
      color: var(--text-muted);
      font-family: var(--font-mono);
      font-size: 12.5px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    @media (max-width: 700px) {
      .mover { grid-template-columns: 18px 1fr auto; row-gap: 1px; }
      .mover-total { grid-column: 2 / -1; font-size: 12px; }
    }
  </style>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": "Agent Skills Directory",
    "url": "${SITE_URL}/agent-skills",
    "description": "A curated, evidence-backed directory of agent skills and plugins for AI coding agents: Claude Code, Cursor, Codex and Gemini CLI.",
    "dateModified": "${data.updated}",
    "mainEntity": { "@id": "#skills-list" }
  }
  </script>
  <script type="application/ld+json">
  ${itemListLD}
  </script>
</head>
<body>

<header class="header">
  <div class="header-inner">
    <a href="/" class="logo">GetToolkit</a>
    <button class="theme-toggle" onclick="toggleTheme()" aria-label="Toggle dark mode" title="Toggle dark mode">
      <svg class="icon-moon" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
      <svg class="icon-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
    </button>
  </div>
</header>

<main class="container">
  <div class="tool-header">
    <h1>Agent Skills &amp; Plugins Directory</h1>
    <p>Every coding agent now loads reusable "skills" &mdash; but they are scattered across thousands of repos. This is a hand-picked shortlist of the ones actually worth installing, for <strong>Claude Code, Cursor, Codex and Gemini CLI</strong>.</p>
    <p class="updated">Last updated ${data.updated} &middot; star counts are a snapshot from that date</p>
  </div>

  <div class="method-box">
    <h2>How we evaluate (and why you can trust it)</h2>
    <p>Every entry shows a <strong>verified install count</strong> from <a href="https://www.skills.sh" target="_blank" rel="noopener">skills.sh</a> telemetry &mdash; a measure of actual usage, not GitHub stars, which are easy to inflate. Click the <span class="evidence-src">evidence</span> badge on any card to see the source. Install counts are a snapshot from ${data.installsSnapshot ? data.installsSnapshot.date : data.updated}.</p>
    <p>The verdicts are editorial: each reflects real trends observed over 8 consecutive weeks of GitHub tracking, platform backing, and hands-on signal &mdash; not sponsorship. Stars are shown for context; installs are the evidence.</p>
  </div>

${moversBlock()}

${sections}

  <div class="install-box">
    <h2>How to install an agent skill (60 seconds)</h2>
    <ol>
      <li><strong>Claude Code:</strong> copy the skill folder into <code>.claude/skills/</code> in your project, or install plugins via <code>/plugin</code> from the official catalog.</li>
      <li><strong>Codex / Gemini CLI / others:</strong> most skills are plain instructions plus scripts &mdash; drop them where your agent reads project context (<code>AGENTS.md</code>, config folder), or follow the repo's README.</li>
      <li><strong>Cursor:</strong> use the plugin registry (<code>cursor/plugins</code> above) or point Rules at the skill's instructions.</li>
      <li>Start with <strong>one or two skills</strong>, not ten. Skills interact; keep only the ones that measurably improve output.</li>
    </ol>
  </div>
</main>

<footer class="footer">
  <nav class="footer-nav">
    <a href="/about">About</a>
    <a href="/privacy">Privacy</a>
    <a href="/contact">Contact</a>
    <a href="/sitemap">Sitemap</a>
  </nav>
  <p>&copy; 2026 GetToolkit. Listing is editorial and not sponsored &mdash; all projects link to their own GitHub repos.</p>
</footer>

</body>
</html>
`;

fs.writeFileSync(OUT, html, 'utf8');
console.log(`✅ agent-skills.html — ${entryCount} entries across ${data.categories.length} categories (updated ${data.updated})`);
if (movers.length) {
  console.log(`📈 Biggest movers (since ${moversSince}):`);
  for (const m of movers) console.log(`   +${fmtStars(m.gain).padEnd(6)} ${m.repo}  → ${fmtStars(m.now)}`);
} else {
  console.log('📈 No movers block: no star changes vs the committed snapshot (or no git history).');
}
console.log('Next: node generate-sitemap.js && node tests/run-all.js');
