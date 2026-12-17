// Base64 Converter - text, images and arbitrary files. Pure vanilla JS, browser-only.
// Depends on js/file-utils.js (window.FileTools).

var currentMode = 'text';
var fileState = null;       // { file, bytes, mime }
var decodedBlob = null;     // Blob for binary / image decode results
var decodedName = 'decoded-file';
var previewUrl = null;

function showMsg(text, type) {
  var el = document.getElementById('msg');
  el.textContent = text;
  el.className = 'msg ' + type;
  el.style.display = 'block';
}

function hideMsg() {
  document.getElementById('msg').style.display = 'none';
}

function setOutput(text, className) {
  var out = document.getElementById('output');
  out.textContent = text;
  out.className = 'output' + (className ? ' ' + className : '');
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function currentFormat() {
  return document.getElementById('outputFormat').value;
}

function switchMode(mode) {
  currentMode = mode;
  document.getElementById('textMode').style.display = mode === 'text' ? '' : 'none';
  document.getElementById('fileMode').style.display = mode === 'file' ? '' : 'none';
  var t = document.getElementById('tabText');
  var f = document.getElementById('tabFile');
  t.className = mode === 'text' ? 'btn' : 'btn-secondary btn';
  f.className = mode === 'file' ? 'btn' : 'btn-secondary btn';
  hideMsg();
}

function bytesToHex(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += ('0' + bytes[i].toString(16)).slice(-2);
  return out;
}

function hexToBytes(str) {
  var s = String(str).replace(/\s+/g, '');
  var out = new Uint8Array(Math.floor(s.length / 2));
  for (var i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}

function textToBytes(text) {
  var utf8 = unescape(encodeURIComponent(text));
  var bytes = new Uint8Array(utf8.length);
  for (var i = 0; i < utf8.length; i++) bytes[i] = utf8.charCodeAt(i);
  return bytes;
}

/** Build the requested representation from raw bytes. */
function encodeBytes(bytes, fmt, mime) {
  var b64 = FileTools.bytesToBase64(bytes);
  if (fmt === 'url') return FileTools.urlSafeBase64(b64);
  if (fmt === 'data') return 'data:' + (mime || 'application/octet-stream') + ';base64,' + b64;
  if (fmt === 'hex') return bytesToHex(bytes);
  return b64;
}

function encodeBase64() {
  var input = document.getElementById('input').value;
  if (!input) {
    showMsg('Please enter some text first.', 'error');
    return;
  }
  try {
    var bytes = textToBytes(input);
    var result = encodeBytes(bytes, currentFormat(), 'text/plain;charset=utf-8');
    setOutput(result);
    hideDecoded();
    showMsg('Encoded ' + bytes.length + ' bytes into ' + result.length + ' characters.', 'success');
  } catch (e) {
    setOutput('Error: ' + e.message, 'error');
    showMsg('Encoding failed: ' + e.message, 'error');
  }
}

function encodeCurrent() {
  if (currentMode === 'file') encodeFile();
  else encodeBase64();
}

function encodeFile() {
  if (!fileState) {
    showMsg('Choose or drop a file in the Image / file tab first.', 'error');
    return;
  }
  try {
    var bytes = fileState.bytes;
    var result = encodeBytes(bytes, currentFormat(), fileState.mime);
    setOutput(result);
    hideDecoded();
    showMsg(fileState.file.name + ' encoded: ' + FileTools.humanSize(bytes.length) +
      ' became ' + result.length + ' characters.', 'success');
  } catch (e) {
    setOutput('Error: ' + e.message, 'error');
    showMsg('Encoding failed: ' + e.message, 'error');
  }
}

function looksLikeText(bytes) {
  var sample = bytes.subarray(0, 4096);
  var control = 0;
  for (var i = 0; i < sample.length; i++) {
    var c = sample[i];
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32)) control++;
  }
  if (control > sample.length * 0.02) return false;
  var text = FileTools.bytesToText(sample);
  return text.indexOf('\uFFFD') === -1;
}

function extForMime(mime) {
  var m = String(mime || '').toLowerCase();
  var map = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif',
    'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/x-icon': 'ico',
    'application/pdf': 'pdf', 'application/json': 'json', 'text/plain': 'txt',
    'text/csv': 'csv', 'application/zip': 'zip', 'audio/mpeg': 'mp3', 'video/mp4': 'mp4' };
  return map[m] || 'bin';
}

function showImage(url, caption) {
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
  previewUrl = url;
  document.getElementById('previewImg').src = url;
  document.getElementById('previewMeta').textContent = caption;
  document.getElementById('filePreview').style.display = 'block';
}

function hidePreview() {
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
  document.getElementById('previewImg').removeAttribute('src');
  document.getElementById('filePreview').style.display = 'none';
}

function hideDecoded() {
  decodedBlob = null;
  document.getElementById('downloadDecodedBtn').style.display = 'none';
}

function decodeBase64() {
  var input = document.getElementById('input').value.trim();
  if (!input) {
    showMsg('Please enter an encoded string first.', 'error');
    return;
  }
  try {
    var mime = 'application/octet-stream';
    if (/^data:/i.test(input)) {
      var mm = input.match(/^data:([^;,]+)/i);
      if (mm) mime = mm[1].replace(/^["']|["']$/g, '');
    }
    var bytes;
    var hexOnly = input.replace(/\s+/g, '');
    if (/^[0-9a-fA-F]+$/.test(hexOnly) && hexOnly.length > 1 && hexOnly.length % 2 === 0 &&
        !/^data:/i.test(input)) {
      bytes = hexToBytes(hexOnly);
    } else {
      bytes = FileTools.base64ToBytes(input);
    }
    decodedBlob = new Blob([bytes], { type: mime });
    decodedName = 'decoded-file.' + extForMime(mime);
    var btn = document.getElementById('downloadDecodedBtn');
    btn.style.display = 'inline-block';

    if (/^image\//i.test(mime)) {
      showImage(URL.createObjectURL(decodedBlob), 'Decoded image | ' + mime + ' | ' + FileTools.humanSize(bytes.length));
      setOutput('Image decoded (' + FileTools.humanSize(bytes.length) + '). Preview above; use "Download decoded file" to save it.');
      showMsg('Image decoded successfully.', 'success');
    } else if (looksLikeText(bytes)) {
      hidePreview();
      setOutput(FileTools.bytesToText(bytes));
      showMsg('Decoded ' + FileTools.humanSize(bytes.length) + ' of text.', 'success');
    } else {
      hidePreview();
      var prefix = bytesToHex(bytes.subarray(0, Math.min(256, bytes.length)));
      setOutput('Binary data decoded (' + FileTools.humanSize(bytes.length) + ', ' + mime + ').\n' +
        'First bytes (hex): ' + prefix + '\nUse "Download decoded file" to save the original bytes.');
      showMsg('Binary data decoded; download it instead of copying.', 'success');
    }
  } catch (e) {
    setOutput('Error: Invalid Base64 input.', 'error');
    showMsg('Invalid Base64: ' + e.message, 'error');
  }
}

function downloadDecoded() {
  if (!decodedBlob) {
    showMsg('Nothing decoded yet.', 'error');
    return;
  }
  FileTools.download(decodedBlob, decodedName, decodedBlob.type);
  showMsg('Saved as ' + decodedName, 'success');
}

function renderFileCard() {
  var card = document.getElementById('fileCard');
  var f = fileState.file;
  var rows = [
    ['File', escapeHtml(f.name)],
    ['Size', FileTools.humanSize(f.size)],
    ['Type', fileState.mime],
    ['Bytes', fileState.bytes.length.toLocaleString()],
    ['Base64 length', '~' + Math.ceil(fileState.bytes.length / 3) * 4 + ' characters']
  ];
  card.innerHTML = rows.map(function (r) {
    return '<div class="row"><span>' + r[0] + '</span><span>' + r[1] + '</span></div>';
  }).join('');
  card.style.display = 'block';
}

function onFileLoaded(e) {
  var d = e.detail;
  fileState = { file: d.file, bytes: d.bytes, mime: FileTools.guessMime(d.file) };
  renderFileCard();
  hideDecoded();
  if (/^image\//i.test(fileState.mime)) {
    showImage(URL.createObjectURL(new Blob([d.bytes], { type: fileState.mime })),
      d.file.name + ' | ' + fileState.mime + ' | ' + FileTools.humanSize(d.file.size));
  } else {
    hidePreview();
  }
  encodeFile();
}

function copyOutput() {
  var text = document.getElementById('output').textContent;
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

function clearAll() {
  document.getElementById('input').value = '';
  document.getElementById('base64FileInput').value = '';
  document.getElementById('fileCard').style.display = 'none';
  document.getElementById('base64FileBar').querySelector('.file-meta').textContent = '';
  fileState = null;
  hidePreview();
  hideDecoded();
  setOutput('');
  hideMsg();
}

document.getElementById('base64FileBar').addEventListener('filetools:loaded', onFileLoaded);
