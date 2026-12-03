#!/usr/bin/env node
/**
 * add-crosslink.js — 给英文站（getoolkit.com）补齐自身 hreflang + 中文姊妹站互链。
 * 幂等：marker 存在即跳过。
 *
 * 两站是独立产品（工具集不同、中文站已有 7 语言 hreflang 体系），
 * 不做跨站 hreflang 互指（会与 toolona 的 en->/en/ 冲突且语义错误）。保留：
 *   1) 补齐英文站缺失的自身 hreflang：en + x-default 指向 canonical
 *   2) 页脚可见互链（一个可见链接已足够表达两站关系）
 *
 * 2026-12-03：移除原先注入的跨域 WebSite JSON-LD。它在英文站每个页面声明
 * "url: toolona.com / inLanguage: zh-Hans"，与页面自身的 GetToolkit WebSite
 * 冲突（同页两个不同 url 的同类型实体、sameAs 自引用、语言错配），属于实体混淆。
 * 本脚本现在幂等清理历史残留，不再生成该块。
 */
const fs = require('fs');
const path = require('path');

const ZH_SITE = 'https://toolona.com/';
const ZH_LABEL = '中文工具站: toolona.com';
const MARKER_HREF = '<!-- CROSS-LINK-HREFLANG -->';
const MARKER_FOOT = '<!-- CROSS-LINK-FOOT -->';
// Legacy block injected 2026-12-02, removed 2026-12-03. Clean up if present.
const RE_LEGACY_LD = /[ \t]*<!-- CROSS-LINK-LD:START -->[ \t]*\r?\n<script type="application\/ld\+json">[\s\S]*?<\/script>[ \t]*\r?\n?/g;

function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (!['node_modules','.git','assets','css','js','functions','tests','lib'].includes(f)) walk(p, out);
    } else if (f.endsWith('.html')) out.push(p);
  }
  return out;
}

let hrefAdded = 0, ldRemoved = 0, footAdded = 0, skipped = 0;
for (const p of walk('.')) {
  let s = fs.readFileSync(p, 'utf8');
  const cm = s.match(/<link rel="canonical" href="([^"]+)"/);
  if (!cm || !s.includes('</head>')) { skipped++; continue; }
  const self = cm[1];
  let changed = false;

  // 1) self hreflang (en + x-default)
  if (!s.includes(MARKER_HREF)) {
    const hrefLines = `${MARKER_HREF}
<link rel="alternate" hreflang="en" href="${self}">
<link rel="alternate" hreflang="x-default" href="${self}">`;
    s = s.replace('</head>', '  ' + hrefLines + '\n</head>');
    hrefAdded++;
    changed = true;
  }

  // 2) remove legacy cross-domain WebSite JSON-LD (see header comment)
  const before = s;
  s = s.replace(RE_LEGACY_LD, '');
  if (s !== before) {
    ldRemoved++;
    changed = true;
  }

  // 3) visible footer cross-link
  if (s.includes('class="footer"') && !s.includes(MARKER_FOOT)) {
    const link = `${MARKER_FOOT}<a href="${ZH_SITE}" rel="noopener" target="_blank" hreflang="zh-Hans">${ZH_LABEL}</a>`;
    s = s.replace(/(<nav class="footer-nav">)/, '$1\n    ' + link);
    footAdded++;
    changed = true;
  }

  if (changed) fs.writeFileSync(p, s, 'utf8');
}
console.log(`hreflang added: ${hrefAdded} | legacy LD removed: ${ldRemoved} | footer links: ${footAdded} | skipped(no canonical/head): ${skipped}`);
