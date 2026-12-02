#!/usr/bin/env node
/**
 * One-shot cleanup (2026-12-02): re-wrap the bare JSON-LD objects that the old
 * generate-trust.js bug left without an opening <script> tag.
 *
 * Damaged shape (bug present since 2026-11-24):
 *     <script src="../js/theme.js"></script>
 *       { "@context": ..., "@type": "WebApplication"/"Article", ... }
 *       </script>            <-- orphan close; no ld+json opener before the {
 *
 * Fix: insert an opener directly before each bare `{`. Never delete content.
 * Idempotent: prints 0 fixes once every bare object is wrapped.
 */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
// Build the opener from char codes so no display-layer text substitution can
// corrupt this literal.
const OPEN = [60, 115, 99, 114, 105, 112, 116, 32, 116, 121, 112, 101, 61]
  .map(c => String.fromCharCode(c)).join('') +
  String.fromCharCode(34) + 'application/ld+json' + String.fromCharCode(34) +
  String.fromCharCode(62);

function fix(html) {
  let count = 0;
  // Match a JSON object that starts a line with `@context` and ends at a
  // `</script>`. Capture the whitespace indent before `{`.
  const re = /(\r?\n[\t\r ]*)(\{\r?\n[\t\r ]*"@context": "https:\/\/schema\.org",[\s\S]*?\r?\n[\t\r ]*\})\r?\n[\t\r ]*<\/script>/g;
  const out = html.replace(re, (whole, indent, json) => {
    // Is this object ALREADY opened by an ld+json <script>? Look at the text
    // immediately before the `{` (skipping the captured indent).
    const at = html.indexOf(whole);
    const before = html.slice(Math.max(0, at - OPEN.length - 3), at + indent.length);
    const alreadyOpen = before.includes(OPEN);
    if (alreadyOpen) return whole;
    count++;
    const nl = indent.includes('\r\n') ? '\r\n' : '\n';
    const cleanIndent = indent.replace(/\r?\n[\t\r ]*$/, nl);
    return cleanIndent + OPEN + nl + json + nl + '  </script>';
  });
  return { html: out, count };
}

const dirs = ['tools', 'guides'];
let total = 0;
for (const dir of dirs) {
  const abs = path.join(ROOT, dir);
  for (const f of fs.readdirSync(abs).filter(x => x.endsWith('.html')).sort()) {
    const p = path.join(abs, f);
    const before = fs.readFileSync(p, 'utf8');
    const { html, count } = fix(before);
    if (count) {
      fs.writeFileSync(p, html, 'utf8');
      total += count;
      console.log(`  fixed ${dir}/${f}: ${count} bare object(s) wrapped`);
    }
  }
}
console.log(`\n✅ re-wrapped ${total} bare JSON-LD object(s)`);
