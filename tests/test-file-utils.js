// Sanity-checks the shared file helpers and the Base64 tool's pure logic
// without a browser. Run via tests/run-all.js.
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

process.chdir(path.join(__dirname, '..'));

const els = {};
function el(id) {
  if (!els[id]) els[id] = {
    id: id, value: '', textContent: '', className: '', innerHTML: '', style: {},
    addEventListener: function () {}, removeAttribute: function () {},
    querySelector: function () { return { textContent: '' }; }
  };
  return els[id];
}
const sandbox = {
  document: {
    readyState: 'loading', getElementById: el,
    addEventListener: function () {}, querySelectorAll: function () { return []; },
    createElement: function () { return { style: {}, setAttribute: function () {}, click: function () {} }; },
    body: { appendChild: function () {}, removeChild: function () {} }
  },
  Blob: function (parts, opts) { this.parts = parts; this.type = (opts && opts.type) || ''; },
  URL: { createObjectURL: function () { return 'blob:mock'; }, revokeObjectURL: function () {} },
  CustomEvent: function (name, o) { this.type = name; this.detail = o && o.detail; },
  navigator: {}, TextDecoder: TextDecoder, btoa: btoa, atob: atob,
  console: console, setTimeout: setTimeout, String: String, Uint8Array: Uint8Array,
  Math: Math, JSON: JSON, Event: function (n, o) { this.type = n; this.bubbles = o && o.bubbles; },
  encodeURIComponent: encodeURIComponent, decodeURIComponent: decodeURIComponent,
  unescape: unescape, escape: escape
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('js/file-utils.js', 'utf8'), sandbox);
vm.runInContext(fs.readFileSync('js/base64-converter.js', 'utf8'), sandbox);

let passed = 0;
function eq(actual, expected, label) {
  assert.strictEqual(actual, expected, label + ': got ' + String(actual).slice(0, 80));
  passed++;
}
function ok(cond, label) { assert.ok(cond, label); passed++; }

const F = sandbox.FileTools;
const B = (s) => new Uint8Array(Buffer.from(s, 'utf8'));

// chunked encoder (exercises the 0x8000 subarray loop)
eq(F.bytesToBase64(B('hello')), 'aGVsbG8=', 'bytesToBase64 small');
const big = new Uint8Array(100003);
for (let i = 0; i < big.length; i++) big[i] = i % 251;
eq(F.bytesToBase64(big), Buffer.from(big).toString('base64'), 'bytesToBase64 chunked 100k');

// decoder variants
eq(Buffer.from(F.base64ToBytes('aGVsbG8=')).toString('utf8'), 'hello', 'base64ToBytes standard');
eq(Buffer.from(F.base64ToBytes('-_8')).toString('hex'), 'fbff', 'base64ToBytes url-safe unpadded');
eq(Buffer.from(F.base64ToBytes('data:image/png;base64,aGVsbG8=')).toString('utf8'), 'hello', 'base64ToBytes data URI');
eq(F.urlSafeBase64('ab+c/d==='), 'ab-c_d', 'urlSafeBase64');

// text encode/decode round trip including Unicode
el('input').value = 'Hi 中文 \u{1F600}';
el('outputFormat').value = 'std';
sandbox.encodeBase64();
eq(el('output').textContent, Buffer.from('Hi 中文 \u{1F600}', 'utf8').toString('base64'), 'encodeBase64 UTF-8');
el('input').value = Buffer.from('Hi 中文 \u{1F600}', 'utf8').toString('base64');
sandbox.decodeBase64();
eq(el('output').textContent, 'Hi 中文 \u{1F600}', 'decodeBase64 UTF-8 round trip');

// hex round trip
eq(sandbox.bytesToHex(B('hey')), '686579', 'bytesToHex');
eq(Buffer.from(sandbox.hexToBytes('686579')).toString('utf8'), 'hey', 'hexToBytes');
el('input').value = '686579';
sandbox.decodeBase64();
eq(el('output').textContent, 'hey', 'decodeBase64 hex input');

// file mode: loaded bytes -> standard / url-safe / data / hex
sandbox.onFileLoaded({ detail: { file: { name: 'a.png', size: 3, type: 'image/png' },
  bytes: new Uint8Array([1, 2, 3]), mime: 'image/png' } });
eq(el('output').textContent, 'AQID', 'encodeFile standard');
el('outputFormat').value = 'data';
sandbox.encodeFile();
eq(el('output').textContent, 'data:image/png;base64,AQID', 'encodeFile data URI');
el('outputFormat').value = 'hex';
sandbox.encodeFile();
eq(el('output').textContent, '010203', 'encodeFile hex');
el('outputFormat').value = 'url';
sandbox.encodeFile();
eq(el('output').textContent, 'AQID', 'encodeFile url-safe');
ok(el('downloadDecodedBtn').style.display === 'none', 'decode button hidden on encode');

// binary decode offers a download
el('input').value = 'data:application/zip;base64,AAECAw==';
sandbox.decodeBase64();
eq(el('downloadDecodedBtn').style.display, 'inline-block', 'binary decode exposes download');
ok(el('output').textContent.indexOf('Binary data decoded') === 0, 'binary decode preview');

console.log('file-utils: ' + passed + ' passed, 0 failed');
