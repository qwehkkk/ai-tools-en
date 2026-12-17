// JSON Formatter - paste or open local files. Pure vanilla JS, browser-only.
// Depends on js/file-utils.js (window.FileTools).

var sourceText = null;   // memory copy for files (null = use the textarea)
var lastResult = '';     // full output, even when the preview is truncated
var loadedFile = null;
var PREVIEW_LIMIT = 100000;
var EDITOR_LIMIT = 1024 * 1024;

function showMsg(text, type) {
  var el = document.getElementById('msg');
  el.textContent = text;
  el.className = 'msg ' + type;
  el.style.display = 'block';
}

function hideMsg() {
  document.getElementById('msg').style.display = 'none';
}

function getOutput() {
  return document.getElementById('output');
}

function setOutput(text, className) {
  var out = getOutput();
  out.textContent = text;
  out.className = 'output' + (className ? ' ' + className : '');
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Text to work on: a loaded file in memory, or whatever is in the editor. */
function getSource() {
  if (sourceText !== null) return sourceText.trim();
  return document.getElementById('input').value.trim();
}

/** Keep the DOM light: show a preview, keep the full string for download. */
function setResult(text, className) {
  lastResult = text;
  if (text.length > PREVIEW_LIMIT) {
    setOutput(text.slice(0, PREVIEW_LIMIT) +
      '\n\n... [preview truncated: ' + text.length.toLocaleString() +
      ' characters total. Use Download Result to save the full output.]', className);
  } else {
    setOutput(text, className);
  }
}

function errorAt(text, e) {
  var pos = typeof e.position === 'number' ? e.position : null;
  if (pos === null) {
    var m = String(e.message).match(/position (\d+)/);
    if (m) pos = parseInt(m[1], 10);
  }
  if (pos === null || pos > text.length) return '';
  var before = text.slice(0, pos);
  var line = before.split('\n').length;
  var col = pos - before.lastIndexOf('\n');
  return ' (line ' + line + ', column ' + col + ')';
}

function parseJSON(text, label) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    var msg = 'Invalid JSON: ' + e.message + errorAt(text, e);
    setResult('Error: ' + msg, 'error');
    showMsg(msg, 'error');
    return { ok: false };
  }
}

function formatJSON() {
  var input = getSource();
  if (!input) {
    showMsg('Please paste some JSON or open a file first.', 'error');
    return;
  }
  var r = parseJSON(input);
  if (!r.ok) return;
  var formatted = JSON.stringify(r.value, null, 2);
  setResult(formatted);
  showMsg('JSON formatted successfully (' + formatted.length.toLocaleString() + ' characters).', 'success');
}

function minifyJSON() {
  var input = getSource();
  if (!input) {
    showMsg('Please paste some JSON or open a file first.', 'error');
    return;
  }
  var r = parseJSON(input);
  if (!r.ok) return;
  var minified = JSON.stringify(r.value);
  setResult(minified);
  showMsg('JSON minified successfully (' + minified.length.toLocaleString() + ' characters).', 'success');
}

function validateJSON() {
  var input = getSource();
  if (!input) {
    showMsg('Please paste some JSON or open a file first.', 'error');
    return;
  }
  var r = parseJSON(input);
  if (!r.ok) return;
  var lines = input.split('\n').length;
  setResult('Valid JSON. ' + input.length.toLocaleString() + ' characters, ' +
    lines.toLocaleString() + ' lines.', 'success');
  showMsg('Your JSON is valid.', 'success');
}

function downloadResult() {
  var text = lastResult || getOutput().textContent;
  if (!text) {
    showMsg('Nothing to download yet. Format or minify first.', 'error');
    return;
  }
  var name = loadedFile ? loadedFile.name.replace(/\.[^.]+$/, '') : 'json';
  FileTools.download(text, name + '-formatted.json', 'application/json');
  showMsg('Saved as ' + name + '-formatted.json', 'success');
}

function copyOutput() {
  var text = lastResult || getOutput().textContent;
  if (!text) {
    showMsg('Nothing to copy.', 'error');
    return;
  }
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(function () {
      showMsg('Copied to clipboard.', 'success');
    }).catch(function () {
      showMsg('Copy failed. Please select and copy manually.', 'error');
    });
  } else {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showMsg('Copied to clipboard.', 'success'); }
    catch (e) { showMsg('Copy failed.', 'error'); }
    document.body.removeChild(ta);
  }
}

function onEditorInput() {
  if (sourceText !== null) {
    sourceText = null;
    var hint = document.getElementById('editorHint');
    hint.style.display = 'none';
  }
}

function renderFileCard(text) {
  var card = document.getElementById('jsonFileCard');
  var rows = [
    ['File', escapeHtml(loadedFile.name)],
    ['Size', FileTools.humanSize(loadedFile.size)],
    ['Characters', text.length.toLocaleString()],
    ['Lines', text.split('\n').length.toLocaleString()]
  ];
  card.innerHTML = rows.map(function (r) {
    return '<div class="row"><span>' + r[0] + '</span><span>' + r[1] + '</span></div>';
  }).join('');
  card.style.display = 'block';
}

function onFileLoaded(e) {
  var d = e.detail;
  loadedFile = d.file;
  sourceText = d.text;
  renderFileCard(d.text);
  var hint = document.getElementById('editorHint');
  var editor = document.getElementById('input');
  if (d.text.length > 512 * 1024) {
    editor.value = '';
    editor.placeholder = 'Loaded ' + loadedFile.name + ' (' + FileTools.humanSize(loadedFile.size) +
      '). Kept in memory so the page stays fast.';
    hint.innerHTML = 'Large file kept in memory; the editor box is empty. ' +
      (d.text.length <= EDITOR_LIMIT
        ? '<button class="btn-secondary btn" onclick="loadIntoEditor()" style="padding:4px 10px;font-size:12px;">Load into editor</button>'
        : 'Files over 1 MB cannot be moved into the editor; use Format, Minify and Download Result instead.');
    hint.style.display = 'block';
  } else {
    editor.value = d.text;
    hint.style.display = 'none';
  }
  formatJSON();
}

function loadIntoEditor() {
  if (sourceText === null || !loadedFile) return;
  if (sourceText.length > EDITOR_LIMIT) {
    showMsg('File is over 1 MB; format and download instead of editing.', 'error');
    return;
  }
  document.getElementById('input').value = sourceText;
  document.getElementById('editorHint').style.display = 'none';
  sourceText = null;
  showMsg('Loaded into the editor. Your edits now take priority.', 'success');
}

function clearAll() {
  document.getElementById('input').value = '';
  document.getElementById('jsonFileInput').value = '';
  document.getElementById('jsonFileCard').style.display = 'none';
  document.getElementById('editorHint').style.display = 'none';
  document.getElementById('jsonFileBar').querySelector('.file-meta').textContent = '';
  sourceText = null;
  lastResult = '';
  loadedFile = null;
  setOutput('');
  hideMsg();
}

document.getElementById('jsonFileBar').addEventListener('filetools:loaded', onFileLoaded);
