/* EVE Live — consumes the eve.emulator service through the host broker.
 *
 * This page never names a provider extension: it asks the broker which
 * extension publishes `eve.emulator` and calls methods on it.
 */
(function () {
  'use strict';

  var SERVICE = 'eve.emulator';
  var connected = false;
  var lastSeq = 0;
  var chipGen = 'BT82X';
  var chipPart = 'BT820';
  var assets = [];
  var assetSeq = 0;

  // ------------------------------------------------------------- utilities

  function log(text) {
    var el = document.getElementById('log');
    if (!el) return;
    var line = '[' + new Date().toLocaleTimeString() + '] ' + text;
    el.textContent = (el.textContent ? el.textContent + '\n' : '') + line;
    el.scrollTop = el.scrollHeight;
  }

  function showError(text) {
    var el = document.getElementById('error-panel');
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.classList.remove('hidden');
    el.textContent = text;
  }

  function setStatus(text) {
    var el = document.getElementById('run-status');
    if (el) el.textContent = text || '';
  }

  function renderKv(id, rows, empty) {
    var el = document.getElementById(id);
    if (!el) return;
    if (!rows || !rows.length) {
      el.innerHTML = '<span class="dim">' + (empty || '—') + '</span>';
      return;
    }
    el.innerHTML = rows.map(function (r) {
      return '<span class="k">' + r[0] + '</span><span>' + String(r[1]) + '</span>';
    }).join('');
  }

  function esc(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** Every call goes through the broker; this page never names a provider. */
  function call(method, args) {
    return API_EAB_callService({
      service: SERVICE,
      method: method,
      args: args || {},
    }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || 'service call failed');
      return r.result;
    });
  }

  function hex32(value) {
    return '0x' + (value >>> 0).toString(16).toUpperCase().padStart(8, '0');
  }

  /** Little-endian hex bytes for a word list, as the provider expects. */
  function wordsToHex(words) {
    return words.map(function (word) {
      var v = word >>> 0;
      return [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]
        .map(function (b) { return b.toString(16).padStart(2, '0'); })
        .join('');
    }).join('');
  }

  function baseName(path) {
    var parts = String(path || '').split(/[\\/]/);
    return parts[parts.length - 1] || 'asset';
  }

  // ------------------------------------------------------------------ chip

  function chipValue() {
    if (chipPart) return chipPart;
    var parts = EVE.CHIP_PARTS[chipGen];
    return (parts && parts[0]) || 'BT820';
  }

  function chipLabel(which) {
    var box = document.getElementById(which === 'gen' ? 'chip-gen' : 'chip-name');
    if (!box) return null;
    var parent = box.parentElement;
    return parent ? parent.querySelector('[data-chip-label="' + which + '"]') : null;
  }

  function syncChipPicker() {
    var picker = document.getElementById('chip-one');
    if (!picker) return;
    picker.value = chipPart ? 'part:' + chipPart : (chipGen ? 'gen:' + chipGen : '');
  }

  function buildChipPicker() {
    var picker = document.getElementById('chip-one');
    if (!picker || picker.querySelector('optgroup')) return;
    EVE.CHIP_ORDER.forEach(function (gen) {
      var group = document.createElement('optgroup');
      group.label = gen;
      (EVE.CHIP_PARTS[gen] || []).forEach(function (part) {
        var option = document.createElement('option');
        option.value = 'part:' + part;
        option.textContent = part;
        group.appendChild(option);
      });
      picker.appendChild(group);
    });
    picker.addEventListener('change', function () {
      var pick = String(picker.value || '').split(':');
      if (pick[0] !== 'part' || !pick[1]) return;
      var gen = EVE.CHIP_GEN[pick[1]] || chipGen;
      chipGen = gen;
      chipPart = pick[1];
      var genBox = document.getElementById('chip-gen');
      var partBox = document.getElementById('chip-name');
      if (genBox) genBox.value = gen;
      if (partBox) partBox.value = pick[1];
      onChipChanged();
    });
    syncChipPicker();
  }

  function onChipPick(which) {
    var genBox = document.getElementById('chip-gen');
    var partBox = document.getElementById('chip-name');
    if (!genBox || !partBox) return;
    if (which === 'gen') {
      chipGen = genBox.value || '';
      chipPart = '';
      partBox.value = '';
    } else {
      chipPart = partBox.value || '';
      chipGen = chipPart ? (EVE.CHIP_GEN[chipPart] || '') : '';
      genBox.value = chipGen;
    }
    ['gen', 'part'].forEach(function (kind) {
      var label = chipLabel(kind);
      if (label) label.style.fontWeight = kind === which ? '700' : '';
    });
    syncChipPicker();
    onChipChanged();
  }

  function onChipChanged() {
    refreshCommandPicker();
    renderRegisterList();
    highlightEditor();
  }

  // ------------------------------------------------------- command picker

  function refreshCommandPicker() {
    var pick = document.getElementById('cmd-pick');
    if (!pick) return;
    var chip = chipValue();
    var groups = [
      { label: 'Coprocessor', list: EVE.commands('copro', chip) },
      { label: 'Display list', list: EVE.commands('dl', chip) },
    ];
    pick.innerHTML = groups.map(function (group) {
      return '<optgroup label="' + esc(group.label) + '">' + group.list.map(function (entry) {
        var hint = entry.args.length ? ' — ' + entry.args.join(', ') : '';
        return '<option value="' + esc(entry.name) + '">' + esc(entry.name + hint) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }

  function insertPicked() {
    var pick = document.getElementById('cmd-pick');
    var editor = document.getElementById('editor');
    if (!pick || !editor) return;
    var entry = EVE.findCommand(pick.value, chipValue());
    if (!entry) return;
    insertLine(entry.name + '()');
    // Put the caret between the parentheses so the argument picker is one hover away.
    var caret = editor.selectionStart - 1;
    editor.selectionStart = caret;
    editor.selectionEnd = caret;
    editor.focus();
  }

  function insertLine(text) {
    var editor = document.getElementById('editor');
    if (!editor) return;
    var start = editor.selectionStart;
    var before = editor.value.slice(0, start);
    var after = editor.value.slice(editor.selectionEnd);
    var prefix = before && !/\n$/.test(before) ? '\n' : '';
    editor.value = before + prefix + text + after;
    var caret = (before + prefix + text).length;
    editor.selectionStart = caret;
    editor.selectionEnd = caret;
    highlightEditor();
  }

  // --------------------------------------------------------------- editor

  var suggestIndex = -1;
  var suggestItems = [];

  function editorLineInfo() {
    var editor = document.getElementById('editor');
    if (!editor) return null;
    var caret = editor.selectionStart;
    var before = editor.value.slice(0, caret);
    var lineStart = before.lastIndexOf('\n') + 1;
    var lineEnd = editor.value.indexOf('\n', caret);
    if (lineEnd < 0) lineEnd = editor.value.length;
    var line = editor.value.slice(lineStart, lineEnd);
    var offset = caret - lineStart;
    var head = line.slice(0, offset);
    var match = /^\s*([A-Za-z_][A-Za-z0-9_]*)?$/.exec(head);
    return {
      editor: editor,
      lineStart: lineStart,
      lineEnd: lineEnd,
      line: line,
      offset: offset,
      token: match ? (match[1] || '') : null,
      lineIndex: before.split('\n').length - 1,
    };
  }

  function highlightEditor() {
    var editor = document.getElementById('editor');
    var out = document.getElementById('editor-highlight');
    if (!editor || !out) return;
    var chip = chipValue();
    var html = editor.value.split('\n').map(function (line) {
      return highlightLine(line, chip);
    }).join('\n');
    out.innerHTML = html + '\n';
    out.scrollTop = editor.scrollTop;
    out.scrollLeft = editor.scrollLeft;
    var count = document.getElementById('editor-count');
    if (count) {
      var parsed = EVE.parse(editor.value, chip);
      count.textContent = String(parsed.words.length);
    }
  }

  /** Colour one argument token; `data-arg` marks the ones with a constant list. */
  function argSpan(text, entry, index) {
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    var lead = m[1];
    var token = m[2];
    var trail = m[3];
    if (!token) return esc(text);
    var values = EVE.argEnum(entry, index);
    var cls;
    if (values && values[token.toUpperCase()] !== undefined) cls = 'tok-const';
    else if (EVE.toNum(token) === null) cls = 'tok-bad';
    else cls = /^0x/i.test(token) ? 'tok-hex' : 'tok-num';
    var attr = values ? ' data-arg="' + index + '"' : '';
    return esc(lead) + '<span class="' + cls + '"' + attr + '>' + esc(token) + '</span>' + esc(trail);
  }

  function highlightLine(line, chip) {
    var semi = line.indexOf(';');
    var body = semi >= 0 ? line.slice(0, semi) : line;
    var comment = semi >= 0 ? line.slice(semi) : '';
    var tail = comment ? '<span class="tok-comment">' + esc(comment) + '</span>' : '';
    var m = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)?([\s\S]*)$/.exec(body);
    var lead = m[1] || '';
    var name = m[2] || '';
    var rest = m[3] || '';
    if (!name) {
      return esc(lead) + rest.split(/(\s+|,)/).map(function (token) {
        if (!token || /^\s+$/.test(token) || token === ',') return esc(token);
        var cls = EVE.toNum(token) === null ? 'tok-bad' : (/^0x/i.test(token) ? 'tok-hex' : 'tok-num');
        return '<span class="' + cls + '">' + esc(token) + '</span>';
      }).join('') + tail;
    }
    var entry = EVE.findCommand(name, chip);
    var html = esc(lead) + '<span class="' + (entry ? 'tok-cmd' : 'tok-bad') + '">' + esc(name) + '</span>';
    var open = rest.indexOf('(');
    if (open < 0) {
      return html + rest.split(/(\s+|,)/).map(function (token) {
        if (!token || /^\s+$/.test(token) || token === ',') return esc(token);
        var cls = EVE.toNum(token) === null ? 'tok-bad' : (/^0x/i.test(token) ? 'tok-hex' : 'tok-num');
        return '<span class="' + cls + '">' + esc(token) + '</span>';
      }).join('') + tail;
    }
    html += esc(rest.slice(0, open)) + '<span class="tok-paren">(</span>';
    var inner = rest.slice(open + 1);
    var close = inner.lastIndexOf(')');
    var argText = close < 0 ? inner : inner.slice(0, close);
    var after = close < 0 ? '' : inner.slice(close);
    html += argText.split(',').map(function (part, index) {
      var sep = index ? '<span class="tok-paren">,</span>' : '';
      return sep + argSpan(part, entry, index);
    }).join('');
    if (after) html += '<span class="tok-paren">' + esc(after) + '</span>';
    return html + tail;
  }

  function hideSuggest() {
    var box = document.getElementById('editor-suggest');
    if (box) box.classList.add('hidden');
    suggestItems = [];
    suggestIndex = -1;
  }

  function showSuggest(force) {
    var info = editorLineInfo();
    var box = document.getElementById('editor-suggest');
    if (!info || !box) return;
    if (info.token === null) { hideSuggest(); return; }
    var chip = chipValue();
    var query = info.token.toUpperCase();
    var list = EVE.allCommands(chip).filter(function (entry) {
      return !query || entry.name.indexOf(query) === 0 || entry.name.indexOf(query) >= 0;
    });
    if (!force && !query) { hideSuggest(); return; }
    if (!list.length) { hideSuggest(); return; }
    suggestItems = list.slice(0, 40);
    suggestIndex = 0;
    box.innerHTML = suggestItems.map(function (entry, index) {
      return '<div class="sug' + (index === 0 ? ' is-active' : '') + '" data-index="' + index + '" role="option">' +
        '<span class="sug-name">' + esc(entry.name) + '</span>' +
        '<span class="sug-args">' + esc(entry.args.join(', ')) + '</span>' +
        '<span class="sug-kind">' + (entry.kind === 'copro' ? 'copro' : 'dl') + '</span>' +
        '</div>';
    }).join('');
    box.classList.remove('hidden');
    positionSuggest(info);
  }

  function positionSuggest(info) {
    var box = document.getElementById('editor-suggest');
    if (!box) return;
    var style = window.getComputedStyle(info.editor);
    var lineHeight = parseFloat(style.lineHeight) || 17;
    var padTop = parseFloat(style.paddingTop) || 6;
    var top = padTop + (info.lineIndex + 1) * lineHeight - info.editor.scrollTop;
    box.style.top = Math.max(0, top) + 'px';
  }

  function moveSuggest(step) {
    var box = document.getElementById('editor-suggest');
    if (!box || box.classList.contains('hidden') || !suggestItems.length) return false;
    suggestIndex = (suggestIndex + step + suggestItems.length) % suggestItems.length;
    var nodes = box.querySelectorAll('.sug');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].classList.toggle('is-active', i === suggestIndex);
    }
    if (nodes[suggestIndex] && nodes[suggestIndex].scrollIntoView) {
      nodes[suggestIndex].scrollIntoView({ block: 'nearest' });
    }
    return true;
  }

  function acceptSuggest() {
    var box = document.getElementById('editor-suggest');
    if (!box || box.classList.contains('hidden') || !suggestItems.length) return false;
    var entry = suggestItems[suggestIndex];
    var info = editorLineInfo();
    if (!entry || !info) return false;
    var editor = info.editor;
    var head = info.line.slice(0, info.offset);
    var lead = /^\s*/.exec(head)[0];
    var rest = info.line.slice(info.offset);
    var text = lead + entry.name + '()';
    editor.value = editor.value.slice(0, info.lineStart) + text + rest + editor.value.slice(info.lineEnd);
    var caret = info.lineStart + text.length - 1;
    editor.selectionStart = caret;
    editor.selectionEnd = caret;
    hideSuggest();
    highlightEditor();
    return true;
  }

  function wireEditor() {
    var editor = document.getElementById('editor');
    var box = document.getElementById('editor-suggest');
    if (!editor) return;
    editor.addEventListener('input', function () {
      highlightEditor();
      showSuggest(false);
    });
    editor.addEventListener('scroll', function () {
      var out = document.getElementById('editor-highlight');
      if (out) {
        out.scrollTop = editor.scrollTop;
        out.scrollLeft = editor.scrollLeft;
      }
      hideSuggest();
    });
    editor.addEventListener('blur', function () {
      setTimeout(hideSuggest, 120);
    });
    editor.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' && moveSuggest(1)) { ev.preventDefault(); return; }
      if (ev.key === 'ArrowUp' && moveSuggest(-1)) { ev.preventDefault(); return; }
      if ((ev.key === 'Enter' || ev.key === 'Tab') && acceptSuggest()) { ev.preventDefault(); return; }
      if (ev.key === 'Escape') { hideSuggest(); return; }
      if (ev.key === ' ' && ev.ctrlKey) { ev.preventDefault(); showSuggest(true); }
    });
    if (box) {
      box.addEventListener('mousedown', function (ev) {
        var node = ev.target.closest('.sug');
        if (!node) return;
        ev.preventDefault();
        suggestIndex = parseInt(node.getAttribute('data-index'), 10) || 0;
        acceptSuggest();
        editor.focus();
      });
    }
  }

  function clearEditor() {
    var editor = document.getElementById('editor');
    if (!editor) return;
    editor.value = '';
    highlightEditor();
    hideSuggest();
    hideArgPop();
  }

  // ------------------------------------------------- argument constant picker
  //
  // The textarea paints transparent text over the highlight layer, so the
  // pointer never lands on a span. The editor is monospace, so the character
  // under the mouse is derived from the box metrics instead.

  var argPopTimer = 0;
  var argPopTarget = null;

  function charMetrics(editor) {
    var style = window.getComputedStyle(editor);
    var lineHeight = parseFloat(style.lineHeight) || 17;
    var canvas = charMetrics.canvas || (charMetrics.canvas = document.createElement('canvas'));
    var ctx = canvas.getContext('2d');
    ctx.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    return {
      lineHeight: lineHeight,
      charWidth: ctx.measureText('M').width || 8,
      padTop: parseFloat(style.paddingTop) || 0,
      padLeft: parseFloat(style.paddingLeft) || 0,
    };
  }

  /** The argument token under a client point, or null. */
  function argAtPoint(editor, clientX, clientY) {
    var rect = editor.getBoundingClientRect();
    var m = charMetrics(editor);
    var row = Math.floor((clientY - rect.top - m.padTop + editor.scrollTop) / m.lineHeight);
    var col = Math.round((clientX - rect.left - m.padLeft + editor.scrollLeft) / m.charWidth);
    var lines = editor.value.split('\n');
    if (row < 0 || row >= lines.length) return null;
    var line = lines[row];
    var split = EVE.splitCommand(line);
    if (!split) return null;
    var entry = EVE.findCommand(split.name, chipValue());
    if (!entry) return null;
    var open = line.indexOf('(');
    if (open < 0) return null;
    var close = line.lastIndexOf(')');
    var inner = line.slice(open + 1, close < 0 ? line.length : close);
    var cursor = col - open - 1;
    if (cursor < 0 || cursor > inner.length) return null;
    var start = 0;
    var index = 0;
    var parts = inner.split(',');
    for (var i = 0; i < parts.length; i++) {
      var end = start + parts[i].length;
      if (cursor >= start && cursor <= end) {
        index = i;
        break;
      }
      start = end + 1;
    }
    var values = EVE.argEnum(entry, index);
    if (!values) return null;
    var raw = parts[index] || '';
    var lead = /^\s*/.exec(raw)[0].length;
    var token = raw.trim();
    return {
      entry: entry,
      index: index,
      values: values,
      token: token,
      row: row,
      startCol: open + 1 + start + lead,
      endCol: open + 1 + start + lead + token.length,
      metrics: m,
      rect: rect,
    };
  }

  function hideArgPop() {
    var box = document.getElementById('arg-pop');
    if (box) box.classList.add('hidden');
    argPopTarget = null;
  }

  function showArgPop(hit) {
    var box = document.getElementById('arg-pop');
    var editor = document.getElementById('editor');
    if (!box || !editor) return;
    var names = Object.keys(hit.values);
    if (!names.length) { hideArgPop(); return; }
    argPopTarget = hit;
    box.innerHTML = names.map(function (name) {
      var active = name === hit.token.toUpperCase() ? ' is-active' : '';
      return '<button type="button" class="arg-opt' + active + '" data-value="' + esc(name) + '">' +
        esc(name) + '<span class="arg-val">' + hit.values[name] + '</span></button>';
    }).join('');
    box.classList.remove('hidden');
    var m = hit.metrics;
    var left = hit.rect.left + m.padLeft + hit.startCol * m.charWidth - editor.scrollLeft;
    var top = hit.rect.top + m.padTop + (hit.row + 1) * m.lineHeight - editor.scrollTop;
    box.style.left = Math.max(4, left) + 'px';
    box.style.top = Math.max(4, top) + 'px';
  }

  function applyArgValue(name) {
    var hit = argPopTarget;
    var editor = document.getElementById('editor');
    if (!hit || !editor) return;
    var lines = editor.value.split('\n');
    var line = lines[hit.row] || '';
    lines[hit.row] = line.slice(0, hit.startCol) + name + line.slice(hit.endCol);
    editor.value = lines.join('\n');
    var caret = hit.startCol + name.length;
    var offset = 0;
    for (var i = 0; i < hit.row; i++) offset += lines[i].length + 1;
    editor.selectionStart = offset + caret;
    editor.selectionEnd = offset + caret;
    hideArgPop();
    highlightEditor();
    editor.focus();
  }

  function wireArgPop() {
    var editor = document.getElementById('editor');
    var box = document.getElementById('arg-pop');
    if (!editor || !box) return;
    editor.addEventListener('mousemove', function (ev) {
      if (argPopTimer) { clearTimeout(argPopTimer); argPopTimer = 0; }
      var hit = argAtPoint(editor, ev.clientX, ev.clientY);
      if (!hit) { hideArgPop(); return; }
      if (argPopTarget && argPopTarget.row === hit.row && argPopTarget.index === hit.index) return;
      showArgPop(hit);
    });
    editor.addEventListener('mouseleave', function () {
      argPopTimer = setTimeout(hideArgPop, 220);
    });
    editor.addEventListener('scroll', hideArgPop);
    editor.addEventListener('input', hideArgPop);
    box.addEventListener('mouseenter', function () {
      if (argPopTimer) { clearTimeout(argPopTimer); argPopTimer = 0; }
    });
    box.addEventListener('mouseleave', function () {
      argPopTimer = setTimeout(hideArgPop, 220);
    });
    box.addEventListener('mousedown', function (ev) {
      var btn = ev.target.closest('.arg-opt');
      if (!btn) return;
      ev.preventDefault();
      applyArgValue(btn.getAttribute('data-value'));
    });
  }

  function runEditor() {
    showError('');
    var editor = document.getElementById('editor');
    if (!editor) return;
    var parsed = EVE.parse(editor.value, chipValue());
    if (parsed.errors.length) {
      showError(parsed.errors[0]);
      return;
    }
    if (!parsed.words.length) {
      showError('the editor is empty');
      return;
    }
    call('coprocessor', { hex: wordsToHex(parsed.words), timeoutMs: 3000 }).then(function (data) {
      log('sent ' + parsed.words.length + ' word(s) → ' + data.bytes + ' byte(s), frame ' + data.seq);
      return refreshViewport();
    }).catch(function (err) {
      showError(err.message);
      log('execute failed: ' + err.message);
    });
  }

  function readBack() {
    showError('');
    call('displayList', {}).then(function (data) {
      var words = (data.words || []).map(function (w) { return w.value >>> 0; });
      var lines = EVE.disassemble(words, chipValue());
      var editor = document.getElementById('editor');
      if (editor) editor.value = lines.join('\n');
      highlightEditor();
      log('read back ' + words.length + ' word(s)');
    }).catch(function (err) {
      showError(err.message);
      log('read back failed: ' + err.message);
    });
  }

  // ------------------------------------------------------------ registers

  function renderRegisterList() {
    var pick = document.getElementById('reg-pick');
    var search = document.getElementById('reg-search');
    if (!pick) return;
    var chip = chipValue();
    var list = EVE_REGISTERS.search(search ? search.value : '', chip);
    pick.innerHTML = list.map(function (entry) {
      return '<option value="' + esc(entry.name) + '">' + esc(entry.name) +
        ' · 0x' + entry.addr.toString(16).toUpperCase() + '</option>';
    }).join('');
    var count = document.getElementById('reg-count');
    if (count) count.textContent = String(list.length);
    var addr = document.getElementById('reg-addr');
    if (addr) {
      var current = EVE_REGISTERS.resolve(addr.value, chip);
      var match = current === null ? null : EVE_REGISTERS.byAddress(current, chip);
      if (match) pick.value = match.name;
    }
  }

  function onRegisterPick() {
    var pick = document.getElementById('reg-pick');
    var addr = document.getElementById('reg-addr');
    if (!pick || !addr) return;
    var entry = EVE_REGISTERS.byName(pick.value, chipValue());
    if (entry) addr.value = '0x' + entry.addr.toString(16).toUpperCase();
  }

  function writeReg() {
    showError('');
    var chip = chipValue();
    var address = EVE_REGISTERS.resolve(document.getElementById('reg-addr').value, chip);
    if (address === null) {
      showError('enter a register name or an address');
      return;
    }
    var value = EVE.toNum(document.getElementById('reg-value').value);
    if (value === null) {
      showError('enter a value to write');
      return;
    }
    call('writeRegister', { address: '0x' + address.toString(16), value: value }).then(function (data) {
      log('wrote ' + hex32(value) + ' to ' + data.address);
      return readRegs();
    }).catch(function (err) {
      showError(err.message);
      log('write failed: ' + err.message);
    });
  }

  function readRegs() {
    showError('');
    var chip = chipValue();
    var address = EVE_REGISTERS.resolve(document.getElementById('reg-addr').value, chip);
    if (address === null) address = 0x302000;
    return call('readRegisters', { from: '0x' + address.toString(16), count: 32 }).then(function (data) {
      var el = document.getElementById('reg-kv');
      if (!el) return;
      el.innerHTML = (data.registers || []).map(function (reg) {
        var label = reg.name || reg.address;
        return '<span class="k">' + esc(label) + '</span><span>' + esc(reg.hex) + '</span>';
      }).join('');
      log('read ' + (data.registers || []).length + ' register(s) from ' + data.from);
    }).catch(function (err) {
      showError(err.message);
      log('read failed: ' + err.message);
    });
  }

  // --------------------------------------------------------------- assets

  function assetNextAddr() {
    var end = 0;
    assets.forEach(function (entry) {
      var addr = EVE.toNum(entry.addr);
      if (addr === null) return;
      // Before an upload the size is unknown, so reserve a 64 KiB slot.
      end = Math.max(end, addr + (entry.bytes || 0x10000));
    });
    return end;
  }

  var STORAGE = [
    { id: 'file', label: 'file' },
    { id: 'ramg', label: 'RAM_G' },
    { id: 'flash', label: 'flash' },
  ];

  var IMAGE_EXT = /\.(png|jpe?g|bmp|gif|webp)$/i;
  var VIDEO_EXT = /\.(mp4|webm|mov|mkv|avi|m4v)$/i;

  function assetKind(entry) {
    if (!entry || !entry.src) return 'none';
    if (IMAGE_EXT.test(entry.src)) return 'image';
    if (VIDEO_EXT.test(entry.src)) return 'video';
    return 'icon';
  }

  function assetIcon(entry) {
    var ext = (String(entry.src || '').match(/\.([^.\\/]+)$/) || [, ''])[1].toUpperCase();
    if (/^(WAV|MP3|OGG|FLAC|M4A|AAC)$/.test(ext)) return '🎵';
    if (/^(TTF|OTF|WOFF2?)$/.test(ext)) return '🔤';
    if (/^(BIN|RAW|DAT)$/.test(ext)) return '🧱';
    if (/^(JPG|JPEG|PNG|BMP|GIF|WEBP)$/.test(ext)) return '🖼️';
    if (/^(MP4|WEBM|MOV|MKV|AVI|M4V)$/.test(ext)) return '🎬';
    return '📄';
  }

  function storageSelect(index, value) {
    return '<select id="asset-storage-' + index + '" class="input-field asset-storage form-select"' +
      ' title="Where the asset is stored"' +
      ' onchange="assetField(' + index + ',\'storage\',this.value)">' +
      STORAGE.map(function (item) {
        return '<option value="' + item.id + '"' + (item.id === value ? ' selected' : '') + '>' +
          esc(item.label) + '</option>';
      }).join('') + '</select>';
  }

  /** The small preview cell: a thumbnail when one can be decoded, an icon otherwise. */
  function assetThumb(entry, index) {
    var kind = assetKind(entry);
    var title = entry.src ? entry.src : 'no source file';
    var inner;
    if (entry.thumb) {
      inner = '<img src="' + entry.thumb + '" alt="">';
    } else if (kind === 'icon' || kind === 'none') {
      inner = '<span class="asset-thumb-icon">' + assetIcon(entry) + '</span>';
    } else {
      inner = '<span class="asset-thumb-icon">…</span>';
    }
    return '<div class="asset-thumb' + (entry.src ? '' : ' is-empty') + '" data-idx="' + index + '"' +
      ' draggable="' + (entry.src ? 'true' : 'false') + '" title="' + esc(title) +
      ' — drag onto the viewport to draw it">' + inner + '</div>';
  }

  function renderAssets() {
    var list = document.getElementById('asset-entries');
    var empty = document.getElementById('asset-empty');
    var count = document.getElementById('asset-count');
    var clear = document.getElementById('btn-clear-assets');
    if (!list) return;
    if (count) count.textContent = String(assets.length);
    if (empty) empty.classList.toggle('hidden', assets.length > 0);
    if (clear) clear.classList.toggle('hidden', assets.length === 0);
    list.innerHTML = assets.map(function (entry, index) {
      var isFile = entry.storage === 'file';
      return '<div class="asset-entry' + (entry.state ? ' ' + entry.state : '') + '" data-idx="' + index + '">' +
        '<div class="asset-entry-progress" aria-hidden="true"><div class="asset-entry-progress-fill" style="width:' +
        (entry.percent || 0) + '%"></div></div>' +
        '<span class="asset-entry-no">#' + (index + 1) + '</span>' +
        '<button class="asset-remove" type="button" title="Remove this entry" aria-label="Remove entry ' + (index + 1) + '"' +
        ' onclick="assetRemove(' + index + ')">−</button>' +
        '<input class="input-field asset-name form-control" type="text" placeholder="name" title="Asset name"' +
        ' value="' + esc(entry.name) + '" oninput="assetField(' + index + ',\'name\',this.value)">' +
        storageSelect(index, entry.storage) +
        '<input class="input-field asset-addr code form-control" type="text" placeholder="RAM_G" title="RAM_G address"' +
        ' value="' + esc(entry.addr) + '"' + (isFile ? ' disabled' : '') +
        ' oninput="assetField(' + index + ',\'addr\',this.value)">' +
        assetThumb(entry, index) +
        '<button class="btn btn-secondary asset-browse" type="button" title="Pick a source file"' +
        ' onclick="assetBrowse(' + index + ')">Browse…</button>' +
        '<span class="asset-entry-status">' + esc(entry.status || '') + '</span>' +
        '</div>';
    }).join('');
    assets.forEach(function (entry, index) {
      if (entry.src && !entry.thumb && !entry.thumbTried) loadThumb(index);
    });
  }

  /** Decode a thumbnail (image, or the first frame of a video) for one entry. */
  function loadThumb(index) {
    var entry = assets[index];
    if (!entry || !entry.src) return;
    var kind = assetKind(entry);
    if (kind === 'icon') { entry.thumbTried = true; return; }
    entry.thumbTried = true;
    API_EAB_readFileAsBase64({ path: entry.src }).then(function (r) {
      if (!r || !r.ok || !r.data) return;
      var url = String(r.data);
      if (url.indexOf('data:') !== 0) url = 'data:application/octet-stream;base64,' + url;
      if (kind === 'image') return decodeImage(url).then(function (img) {
        return { image: img, w: img.naturalWidth, h: img.naturalHeight };
      });
      return decodeVideoFrame(url);
    }).then(function (frame) {
      if (!frame) return;
      entry.thumb = drawThumb(frame.image, frame.w, frame.h);
      entry.w = frame.w;
      entry.h = frame.h;
      var cell = document.querySelector('.asset-thumb[data-idx="' + index + '"]');
      if (cell) {
        cell.innerHTML = '<img src="' + entry.thumb + '" alt="">';
        cell.setAttribute('draggable', 'true');
        cell.classList.remove('is-empty');
      }
    }).catch(function () {
      // No decodable frame: fall back to the file-type icon.
      var cell = document.querySelector('.asset-thumb[data-idx="' + index + '"]');
      if (cell) cell.innerHTML = '<span class="asset-thumb-icon">' + assetIcon(entry) + '</span>';
    });
  }

  function decodeImage(url) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('cannot decode the image')); };
      img.src = url;
    });
  }

  function decodeVideoFrame(url) {
    return new Promise(function (resolve, reject) {
      var video = document.createElement('video');
      video.muted = true;
      video.preload = 'auto';
      video.onerror = function () { reject(new Error('cannot decode the video')); };
      video.onloadeddata = function () {
        var w = video.videoWidth;
        var h = video.videoHeight;
        if (!w || !h) { reject(new Error('the video has no frame')); return; }
        video.currentTime = Math.min(0.1, (video.duration || 1) / 2);
        video.onseeked = function () {
          resolve({ image: video, w: w, h: h });
        };
      };
      video.src = url;
    });
  }

  /** Scale a decoded frame into a small data URL, keeping its aspect ratio. */
  function drawThumb(source, w, h) {
    var maxH = 22;
    var maxW = 44;
    var scale = Math.min(maxW / w, maxH / h, 1);
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }

  function assetField(index, key, value) {
    if (!assets[index]) return;
    assets[index][key] = value;
    if (key === 'storage') {
      // Toggle in place: re-rendering would drop the focus the combobox rule needs.
      var row = document.querySelector('.asset-entry[data-idx="' + index + '"]');
      var addr = row ? row.querySelector('.asset-addr') : null;
      if (addr) addr.disabled = value === 'file';
    }
  }

  function assetRemove(index) {
    assets.splice(index, 1);
    renderAssets();
  }

  function newAsset(fields) {
    var entry = {
      name: '',
      storage: 'ramg',
      addr: '0x' + assetNextAddr().toString(16).toUpperCase().padStart(6, '0'),
      src: '',
      bytes: 0,
      status: '',
    };
    Object.keys(fields || {}).forEach(function (key) { entry[key] = fields[key]; });
    return entry;
  }

  function assetAddEntry() {
    assets.push(newAsset());
    renderAssets();
  }

  function assetAddPaths(paths) {
    if (!paths || !paths.length) return;
    paths.forEach(function (path) {
      assets.push(newAsset({
        name: baseName(path).replace(/\.[^.]+$/, ''),
        src: path,
      }));
    });
    renderAssets();
  }

  function assetAddFiles() {
    API_EAB_pickFiles({ multiple: true, readBase64: false }).then(function (r) {
      if (!r || !r.ok) return;
      assetAddPaths(r.paths || []);
    }).catch(function (err) {
      showError(err.message);
    });
  }

  function assetAddFolder() {
    API_EAB_pickFolder({ readBase64: false }).then(function (r) {
      if (!r || !r.ok) return;
      assetAddPaths(r.paths || []);
    }).catch(function (err) {
      showError(err.message);
    });
  }

  function assetBrowse(index) {
    if (!assets[index]) return;
    API_EAB_pickFiles({ multiple: false, readBase64: false }).then(function (r) {
      if (!r || !r.ok || !r.paths || !r.paths.length) return;
      assets[index].src = r.paths[0];
      assets[index].thumb = '';
      assets[index].thumbTried = false;
      if (!assets[index].name) assets[index].name = baseName(r.paths[0]).replace(/\.[^.]+$/, '');
      renderAssets();
    }).catch(function (err) {
      showError(err.message);
    });
  }

  function assetClearAll() {
    assets = [];
    renderAssets();
  }

  function setAssetProgress(index, percent, state, text) {
    var entry = assets[index];
    if (entry) {
      entry.percent = percent;
      entry.state = state || '';
      if (typeof text === 'string') entry.status = text;
    }
    var row = document.querySelector('.asset-entry[data-idx="' + index + '"]');
    if (row) {
      row.classList.remove('done', 'failed');
      if (state) row.classList.add(state);
      var fill = row.querySelector('.asset-entry-progress-fill');
      if (fill) fill.style.width = Math.max(0, Math.min(100, percent)) + '%';
      var status = row.querySelector('.asset-entry-status');
      if (status && typeof text === 'string') status.textContent = text;
    }
    var zone = document.querySelector('#asset-drop-zone .dz-progress-fill');
    if (zone) zone.style.width = Math.max(0, Math.min(100, percent)) + '%';
  }

  // ------------------------------------------------- drawing an asset on screen

  /** Decode an image (or the first frame of a video) into RGB565 pixels. */
  function assetPixels(entry) {
    var kind = assetKind(entry);
    if (kind !== 'image' && kind !== 'video') return Promise.resolve(null);
    return API_EAB_readFileAsBase64({ path: entry.src }).then(function (r) {
      if (!r || !r.ok || !r.data) throw new Error('cannot read ' + entry.src);
      var url = String(r.data);
      if (url.indexOf('data:') !== 0) url = 'data:application/octet-stream;base64,' + url;
      return kind === 'image'
        ? decodeImage(url).then(function (img) { return { image: img, w: img.naturalWidth, h: img.naturalHeight }; })
        : decodeVideoFrame(url);
    }).then(function (frame) {
      if (!frame || !frame.w || !frame.h) return null;
      var canvas = document.createElement('canvas');
      canvas.width = frame.w;
      canvas.height = frame.h;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(frame.image, 0, 0, frame.w, frame.h);
      var data = ctx.getImageData(0, 0, frame.w, frame.h).data;
      var bytes = new Uint8Array(frame.w * frame.h * 2);
      for (var i = 0, p = 0; i < data.length; i += 4, p += 2) {
        var value = ((data[i] >> 3) << 11) | ((data[i + 1] >> 2) << 5) | (data[i + 2] >> 3);
        bytes[p] = value & 0xFF;
        bytes[p + 1] = (value >> 8) & 0xFF;
      }
      return { w: frame.w, h: frame.h, bytes: bytes };
    });
  }

  function bytesToBase64(bytes) {
    var text = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(text);
  }

  /** Write the asset to its storage target and return the address it landed at. */
  function writeAsset(index, pixels) {
    var entry = assets[index];
    var address = EVE.toNum(entry.addr);
    if (address === null) throw new Error('bad RAM_G address');
    var payload;
    if (pixels) {
      payload = { address: '0x' + address.toString(16), base64: bytesToBase64(pixels.bytes) };
    } else {
      return API_EAB_readFileAsBase64({ path: entry.src }).then(function (r) {
        if (!r || !r.ok || !r.data) throw new Error('cannot read ' + entry.src);
        var comma = String(r.data).indexOf(',');
        var base64 = comma >= 0 ? String(r.data).slice(comma + 1) : '';
        if (!base64) throw new Error('the file is empty');
        return entry.storage === 'flash'
          ? call('flashWrite', { address: '0x' + address.toString(16), base64: base64 })
          : call('writeMemory', { address: '0x' + address.toString(16), base64: base64 });
      }).then(function (data) {
        entry.bytes = data.written || 0;
        return address;
      });
    }
    var write = entry.storage === 'flash' ? call('flashWrite', payload) : call('writeMemory', payload);
    return write.then(function (data) {
      entry.bytes = data.written || 0;
      return address;
    });
  }

  /** The command lines that draw one asset, or null when it has no picture. */
  function assetCommands(entry, pixels) {
    if (!pixels) return null;
    var address = EVE.toNum(entry.addr);
    if (address === null) return null;
    var width = parseInt(document.getElementById('width').value, 10) || 480;
    var height = parseInt(document.getElementById('height').value, 10) || 272;
    var x = Math.max(0, Math.round((width - pixels.w) / 2));
    var y = Math.max(0, Math.round((height - pixels.h) / 2));
    var lines = ['CMD_DLSTART()'];
    if (entry.storage === 'flash') lines.push('CMD_FLASHSOURCE(' + EVE.hex32(address) + ')');
    return lines.concat([
      'BITMAP_HANDLE(0)',
      'BITMAP_SOURCE(' + EVE.hex32(address) + ')',
      'BITMAP_LAYOUT(RGB565, ' + (pixels.w * 2) + ', ' + pixels.h + ')',
      'BITMAP_SIZE(NEAREST, BORDER, BORDER, ' + pixels.w + ', ' + pixels.h + ')',
      'BEGIN(BITMAPS)',
      'VERTEX2II(' + x + ', ' + y + ', 0, 0)',
      'END()',
      'CMD_SWAP()',
    ]);
  }

  /** Drop a preview on the viewport: upload it and write the drawing commands. */
  function drawAsset(index) {
    var entry = assets[index];
    if (!entry || !entry.src) return Promise.resolve(false);
    showError('');
    if (entry.storage === 'file') {
      showError('set the storage to RAM_G or flash to draw this asset');
      return Promise.resolve(false);
    }
    setAssetProgress(index, 20, '', 'reading…');
    return assetPixels(entry).then(function (pixels) {
      setAssetProgress(index, 55, '', 'uploading…');
      return writeAsset(index, pixels).then(function (address) {
        var lines = assetCommands(entry, pixels);
        entry.status = (entry.bytes || 0) + ' B @ ' + EVE.hex32(address);
        setAssetProgress(index, 100, 'done', entry.status);
        if (!lines) {
          log('"' + (entry.name || baseName(entry.src)) + '" has no picture to draw — uploaded only');
          return false;
        }
        var editor = document.getElementById('editor');
        if (editor) {
          editor.value = lines.join('\n');
          highlightEditor();
        }
        log('"' + (entry.name || baseName(entry.src)) + '" → ' + lines.length + ' command(s) in the editor');
        runEditor();
        return true;
      });
    }).catch(function (err) {
      entry.status = err.message;
      setAssetProgress(index, 100, 'failed', err.message);
      showError(err.message);
      log('draw failed: ' + err.message);
      return false;
    });
  }

  /** Drag an asset preview onto the viewport to draw it there. */
  function wireAssetDrag() {
    var list = document.getElementById('asset-entries');
    var img = document.getElementById('viewport');
    if (!list || !img) return;
    list.addEventListener('dragstart', function (ev) {
      var cell = ev.target.closest('.asset-thumb');
      if (!cell || cell.getAttribute('draggable') !== 'true') return;
      var index = parseInt(cell.getAttribute('data-idx'), 10);
      if (!assets[index]) return;
      ev.dataTransfer.effectAllowed = 'copy';
      ev.dataTransfer.setData('text/plain', String(index));
      cell.classList.add('dragging');
    });
    list.addEventListener('dragend', function (ev) {
      var cell = ev.target.closest('.asset-thumb');
      if (cell) cell.classList.remove('dragging');
    });
    img.addEventListener('dragover', function (ev) {
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'copy';
      img.classList.add('drop-target');
    });
    img.addEventListener('dragleave', function () {
      img.classList.remove('drop-target');
    });
    img.addEventListener('drop', function (ev) {
      ev.preventDefault();
      img.classList.remove('drop-target');
      var index = parseInt(ev.dataTransfer.getData('text/plain'), 10);
      if (isNaN(index) || !assets[index]) return;
      drawAsset(index);
    });
  }

  // --------------------------------------------------------------- session

  function renderStatus(data) {
    if (!data || !data.running) {
      renderKv('status-kv', null, 'not running');
      return;
    }
    renderKv('status-kv', [
      ['chip', data.chip],
      ['size', data.width + ' × ' + data.height],
      ['frames', data.frameCounter],
      ['frame seq', data.frameSeq],
      ['chip id', data.chipId],
      ['cmd read', data.cmdRead],
      ['cmd write', data.cmdWrite],
      ['cmd dl', data.cmdDl],
      ['touch tag', data.touchTag],
    ]);
  }

  function connect() {
    showError('');
    setStatus('discovering…');
    return API_EAB_listServices({}).then(function (r) {
      var found = ((r && r.services) || []).filter(function (s) {
        return s.service === SERVICE;
      })[0];
      if (!found) throw new Error('no extension publishes the ' + SERVICE + ' service');
      connected = true;
      setStatus('connected');
      log('found ' + SERVICE + ' from ' + found.extensionId +
        ' (' + (found.methods || []).length + ' methods)');
      return call('status', {});
    }).then(function (data) {
      renderStatus(data);
      if (data && data.running) {
        setStatus('running');
        refreshViewport();
      }
      return data;
    }).catch(function (err) {
      connected = false;
      setStatus('not connected');
      showError(err.message);
      log('connect failed: ' + err.message);
      return null;
    });
  }

  function startSession() {
    showError('');
    var payload = {
      chip: chipValue(),
      width: parseInt(document.getElementById('width').value, 10) || 480,
      height: parseInt(document.getElementById('height').value, 10) || 272,
    };
    setStatus('starting…');
    call('start', payload).then(function (data) {
      setStatus('running');
      renderStatus(data);
      log('started ' + data.chip + ' at ' + data.width + '×' + data.height);
      return refreshViewport();
    }).catch(function (err) {
      setStatus('start failed');
      showError(err.message);
      log('start failed: ' + err.message);
    });
  }

  function stopSession() {
    showError('');
    call('stop', {}).then(function (data) {
      setStatus('stopped');
      renderStatus(null);
      log('stopped the emulator' + (data && data.seq !== undefined ? ' (frame ' + data.seq + ')' : ''));
    }).catch(function (err) {
      showError(err.message);
      log('stop failed: ' + err.message);
    });
  }

  function resetScreen() {
    showError('');
    call('dlReset', { clear: true, rgb: 0x000000 }).then(function (data) {
      log('reset the screen (frame ' + data.seq + ')');
      return refreshViewport();
    }).catch(function (err) {
      showError(err.message);
      log('reset failed: ' + err.message);
    });
  }

  // -------------------------------------------------------------- viewport

  function refreshViewport() {
    return call('screenshot', { timeoutMs: 3000, afterSeq: lastSeq }).then(function (data) {
      var img = document.getElementById('viewport');
      if (img) img.src = data.data;
      lastSeq = data.seq;
      var hint = document.getElementById('viewport-hint');
      if (hint) hint.textContent = data.width + ' × ' + data.height + ' · frame ' + data.seq;
      return data;
    }).catch(function (err) {
      log('viewport: ' + err.message);
      return null;
    });
  }

  function onViewportClick(ev) {
    var img = document.getElementById('viewport');
    if (!img || !img.naturalWidth) return;
    var rect = img.getBoundingClientRect();
    var x = Math.round((ev.clientX - rect.left) * (img.naturalWidth / rect.width));
    var y = Math.round((ev.clientY - rect.top) * (img.naturalHeight / rect.height));
    call('touch', { x: x, y: y, pressure: 0 }).then(function () {
      renderKv('touch-kv', [['x', x], ['y', y]]);
      log('touch ' + x + ',' + y);
      setTimeout(function () { call('touchRelease', {}).catch(function () { }); }, 60);
    }).catch(function (err) {
      log('touch failed: ' + err.message);
    });
  }

  // --------------------------------------------------------------- samples

  function renderSamples() {
    var el = document.getElementById('sample-list');
    if (!el) return;
    el.innerHTML = EVE.SAMPLES.map(function (sample) {
      return '<button type="button" class="btn btn-secondary sample-btn" data-sample="' +
        sample.id + '">' + esc(sample.name) + '</button>';
    }).join('');
    el.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-sample]');
      if (!btn) return;
      runSample(btn.getAttribute('data-sample'));
    });
  }

  function runSample(id) {
    showError('');
    var sample = EVE.SAMPLES.filter(function (s) { return s.id === id; })[0];
    if (!sample) return;
    var width = parseInt(document.getElementById('width').value, 10) || 480;
    var height = parseInt(document.getElementById('height').value, 10) || 272;
    var words = [];
    sample.build(width, height).forEach(function (cmd) {
      cmd.forEach(function (word) { words.push(word >>> 0); });
    });
    if (!words.length) return;
    var lines = EVE.disassemble(words, chipValue());
    var editor = document.getElementById('editor');
    if (!editor) return;
    editor.value = lines.join('\n');
    highlightEditor();
    log('sample "' + sample.name + '" copied into the editor (' + lines.length + ' line(s))');
    editor.focus();
  }

  // ------------------------------------------------------------------ init

  window.connect = connect;
  window.startSession = startSession;
  window.stopSession = stopSession;
  window.resetScreen = resetScreen;
  window.onChipPick = onChipPick;
  window.insertPicked = insertPicked;
  window.runEditor = runEditor;
  window.readBack = readBack;
  window.clearEditor = clearEditor;
  window.renderRegisterList = renderRegisterList;
  window.onRegisterPick = onRegisterPick;
  window.writeReg = writeReg;
  window.readRegs = readRegs;
  window.assetAddEntry = assetAddEntry;
  window.assetAddFiles = assetAddFiles;
  window.assetAddFolder = assetAddFolder;
  window.assetBrowse = assetBrowse;
  window.assetRemove = assetRemove;
  window.assetClearAll = assetClearAll;
  window.assetField = assetField;
  window.drawAsset = drawAsset;

  /* The drop zone and the shell call these two hooks. */
  window.eabAddFiles = function (paths) {
    assetAddPaths(paths);
    return paths ? paths.length : 0;
  };
  window.eabOnDrop = function (paths) {
    assetAddPaths(paths);
  };

  document.addEventListener('DOMContentLoaded', function () {
    buildChipPicker();
    refreshCommandPicker();
    renderRegisterList();
    renderAssets();
    renderSamples();
    wireEditor();
    wireArgPop();
    wireAssetDrag();
    highlightEditor();
    var viewport = document.getElementById('viewport');
    if (viewport) viewport.addEventListener('click', onViewportClick);
    var addr = document.getElementById('reg-addr');
    if (addr) addr.addEventListener('change', renderRegisterList);
    connect();
  });
})();
