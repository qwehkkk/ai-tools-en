#!/usr/bin/env node
/**
 * add-crosslink.js — 给英文站（getoolkit.com）补齐自身 hreflang + 中文姊妹站互链。
 * 幂等：marker 存在即跳过。
 *
 * 两站是独立产品（工具集不同、中文站已有 7 语言 hreflang 体系），
 * 不做跨站 hreflang 互指（会与 toolona 的 en->/en/ 冲突且语义错误）。改用：
 *   1) 补齐英文站缺失的自身 hreflang：en + x-default 指向 canonical
 *   2) WebSite JSON-LD sameAs 指向 toolona.com（实体消歧）
 *   3) 页脚可见互链
 */
const fs = require('fs');
const path = require('path');

const Q = String.fromCharCode(34);
const ZH_SITE = 'https://toolona.com/';
const ZH_LABEL = '中文工具站: toolona.com';
const MARKER_HREF = '<!-- CROSS-LINK-HREFLANG -->';
const MARKER_LD = '<!-- CROSS-LINK-LD:START -->';
const MARKER_FOOT = '<!-- CROSS-LINK-FOOT -->';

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

let hrefAdded = 0, ldAdded = 0, footAdded = 0, skipped = 0;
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

  // 2) structured data sameAs -> Chinese sister site
  if (!s.includes(MARKER_LD)) {
    const ld = `${MARKER_LD}
<script type="application/ld+json">
{
  ${Q}@context${Q}: ${Q}https://schema.org${Q},
  ${Q}@type${Q}: ${Q}WebSite${Q},
  ${Q}name${Q}: ${Q}在线工具站${Q},
  ${Q}url${Q}: ${Q}${ZH_SITE}${Q},
  ${Q}sameAs${Q}: [${Q}${ZH_SITE}${Q}],
  ${Q}description${Q}: ${Q}Chinese sister site: free online tools${Q},
  ${Q}inLanguage${Q}: ${Q}zh-Hans${Q}
}
</script>`;
    s = s.replace('</head>', '  ' + ld + '\n</head>');
    ldAdded++;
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
console.log(`hreflang added: ${hrefAdded} | LD added: ${ldAdded} | footer links: ${footAdded} | skipped(no canonical/head): ${skipped}`);
