function cleanDomain(v) {
  return v.trim().toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');
}
function generateLlms() {
  var d = cleanDomain(document.getElementById('domain').value);
  var msg = document.getElementById('msg');
  if (!d || d.indexOf('.') < 0) {
    msg.textContent = 'Please enter a valid domain, e.g. example.com';
    msg.style.display = 'block';
    return;
  }
  msg.style.display = 'none';
  var t = '# ' + d + '\n\n'
        + '> [One-line description: what this site does and who it is for]\n\n'
        + '## Site\n\n'
        + '- Name: [Site name]\n'
        + '- Description: [One-line description]\n'
        + '- URL: https://' + d + '/\n\n'
        + '## Tools\n\n'
        + '- [Tool name](https://' + d + '/[path]): [What it takes as input, what it outputs, what problem it solves]\n'
        + '- [Tool name](https://' + d + '/[path]): [What it takes as input, what it outputs, what problem it solves]\n\n'
        + '## Notes\n\n'
        + '- Tools run locally in the browser. Nothing is uploaded.\n'
        + '- Outputs are deterministic and reproducible.\n';
  document.getElementById('output').value = t;
}
function copyOutput() {
  var el = document.getElementById('output');
  if (!el.value) { return; }
  el.select();
  try { document.execCommand('copy'); } catch (e) {}
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(el.value);
  }
  var msg = document.getElementById('msg');
  msg.textContent = 'Copied to clipboard.';
  msg.style.display = 'block';
}
function downloadLlms() {
  var text = document.getElementById('output').value;
  if (!text) { return; }
  var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'llms.txt';
  a.click();
  URL.revokeObjectURL(a.href);
}
function clearAll() {
  document.getElementById('domain').value = '';
  document.getElementById('output').value = '';
  document.getElementById('msg').style.display = 'none';
}
document.getElementById('domain').addEventListener('keydown', function(e) {
  if (e.key === 'Enter') { generateLlms(); }
});
