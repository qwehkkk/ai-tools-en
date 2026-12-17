/**
 * file-utils.js - shared helpers for local-file input in browser-only tools.
 * Everything stays in the page: no upload, no network request, no dependency.
 *
 * Auto-wiring: any [data-file-tools] element becomes a chooser + drop zone.
 *   data-target="input"          id of the element that receives the text
 *   data-as="text|dataurl|bytes"  read mode (default: text)
 *   data-max="26214400"          size guard in bytes (default 25 MB)
 *   data-download="output"       id of the result element -> wires a Download button
 *   data-filename="result.txt"   default name for that download
 *
 * A "filetools:loaded" CustomEvent is dispatched on the bar with
 *   { detail: { file, text, dataUrl, bytes, mode } }
 * so a tool can opt into richer handling instead of plain text insertion.
 */
(function () {
  'use strict';

  var DEFAULT_MAX = 25 * 1024 * 1024;

  function humanSize(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }

  /** Chunked: String.fromCharCode.apply throws on large buffers. */
  function bytesToBase64(bytes) {
    var out = '';
    var CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return btoa(out);
  }

  /** Accepts standard, URL-safe, unpadded and data: URI forms. */
  function base64ToBytes(str) {
    var s = String(str).trim();
    var comma = s.indexOf(',');
    if (s.slice(0, 5).toLowerCase() === 'data:' && comma !== -1) s = s.slice(comma + 1);
    s = s.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
    var rem = s.length % 4;
    if (rem === 1) throw new Error('Invalid Base64 length.');
    if (rem) s += new Array(5 - rem).join('=');
    var bin = atob(s);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function bytesToText(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    return decodeURIComponent(escape(String.fromCharCode.apply(null, bytes)));
  }

  function urlSafeBase64(str) {
    return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function guessMime(file) {
    if (file && file.type) return file.type;
    var ext = (file && file.name ? file.name.split('.').pop() : '').toLowerCase();
    var map = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
      webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon',
      avif: 'image/avif', pdf: 'application/pdf', json: 'application/json', txt: 'text/plain',
      csv: 'text/csv', html: 'text/html', css: 'text/css', js: 'text/javascript',
      xml: 'application/xml', zip: 'application/zip', mp3: 'audio/mpeg', mp4: 'video/mp4' };
    return map[ext] || 'application/octet-stream';
  }

  function readAs(file, mode) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onerror = function () { reject(r.error || new Error('Could not read the file.')); };
      r.onload = function () {
        var res = { file: file, mode: mode, text: '', dataUrl: '', bytes: null };
        if (mode === 'dataurl') {
          res.dataUrl = r.result;
          res.text = r.result;
        } else if (mode === 'bytes') {
          res.bytes = new Uint8Array(r.result);
          res.text = bytesToText(res.bytes);
        } else {
          res.text = r.result;
        }
        resolve(res);
      };
      if (mode === 'dataurl') r.readAsDataURL(file);
      else if (mode === 'bytes') r.readAsArrayBuffer(file);
      else r.readAsText(file, 'utf-8');
    });
  }

  function download(data, filename, mime) {
    var blob = (data instanceof Blob) ? data : new Blob(
      [typeof data === 'string' ? data : data], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || 'result.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function byId(id) { return id ? document.getElementById(id) : null; }

  function setValue(node, value, events) {
    if (!node) return;
    if ('value' in node) node.value = value;
    else node.textContent = value;
    // Some tools recalculate on input/change; opt in with data-dispatch="input".
    if (events) {
      String(events).split(',').forEach(function (name) {
        var ev = name.trim();
        if (ev) node.dispatchEvent(new Event(ev, { bubbles: true }));
      });
    }
  }

  function getValue(node) {
    if (!node) return '';
    return ('value' in node) ? node.value : node.textContent;
  }

  function showMeta(bar, text) {
    var meta = bar.querySelector('.file-meta');
    if (meta) meta.textContent = text;
  }

  function handleFile(bar, file) {
    if (!file) return;
    var max = parseInt(bar.getAttribute('data-max'), 10) || DEFAULT_MAX;
    if (file.size > max) {
      showMeta(bar, 'File is ' + humanSize(file.size) + '; this tool handles up to ' + humanSize(max) + '.');
      return;
    }
    var mode = bar.getAttribute('data-as') || 'text';
    showMeta(bar, 'Reading ' + file.name + ' (' + humanSize(file.size) + ')...');
    readAs(file, mode).then(function (res) {
      var target = byId(bar.getAttribute('data-target'));
      if (target) setValue(target, res.text, bar.getAttribute('data-dispatch'));
      showMeta(bar, file.name + ' | ' + humanSize(file.size) + ' | ' + guessMime(file));
      bar.dispatchEvent(new CustomEvent('filetools:loaded', { detail: res }));
    }).catch(function (e) {
      showMeta(bar, 'Could not read file: ' + e.message);
    });
  }

  function bindBar(bar) {
    var input = bar.querySelector('input[type="file"]');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      bar.insertBefore(input, bar.firstChild);
    }
    var accept = bar.getAttribute('data-accept');
    if (accept) input.setAttribute('accept', accept);
    input.addEventListener('change', function (e) { handleFile(bar, e.target.files[0]); });

    ['dragenter', 'dragover'].forEach(function (ev) {
      bar.addEventListener(ev, function (e) {
        e.preventDefault();
        e.stopPropagation();
        bar.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      bar.addEventListener(ev, function (e) {
        e.preventDefault();
        e.stopPropagation();
        bar.classList.remove('is-dragover');
      });
    });
    bar.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      handleFile(bar, f);
    });
  }

  function bindDownloadButtons() {
    var buttons = document.querySelectorAll('[data-download]');
    for (var i = 0; i < buttons.length; i++) {
      (function (btn) {
        if (btn.dataset.fileToolsBound) return;
        btn.dataset.fileToolsBound = '1';
        btn.addEventListener('click', function () {
          var node = byId(btn.getAttribute('data-download'));
          var text = getValue(node);
          if (!text) return;
          var mime = btn.getAttribute('data-mime') || 'text/plain;charset=utf-8';
          download(text, btn.getAttribute('data-filename') || 'result.txt', mime);
        });
      })(buttons[i]);
    }
  }

  function init() {
    var bars = document.querySelectorAll('[data-file-tools]');
    for (var i = 0; i < bars.length; i++) bindBar(bars[i]);
    bindDownloadButtons();
  }

  window.FileTools = {
    humanSize: humanSize,
    bytesToBase64: bytesToBase64,
    base64ToBytes: base64ToBytes,
    bytesToText: bytesToText,
    urlSafeBase64: urlSafeBase64,
    guessMime: guessMime,
    readAs: readAs,
    download: download,
    getValue: getValue,
    setValue: setValue,
    init: init
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
