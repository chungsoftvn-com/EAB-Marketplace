$(document).on('click', '.btn-progress-wrap.eab-action-disabled', function (event) {
  var button = $(this).find('button.btn-primary:disabled').get(0);
  if (!button) return;
  var selectors = (button.getAttribute('data-eab-missing') || '').split('|');
  var target = null;
  for (var i = 0; i < selectors.length; i++) {
    if (!selectors[i]) continue;
    target = document.querySelector(selectors[i]);
    if (target && !target.disabled && target.getClientRects().length) break;
    target = null;
  }
  if (!target) return;
  event.preventDefault();
  event.stopPropagation();
  clearTimeout(target.eabOptionBlinkTimer);
  target.classList.remove('eab-option-blink');
  void target.offsetWidth;
  target.classList.add('eab-option-blink');
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.eabOptionBlinkTimer = setTimeout(function () {
    target.classList.remove('eab-option-blink');
  }, 3000);
});
/* Blinks the control a locked action is waiting for - the Connection card while
   no device is selected, the image queue while it is empty. */
function blinkMissing(selector) {
  var target = selector ? document.querySelector(selector) : null;
  if (!target) return;
  clearTimeout(target.eabOptionBlinkTimer);
  target.classList.remove('eab-option-blink');
  void target.offsetWidth;
  target.classList.add('eab-option-blink');
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.eabOptionBlinkTimer = setTimeout(function () {
    target.classList.remove('eab-option-blink');
  }, 3000);
}
/* A disabled action is pointer-events:none, so the press lands on the row: the
   row hit-tests the coordinates and blinks the control the action waits for. */
function disabledActionAt(row, x, y) {
  var found = null;
  $(row).find('button:disabled').each(function () {
    var r = this.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) found = this;
  });
  return found;
}
$(document).on('pointerdown', '#tab-programmer .fp-actions', function (event) {
  var button = disabledActionAt(this, event.clientX, event.clientY);
  if (!button) return;
  var missing = String(button.getAttribute('data-eab-missing') || '').split('|')[0];
  if (!missing) return;
  event.preventDefault();
  blinkMissing(missing);
});

const state = {
  assetFiles: [],
  fpFiles: [],
};
let currentJobId = null;
let lastJobStatus = 0;
let diagPlaceholder = null;
let fpRunning = false;
function isEmbedded() {
  return window.parent !== window;
}
function pickFile(promptText, filters) {
  if (!isEmbedded()) {
    const path = prompt(promptText);
    return Promise.resolve(path || null);
  }
  return API_EAB_pickFile({ filters: filters })
    .then(resp => (resp.ok && resp.path) ? resp.path : null)
    .catch(() => null);
}
function pickFiles(promptText, filters) {
  if (!isEmbedded()) {
    const path = prompt(promptText);
    return Promise.resolve(path ? [path] : []);
  }
  return API_EAB_pickFile({ filters: filters, multiple: true })
    .then(resp => (resp.ok && resp.paths) ? resp.paths : [])
    .catch(() => []);
}
const FLASH_ASSET_FILTERS = [
  { name: 'EVE assets', extensions: ['bin', 'eab', 'pkm', 'astc', 'raw', 'zlib', 'lut', 'dat', 'blob'] },
  { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'tif', 'tiff', 'webp'] },
  { name: 'Media', extensions: ['gif', 'wav', 'mp3', 'avi', 'mp4'] },
  { name: 'Fonts', extensions: ['ttf', 'otf', 'fnt', 'json'] },
];
const FLASH_FOLDER_EXTS = ['bin', 'eab', 'pkm', 'astc', 'raw', 'zlib', 'lut', 'dat', 'blob',
  'png', 'jpg', 'jpeg', 'bmp', 'tif', 'tiff', 'webp', 'gif', 'wav', 'mp3', 'avi', 'mp4',
  'ttf', 'otf', 'fnt', 'json'];
const FLASH_BLOB_FILTERS = [
  { name: 'Flash blob', extensions: ['blob', 'bin', 'img', 'eab', 'raw'] },
];
const FLASH_PROG_FILTERS = [
  { name: 'Flash image', extensions: ['bin', 'img', 'blob', 'eab', 'raw', 'hex'] },
];
function pickOutputDir() {
  if (!isEmbedded()) {
    const path = prompt('Enter output folder path:');
    if (path) $('#output-dir').val(path);
    return;
  }
  API_EAB_pickOutput().then(resp => {
    if (resp.ok && resp.folder) {
      $('#output-dir').val(resp.folder);
    }
  }).catch(err => showError('Failed to open folder picker: ' + err));
}
async function addAssetFile() {
  const paths = await pickFiles('Enter path to asset file:', FLASH_ASSET_FILTERS);
  addAssetFiles(paths);
}
async function addAssetFolder() {
  if (!isEmbedded()) {
    const path = prompt('Enter a folder path:');
    if (path) addAssetFiles([path]);
    return;
  }
  const resp = await API_EAB_pickFolder({
    extensions: FLASH_FOLDER_EXTS,
    title: 'Select a folder of assets',
    readBase64: false,
  }).catch(err => ({ ok: false, error: String(err) }));
  if (!resp || !resp.ok) {
    showError('Add folder failed: ' + ((resp && resp.error) || 'unknown error'));
    return;
  }
  if (resp.paths && resp.paths.length) {
    addAssetFiles(resp.paths);
    return;
  }
  showError('No asset files matched in that folder.');
}
async function pickBlobFile() {
  const path = await pickFile('Enter path to blob file:', FLASH_BLOB_FILTERS);
  if (!path) return;
  const $sel = $('#blob-path');
  if (!$sel.find('option').filter(function () { return $(this).val() === path; }).length) {
    $sel.append('<option value="' + escAttr(path) + '">' + escAttr(path) + '</option>');
  }
  $sel.val(path);
}
function addAssetFiles(paths) {
  let added = 0;
  (paths || []).forEach(p => {
    if (!p) return;
    if (state.assetFiles.some(f => f.path === p)) return;
    state.assetFiles.push({ path: p });
    added++;
  });
  if (added) {
    renderFileList();
    updateBatchState();
  }
  return added;
}
window.eabAddFiles = function (paths) {
  return addAssetFiles(paths);
};
function removeFile(index) {
  $('#file-list').closest('.app-row').addClass('is-options-shown');
  state.assetFiles.splice(index, 1);
  renderFileList();
  updateBatchState();
}
function clearAllInputs() {
  $('#file-list').closest('.app-row').addClass('is-options-shown');
  state.assetFiles.length = 0;
  renderFileList();
  updateBatchState();
}
function renderFileList() {
  const $list = $('#file-list');
  if (!$list.length) return;
  const n = state.assetFiles.length;
  $('#file-count').text('(' + n + ')');
  $list.html(state.assetFiles.map((f, i) => {
    return '<div class="file-item list-group-item" data-path="' + escAttr(f.path) + '" title="' + escAttr(f.path) + '">' +
      '<span class="file-item-thumb-placeholder">📦</span>' +
      '<span class="file-item-name">' + (i + 1) + '. ' + escAttr(assetName(f.path)) + '</span>' +
      '<span class="file-item-status"></span>' +
      '<div class="file-item-progress"><div class="file-item-progress-fill"></div><span class="file-item-bar-label"></span></div>' +
      '<span class="file-item-controls">' +
      '<button class="btn-icon btn-stop-file" type="button" title="Stop the build" aria-label="Stop the build" onclick="eabStopRow(this)">■</button>' +
      '</span>' +
      '<span class="file-item-remove" data-path="' + escAttr(f.path) + '" title="Remove from the list">×</span>' +
      '</div>';
  }).join(''));
  $list.find('.file-item-remove').on('click', function (e) {
    e.stopPropagation();
    const at = state.assetFiles.findIndex(f => f.path === $(this).attr('data-path'));
    if (at >= 0) removeFile(at);
  });
  window.eabPaintRows();
  planRender();
  if (typeof window.eabSyncQueueChrome === 'function') window.eabSyncQueueChrome();
}
function planRender() {
  syncFpRun();
  syncNoPreviewRows();
}
function fpFileMissing(action) {
  const act = action || $('#fp-action').val();
  return !!act && FP_FILE_OPS.indexOf(act) >= 0 && !state.fpFiles.length;
}
function picoSelected() {
  return selectedDevices.has('Pico');
}
/* uf2conv4eve only converts an image to UF2 and copies it to the Pico's USB
   drive: it has no detect, read, verify, erase or NAND command, so a Pico can
   program an image and nothing else. An FT4222/MPSSE row selected alongside it
   still runs the other actions. */
const PICO_ACTIONS = ['--program'];
const PICO_WHY = 'A Pico only programs an image over USB - uf2conv4eve has no ' +
  'detect, read, verify, erase or NAND command. Select an FT4222 or MPSSE adapter for this action.';
function picoCantRun(dev, action) {
  if (dev !== 'Pico') return false;
  if (deviceInfo.Pico && deviceInfo.Pico.mcuOnline) return false;
  return PICO_ACTIONS.indexOf(action) < 0;
}
function picoBlocksAction(action) {
  return selectedDevices.has('Pico') && !selectedSpiDevice() && picoCantRun('Pico', action);
}
function syncDetectMode(changed) {
  const $safe = $('#fp-detect-safe');
  const $write = $('#fp-detect-write');
  const $rw = $('#fp-detect-readwrite');
  if (!$safe.length || !$write.length) return;
  if (changed === 'safe' && $safe.prop('checked')) {
    $write.prop('checked', false);
    $rw.prop('checked', false);
  } else if (changed === 'write' && $write.prop('checked')) {
    $safe.prop('checked', false);
    $rw.prop('checked', false);
  } else if (changed === 'readwrite' && $rw.prop('checked')) {
    $safe.prop('checked', false);
    $write.prop('checked', false);
  }
  if (!$safe.prop('checked') && !$write.prop('checked') && !$rw.prop('checked')) {
    $safe.prop('checked', true);
  }
}
window.syncDetectMode = syncDetectMode;
function fpActionMissing(action) {
  if (!targetDevice()) return '#conn-card';
  if (FP_FILE_OPS.indexOf(action) >= 0 && fpFileMissing(action)) return '#fp-file-browse';
  if (action === '--read' && !fpReadPath()) return '#fp-read-dir';
  if (action === '--map-nand') {
    if ($.trim(String($('#fp-map-bad').val() || '')) === '') return '#fp-map-bad';
    if ($.trim(String($('#fp-map-good').val() || '')) === '') return '#fp-map-good';
  }
  return '';
}
/* Options only one EVE family or one transport can run follow the selection.
   Returns true when the chosen action no longer exists, so the caller can
   refresh the page. */
function syncFpActionOptions() {
  const $sel = $('#fp-action');
  if (!$sel.length) return false;
  $sel.find('option').each(function () {
    const action = String($(this).val() || '');
    const only = $(this).attr('data-chip');
    const ok = (!only || anyDeviceFamily(only)) && !programOff(action) &&
      !picoBlocksAction(action);
    $(this).prop('disabled', !ok).prop('hidden', !ok);
  });
  const $cur = $sel.find('option:selected');
  const cur = String($cur.val() || '');
  // a page that this chip cannot drive is not a valid landing action either
  const pageOn = cur && !fpPageOff(fpPageForAction(cur));
  if ($cur.length && cur && !$cur.prop('disabled') && pageOn) return false;
  $sel.val(defaultFpAction());
  return true;
}
/* Falls back to the first action this transport can actually run. */
function defaultFpAction() {
  let pick = '';
  $('#fp-action option').each(function () {
    if (pick) return;
    const action = String($(this).val() || '');
    if (!action || $(this).prop('disabled')) return;
    if (fpPageOff(fpPageForAction(action))) return;
    pick = action;
  });
  return pick || '--program';
}
/* Program writes a factory-state chip, which the vendor tools only offer for
   BT817, BT818 and BT82X. A Pico deploys the image built for the chip the board
   reported, so it follows the same rule. */
const PROGRAM_PARTS = {
  BT817: true,
  BT818: true,
  BT819: true,
  BT820: true,
};
function canProgram(info) {
  if (!info || !info.gen) return false;
  const target = runTarget(info);
  return target.gen === 'bt82x' || !!PROGRAM_PARTS[target.part];
}
function programOff(action) {
  if (action !== '--program' || !selectedDevices.size) return false;
  let ok = false;
  selectedDevices.forEach(function (id) {
    if (!ok && canProgram(infoFor(id))) ok = true;
  });
  return !ok;
}
/* Why this action is greyed out, in the same order syncFpRun gates it, so the
   tooltip never names a condition that is already met. */
function fpOptionHint(action) {
  if (programOff(action)) return 'Program needs a BT817, BT818, BT819 or BT82X board';
  const $opt = $('#fp-action option[value="' + action + '"]');
  const only = $opt.attr('data-chip');
  if (!only || anyDeviceFamily(only)) return '';
  return $.trim($opt.text()) + ' needs a ' +
    (only === 'bt82x' ? 'BT82X' : 'BT81X / BT88X / FT81X') + ' board';
}
function fpRunHint(action, picoOff, missing) {
  if (picoOff) return PICO_WHY;
  if (fpRunning) return 'A flash command is running - wait for it to finish';
  // the chip reason wins: the action cannot run whatever is filled in
  const why = fpOptionHint(action);
  if (why) return why;
  if (missing) return missingHint(missing);
  return '';
}
function syncFpRun() {
  const changed = syncFpActionOptions();
  // the rail is gated per chip too, so it is repainted even when the action
  // stayed the same (a newly selected board can open Detect / Read / Scan / Fix)
  syncFpView();
  if (changed) syncNoPreviewRows();
  $('[data-fp-run]').each(function () {
    const action = String($(this).attr('data-fp-run') || '');
    // a Pico cannot run this one, so a click points back at the device list
    const picoOff = picoBlocksAction(action);
    const off = fpOptionOff(action);
    // a chip the action is not available on has nothing to fill in first
    const missing = picoOff || off ? '' : fpActionMissing(action);
    $(this).prop('disabled', fpRunning || off || !!missing)
      .attr('data-eab-missing', fpRunning ? '' : missing);
    setHint($(this), fpRunHint(action, picoOff, missing));
  });
}
function syncDiagnosticGate() {
  const noDevice = !targetDevice();
  // both diagnostics need an SPI bridge, so a Pico-only selection blocks both
  const picoOff = picoBlocksAction('--readinfo');
  const missing = noDevice ? '#conn-card'
    : $.trim(String($('#diag-tx').val() || '')) ? '' : '#diag-tx';
  $('#btn-diag-tx').attr('data-eab-missing', fpRunning ? '' : (picoOff ? '#conn-card' : missing))
    .prop('disabled', fpRunning || picoOff || !!missing);
  setHint($('#btn-diag-tx'), fpRunHint('--tx', picoOff, missing));
  const infoMissing = noDevice || picoOff ? '#conn-card' : '';
  $('#btn-diag-info').attr('data-eab-missing', fpRunning ? '' : infoMissing)
    .prop('disabled', fpRunning || !!infoMissing);
  setHint($('#btn-diag-info'), fpRunHint('--readinfo', picoOff, infoMissing));
}
function placeRunBars() {
  $('.app-row').each(function () {
    const $row = $(this);
    const $target = $row.children('.right-col').first().length
      ? $row.children('.right-col').first()
      : $row.children('.left-col').first();
    if (!$target.length) return;
    $row.children('.left-col, .mid-col, .right-col').children('.eab-run-bar').each(function () {
      $target.prepend(this);
    });
    $target.children('.eab-run-bar').each(function () {
      if ($target.children().first().get(0) !== this) $target.prepend(this);
    });
  });
}
function syncNoPreviewRows() {
  placeRunBars();
}
/* Drag a separator to resize the pane before it; the pane is fed by a CSS
   custom property so the grid keeps the rest of the width. */
function installSplitDivider(divider, box, cssVar, opts) {
  if (!divider || !box) return;
  const clamp = function (px) { return Math.max(opts.min, Math.min(opts.max, Math.round(px))); };
  const apply = function (px) { box.style.setProperty(cssVar, clamp(px) + 'px'); };
  try {
    const saved = parseFloat(localStorage.getItem(opts.key) || '');
    if (!isNaN(saved)) apply(saved);
  } catch (e) { }
  const pane = function () { return divider.previousElementSibling; };
  let drag = null;
  divider.addEventListener('pointerdown', function (ev) {
    const target = pane();
    if (!target) return;
    drag = { x: ev.clientX, width: target.getBoundingClientRect().width };
    divider.classList.add('is-dragging');
    document.body.classList.add('eab-split-dragging');
    if (divider.setPointerCapture) divider.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  divider.addEventListener('pointermove', function (ev) {
    if (!drag) return;
    apply(drag.width + ev.clientX - drag.x);
  });
  function endDrag(ev) {
    if (!drag) return;
    drag = null;
    divider.classList.remove('is-dragging');
    document.body.classList.remove('eab-split-dragging');
    if (divider.releasePointerCapture && ev && ev.pointerId >= 0) {
      try { divider.releasePointerCapture(ev.pointerId); } catch (e) { }
    }
    const target = pane();
    if (!target) return;
    try { localStorage.setItem(opts.key, String(Math.round(target.getBoundingClientRect().width))); } catch (e) { }
  }
  divider.addEventListener('pointerup', endDrag);
  divider.addEventListener('pointercancel', endDrag);
  divider.addEventListener('lostpointercapture', function () { endDrag(null); });
  divider.addEventListener('dblclick', function () {
    try { localStorage.removeItem(opts.key); } catch (e) { }
    box.style.removeProperty(cssVar);
  });
  divider.addEventListener('keydown', function (ev) {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'Home') return;
    ev.preventDefault();
    if (ev.key === 'Home') {
      try { localStorage.removeItem(opts.key); } catch (e) { }
      box.style.removeProperty(cssVar);
      return;
    }
    const target = pane();
    if (!target) return;
    const width = target.getBoundingClientRect().width + (ev.key === 'ArrowRight' ? 16 : -16);
    apply(width);
    try { localStorage.setItem(opts.key, String(clamp(width))); } catch (e) { }
  });
}
let noPreviewQueued = false;
function queueNoPreviewSync() {
  if (noPreviewQueued) return;
  noPreviewQueued = true;
  setTimeout(function () { noPreviewQueued = false; syncNoPreviewRows(); }, 0);
}
const FP_FILE_OPS = ['--program', '--program-verify', '--verify',
  '--newblob', '--update', '--update-verify'];
/* These operate on the queued flash images, so they run once per image with per-row progress. */
const FP_PROGRAM_OPS = ['--program', '--program-verify', '--update', '--update-verify', '--newblob', '--verify'];
function currentChip() {
  return chipGroup();
}
var CHIP_TABLE = {
  FT800: ['FT80X', 'ft80x', ''], FT801: ['FT80X', 'ft80x', ''],
  FT810: ['FT81X/BT88X', 'ft81x', ''], FT811: ['FT81X/BT88X', 'ft81x', ''],
  FT812: ['FT81X/BT88X', 'ft81x', ''], FT813: ['FT81X/BT88X', 'ft81x', ''],
  BT880: ['FT81X/BT88X', 'bt88x', ''], BT881: ['FT81X/BT88X', 'bt88x', ''],
  BT882: ['FT81X/BT88X', 'bt88x', ''], BT883: ['FT81X/BT88X', 'bt88x', ''],
  BT815: ['BT81X', 'bt81x', 'BT815/6'], BT816: ['BT81X', 'bt81x', 'BT815/6'],
  BT817: ['BT81X', 'bt81x', 'BT817/8'], BT818: ['BT81X', 'bt81x', 'BT817/8'],
  BT819: ['BT81X', 'bt81x', 'BT817/8'],
  BT820: ['BT82X', 'bt82x', '']
};
var CHIP_GEN = {
  FT80X: ['FT80X', 'ft80x', ''], FT81X: ['FT81X/BT88X', 'ft81x', ''],
  BT88X: ['FT81X/BT88X', 'bt88x', ''], BT81X: ['BT81X', 'bt81x', ''],
  BT82X: ['BT82X', 'bt82x', '']
};
var CHIP_PROG_GEN = { BT81X: 'BT81X' };
var CHIP_BOX = { gen: 'chip-gen', part: 'chip-name' };
var CHIP_ORDER = ['gen', 'part'];
function chipRow(value) {
  var key = String(value || '').toUpperCase();
  return CHIP_TABLE[key] || CHIP_GEN[key] || null;
}
function chipGeneration() {
  var value = String($('#chip-gen').val() || '');
  if (!value) value = String($('#chip-name').val() || '');
  var row = chipRow(value);
  return row ? row[1] : '';
}
function chipGroup() {
  return chipGeneration() === 'bt82x' ? 'bt82x' : 'legacy';
}
function chipLabel(which) {
  var $box = $('#' + CHIP_BOX[which]);
  return $box.length ? $box.parent().find('[data-chip-label="' + which + '"]') : $();
}
window.onChipPick = function (which) {
  var $boxes = {}, k;
  for (k in CHIP_BOX) $boxes[k] = $('#' + CHIP_BOX[k]);
  if (!$boxes.part.length || !$boxes.gen.length) return;
  var value = String($boxes[which].val() || '');
  var row = chipRow(value);
  for (k in CHIP_BOX) {
    if (k !== which) $boxes[k].val('');
  }
  var prog = row ? row[2] : '';
  if (prog) {
    var $fp = $('#fp-chip');
    if ($fp.length) $fp.val(prog);
  }
  onChipChange();
};
function onChipChange() {
  // The chip card only builds the image; the programmer and diagnostic tabs read
  // the device selected in Connection, so nothing here touches them.
  planRender();
  updateBatchState();
  syncFlashSampleScope();
  syncBlobChoices(true);
  syncBlobRelease();
  syncTabAvailability();
  saveChipCache();
}
var FP_PROG_PAGES = [
  { key: 'detect', label: '🔎 Detect' },
  { key: 'program', label: '⬇ Program' },
  { key: 'read', label: '⬆ Read' },
  { key: 'scan', label: '🔍 Scan Block' },
  { key: 'fix', label: '🛠 Fix Block' }
];
var FP_PAGE_ACTIONS = {
  detect: ['--detect', '--check-type', '--readinfo', '--readsfdp', '--chip-id', '--tx'],
  program: ['--newblob', '--program', '--program-verify', '--update', '--update-verify',
    '--verify', '--erase'],
  read: ['--read'],
  scan: ['--scan-nand', '--sanitize-nand'],
  fix: ['--map-nand']
};
function fpOptionOff(action) {
  return !!$('#fp-action option[value="' + action + '"]').prop('disabled');
}
function fpPageForAction(action) {
  for (const key in FP_PAGE_ACTIONS) {
    if (FP_PAGE_ACTIONS[key].indexOf(action) >= 0) return key;
  }
  return 'detect';
}
/* Scan Block and Fix Block belong to the BT82X NAND toolchain; Detect and Read
   work on both BT82X and pre-BT82X boards (for MPSSE and FT4222). */
const FP_BT82X_PAGES = { scan: true, fix: true };
function targetChipLabel() {
  const t = targetDevice();
  if (!t) return '';
  const info = t.info || {};
  if (CHIP_TABLE[info.part]) return info.part + ' on ' + t.id;
  const dev = FP_DEVICES.find(d => d.id === t.id);
  return (dev ? dev.name : t.id) + (info.gen ? ' · ' + info.gen.toUpperCase() : '');
}
/* Why a page is unusable - also the tooltip shown on its rail button. */
function fpPageHint(key) {
  const actions = FP_PAGE_ACTIONS[key] || [];
  if (actions.length && actions.every(a => picoBlocksAction(a))) return PICO_WHY;
  if (FP_BT82X_PAGES[key] && !anyDeviceFamily('bt82x')) {
    const chip = targetChipLabel();
    return 'Scan Block and Fix Block need a BT82X chip - ' +
      (chip ? chip + ' is not one, so use Detect, Program, Update, Verify, Read or Erase'
        : 'no BT82X board is selected');
  }
  if (actions.every(a => fpOptionOff(a))) return 'NAND operations - BT82X only';
  return '';
}
function fpPageOff(key) {
  return !!fpPageHint(key);
}
function fpShowPage(key) {
  const action = (FP_PAGE_ACTIONS[key] || []).filter(a => !fpOptionOff(a))[0];
  if (!action) return;
  $('#fp-action').val(action);
  onFpActionChange();
}
window.fpShowPage = fpShowPage;
/* The page to show: the action's own page, or the first page this chip can
   open when that one is off (a legacy board has no Detect page to land on). */
function currentFpPage() {
  const page = fpPageForAction(String($('#fp-action').val() || ''));
  if (!fpPageOff(page)) return page;
  const keys = Object.keys(FP_PAGE_ACTIONS);
  for (let i = 0; i < keys.length; i++) {
    if (!fpPageOff(keys[i])) return keys[i];
  }
  return page;
}
function syncFpView() {
  const $row = $('#fp-tabs');
  if (!$row.length) return;
  if (!$row.children().length) {
    $row.html(FP_PROG_PAGES.map(p =>
      '<button class="tab-sub-btn" type="button" data-page="' + p.key + '">' + p.label + '</button>'
    ).join(''));
    $row.find('.tab-sub-btn').on('click', function () {
      if ($(this).hasClass('is-off')) {
        // a locked page still says why; with no device it points at Connection
        if (!targetDevice()) blinkMissing('#conn-card');
        return;
      }
      fpShowPage(String($(this).attr('data-page')));
    });
  }
  const page = currentFpPage();
  $row.find('.tab-sub-btn').each(function () {
    const key = String($(this).attr('data-page'));
    const hint = fpPageHint(key);
    // a page that cannot run is shown greyed but stays hoverable, so its reason
    // is readable (a disabled button swallows the tooltip in the webview)
    $(this).toggleClass('active', key === page)
      .toggleClass('is-off', !!hint)
      .attr('aria-disabled', hint ? 'true' : 'false')
      .prop('disabled', false)
      .attr('title', hint || '');
  });
  $('.fp-page').each(function () {
    $(this).toggleClass('hidden', String($(this).attr('data-fp-page')) !== page);
  });
}
window.syncFpView = syncFpView;
/* A tab bar entry may need a selected device or a BT82X board specifically
   (Flash Diagnostic only speaks the BT82X tool). The entry always opens - only
   the actions inside are locked - so it is dimmed and says what is missing. */
function tabNeedsMet(need) {
  if (need === 'device') return !!targetDevice();
  if (need === 'bt82x') return anyDeviceFamily('bt82x');
  return true;
}
function syncTabAvailability() {
  $('.tab-btn[data-needs]').each(function () {
    const need = String($(this).attr('data-needs'));
    const off = !tabNeedsMet(need);
    $(this).prop('disabled', false)
      .toggleClass('is-locked', off)
      .attr('aria-disabled', 'false');
    setHint($(this), off
      ? (need === 'bt82x'
        ? 'Flash Diagnostic needs a BT82X board - scan a BT82X device and select it'
        : missingHint('#conn-card'))
      : '');
  });
}
function onFpActionChange() {
  syncFpView();
  planRender();
}
function pickFpFile() {
  if (!isEmbedded()) {
    const path = prompt('Enter file path (separate several with ";"):');
    if (path) setFpImages(path.split(';'));
    return;
  }
  pickFiles('Enter path to a flash image:', FLASH_PROG_FILTERS).then(addFpImages)
    .catch(err => showError('Failed to open file picker: ' + err));
}
/* Every queued image goes to the tool as its own flash_prog run, so each one
   gets a row and a progress state of its own. #fp-pad pads an image up to a
   multiple of that many bytes before the next one starts. */
function fpPadBytes() {
  const n = parseInt(String($('#fp-pad').val() || ''), 10);
  return isNaN(n) || n < 0 ? 0 : n;
}
function padLength(size, pad) {
  return pad > 0 ? Math.ceil(size / pad) * pad : size;
}
function fpStartOffset() {
  const raw = $.trim(String($('#fp-offset').val() || ''));
  if (!raw) return 0;
  const n = /^0x/i.test(raw) ? parseInt(raw, 16) : parseInt(raw, 10);
  return isNaN(n) || n < 0 ? 0 : n;
}
function addrHex(value) {
  return '0x' + Math.max(0, Math.round(value)).toString(16).toUpperCase();
}
function b64Size(dataUrl) {
  const raw = String(dataUrl || '');
  const at = raw.indexOf('base64,');
  const b64 = (at >= 0 ? raw.slice(at + 7) : raw).replace(/=+$/, '');
  return Math.floor(b64.length * 3 / 4);
}
async function fpFileSize(path) {
  const resp = await API_EAB_readFileAsBase64({ path: path }).catch(() => null);
  if (!resp || !resp.ok || !resp.data) throw new Error('could not read ' + assetName(path));
  return b64Size(resp.data);
}
/* The vendor tools print the detected capacity ("Flash size    : 8 Mbytes (64
   Mbits)" from a detect, "Flash size: 8 MBytes" from read-info), so a queue that
   would run past the chip stops before the write instead of after the error. */
function parseFlashSize(text) {
  const body = String(text || '');
  const mbytes = body.match(/Flash size\s*:\s*(\d+(?:\.\d+)?)\s*Mbytes?/i);
  if (mbytes) return Math.round(parseFloat(mbytes[1]) * 1024 * 1024);
  const mbits = body.match(/\(\s*(\d+)\s*Mbits\s*\)/i);
  return mbits ? Math.round(parseInt(mbits[1], 10) * 1024 * 1024 / 8) : 0;
}
function flashSizeOf(id) {
  const info = deviceInfo[id];
  return info && info.flashSize > 0 ? info.flashSize : 0;
}
function mbText(bytes) {
  return (Math.round((bytes / (1024 * 1024)) * 10) / 10) + ' MB';
}
/* Keeps the capacity the tool just printed, so the next image knows the limit. */
function recordFlashSize(id, text) {
  const size = parseFlashSize(text);
  if (!id || !size || !deviceInfo[id] || deviceInfo[id].flashSize === size) return size;
  deviceInfo[id].flashSize = size;
  saveDeviceCache();
  return size;
}
function setFpImages(paths) {
  state.fpFiles.length = 0;
  (paths || []).forEach(function (p) {
    const path = String(p || '').trim();
    if (path && state.fpFiles.indexOf(path) < 0) state.fpFiles.push(path);
  });
  renderFpFiles();
  syncFpRun();
  syncNoPreviewRows();
  if (typeof window.eabSyncQueueChrome === 'function') window.eabSyncQueueChrome();
}
function addFpImages(paths) { setFpImages(state.fpFiles.concat(paths || [])); }
function clearFpImages() {
  $('#fp-file-list').closest('.app-row').addClass('is-options-shown');
  setFpImages([]);
}
function removeFpImage(index) {
  $('#fp-file-list').closest('.app-row').addClass('is-options-shown');
  const rest = state.fpFiles.slice();
  rest.splice(index, 1);
  setFpImages(rest);
}
const fpRowState = {};
const fpLastOffset = {};
/* Every row keeps its own clock, so the bar can report the time like the other
   progress bars do (label while writing, total once it settles). */
function fpFmtSecs(ms) {
  const s = Math.max(0, ms || 0) / 1000;
  return s < 10 ? s.toFixed(1) + 's' : Math.round(s) + 's';
}
function fpPaintRow(path, stateName, text, label) {
  const prev = fpRowState[path] || {};
  const st = stateName || '';
  let t0 = 0;
  let secs = 0;
  if (st === 'converting') {
    t0 = prev.state === 'converting' && prev.t0 ? prev.t0 : Date.now();
  } else if (st) {
    secs = prev.t0 ? Date.now() - prev.t0 : 0;
  }
  fpRowState[path] = { state: st, text: text || '', label: label || '', t0: t0, secs: secs };
  fpPaintRows();
}
/* Same row vocabulary the generator uses: converting / done / failed. */
function fpPaintRows() {
  $('#fp-file-list .fp-file-item').each(function () {
    const $el = $(this);
    const path = String($el.attr('data-path') || '');
    const m = fpRowState[path] || {};
    const converting = m.state === 'converting';
    const secs = converting && m.t0 ? Date.now() - m.t0 : (m.secs || 0);
    $el.removeClass('converting indeterminate done failed cancelled');
    if (m.state) $el.addClass(m.state);
    if (converting) $el.addClass('indeterminate');
    const statusText = m.text || '';
    $el.find('.file-item-status').first().text(statusText).attr('title', statusText);
    $el.find('.file-item-bar-label').first().text(converting
      ? (m.label || 'programming…') + ' · ' + fpFmtSecs(secs) : '');
    $el.find('.file-item-progress-fill').first().css('width', m.state ? '100%' : '0%');
  });
  syncFpControls();
}
/* The queue clock: the vendor tool runs each flash_prog to the end and takes no
   pause / stop / cancel control, so the queue only reports where it is. */
const fpBatch = {
  status: 'idle',   // idle | running
  total: 0,
  done: 0,
  current: '',
  t0: 0,
  endAt: 0,
  ticker: null,
};
function fpBatchActive() {
  return fpBatch.status === 'running';
}
function fpBatchElapsed() {
  if (!fpBatch.t0) return 0;
  return Math.max(0, (fpBatch.endAt || Date.now()) - fpBatch.t0);
}
function syncFpControls() {
  const active = fpBatchActive();
  $('#fp-file-browse, #fp-file-clear').prop('disabled', active);
  setHint($('#fp-file-browse, #fp-file-clear'), active
    ? 'A programming run is using this queue - wait for it to finish' : '');
  const total = fpBatch.total;
  const time = active || fpBatch.done
    ? '⏱ ' + fpFmtSecs(fpBatchElapsed()) + (total ? ' · ' + fpBatch.done + '/' + total : '')
    : '';
  $('#fp-batch-time').text(time);
}
function fpBatchTick() {
  if (fpBatch.ticker) return;
  fpBatch.ticker = setInterval(function () {
    if (!fpBatchActive() && fpBatch.done >= fpBatch.total) {
      clearInterval(fpBatch.ticker);
      fpBatch.ticker = null;
    }
    fpPaintRows();
  }, 200);
}
function fpBatchBegin(total) {
  fpBatch.status = 'running';
  fpBatch.total = total;
  fpBatch.done = 0;
  fpBatch.current = '';
  fpBatch.t0 = Date.now();
  fpBatch.endAt = 0;
  fpBatchTick();
  syncFpControls();
  fpPaintRows();
}
function fpBatchEnd() {
  if (fpBatch.ticker) { clearInterval(fpBatch.ticker); fpBatch.ticker = null; }
  fpBatch.endAt = Date.now();
  fpBatch.current = '';
  fpBatch.status = 'idle';
  syncFpControls();
  fpPaintRows();
}
function fpPaintRest(paths, stateName, text) {
  paths.forEach(function (p) { fpPaintRow(p, stateName, text); });
}
function fpDropProgress(pct) {
  const $fill = $('#fp-drop-zone .dz-progress-fill');
  if (pct === 'indeterminate') {
    $fill.addClass('is-indeterminate').css('width', '');
    return;
  }
  const v = Math.max(0, Math.min(100, pct || 0));
  $fill.removeClass('is-indeterminate').css('width', v + '%');
}
function renderFpFiles() {
  const $list = $('#fp-file-list');
  if (!$list.length) return;
  Object.keys(fpRowState).forEach(function (k) {
    if (state.fpFiles.indexOf(k) < 0) delete fpRowState[k];
  });
  $list.toggleClass('hidden', !state.fpFiles.length);
  $list.html(state.fpFiles.map(function (path, i) {
    return '<div class="file-item fp-file-item" data-path="' + escAttr(path) + '" title="' + escAttr(path) + '">' +
      '<span class="file-item-thumb-placeholder">🔌</span>' +
      '<span class="file-item-name">' + (i + 1) + '. ' + escAttr(assetName(path)) + '</span>' +
      '<span class="file-item-status"></span>' +
      '<div class="file-item-progress"><div class="file-item-progress-fill"></div><span class="file-item-bar-label"></span></div>' +
      '<span class="file-item-remove" data-path="' + escAttr(path) + '" title="Remove this image">×</span>' +
      '</div>';
  }).join(''));
  $list.find('.file-item-remove').on('click', function (e) {
    e.stopPropagation();
    if (fpBatchActive()) return;
    const at = state.fpFiles.indexOf(String($(this).attr('data-path') || ''));
    if (at >= 0) removeFpImage(at);
  });
  fpPaintRows();
}
window.eabSetFpImages = setFpImages;
window.eabAddFpImages = addFpImages;
window.clearFpImages = clearFpImages;
window.pickFpFile = pickFpFile;
function fpReadName() {
  const typed = $.trim(String($('#fp-read-name').val() || ''));
  const name = typed || ($('#fp-read-entire').prop('checked')
    ? 'flash_read_full'
    : 'flash_read_' + ($('#fp-read-start').val() || '0') + '_' + ($('#fp-read-length').val() || '4096'));
  return /\.bin$/i.test(name) ? name : name + '.bin';
}
function fpReadPath() {
  const dir = $.trim(String($('#fp-read-dir').val() || ''));
  return dir ? dir.replace(/[\\/]+$/, '') + '\\' + fpReadName() : '';
}
function pickFpReadDir() {
  if (!isEmbedded()) {
    const path = prompt('Enter output folder:');
    if (path) { $('#fp-read-dir').val(path); syncFpRun(); }
    return;
  }
  API_EAB_pickOutput({}).then(resp => {
    if (resp && resp.ok && resp.folder) {
      $('#fp-read-dir').val(resp.folder);
      syncFpRun();
    }
  }).catch(err => showError('Failed to open folder picker: ' + err));
}
function openFpReadDir() {
  const path = $.trim(String($('#fp-read-dir').val() || ''));
  if (path) API_EAB_openOutputLocation({ path: path });
}
function clearFpOut() { $('#fp-out').text(''); }
function clearDetectOut() { $('#fp-detect-out').text(''); }
const FP_ACTION_LABEL = {
  '--detect': 'Detecting flash chip',
  '--check-type': 'Checking flash type',
  '--readinfo': 'Reading flash info',
  '--readsfdp': 'Reading SFDP',
  '--chip-id': 'Reading chip ID',
  '--newblob': 'Installing blob',
  '--program': 'Programming flash',
  '--program-verify': 'Programming and verifying',
  '--update': 'Updating flash',
  '--update-verify': 'Updating and verifying',
  '--verify': 'Verifying flash',
  '--erase': 'Erasing flash',
  '--read': 'Reading flash',
  '--tx': 'Sending bytes',
  '--scan-nand': 'Scanning for bad blocks',
  '--sanitize-nand': 'Sanitizing bad blocks',
  '--map-nand': 'Mapping bad block'
};
let fpBusyTimer = null;
let fpActiveBtn = null;
function setBtnProgress($btn, stateOrPct) {
  if (!$btn || !$btn.length) return;
  const $fill = $btn.closest('.btn-progress-wrap').children('.btn-progress-fill');
  if (!$fill.length) return;
  if (stateOrPct === 'indeterminate') {
    $fill.addClass('is-indeterminate').css('width', '');
  } else {
    const v = Math.max(0, Math.min(100, Number(stateOrPct) || 0));
    $fill.removeClass('is-indeterminate').css('width', v + '%');
  }
}
function resetFpBtnProgress() {
  $('#tab-programmer .btn-progress-fill, #tab-diagnostic .btn-progress-fill')
    .removeClass('is-indeterminate')
    .css('width', '0%');
}
function fpBusyStart(action, cliArgs, deviceLabel, command, btnSelector) {
  const $btn = btnSelector
    ? $(btnSelector)
    : (action ? $('#tab-programmer [data-fp-run="' + action + '"]') : $());
  fpActiveBtn = $btn && $btn.length ? $btn : null;
  resetFpBtnProgress();
  $('[data-fp-run], #btn-diag-tx, #btn-diag-info, #btn-fp-read-lut').removeClass('is-busy').removeAttr('aria-busy');
  if (fpActiveBtn) {
    fpActiveBtn.addClass('is-busy').attr('aria-busy', 'true');
    setBtnProgress(fpActiveBtn, 'indeterminate');
  }
  const $busy = $('#fp-busy');
  if (!$busy.length) return;
  $('#fp-busy-label').text((FP_ACTION_LABEL[action] || 'Running command') +
    (deviceLabel ? ' · ' + deviceLabel : '') + '…');
  $('#fp-busy-sub').text((command || 'flash_prog') + ' ' + (cliArgs || []).join(' '));
  $('#fp-busy-time').text('0.0s');
  $busy.removeClass('hidden');
  const started = Date.now();
  clearInterval(fpBusyTimer);
  fpBusyTimer = setInterval(function () {
    $('#fp-busy-time').text(((Date.now() - started) / 1000).toFixed(1) + 's');
  }, 100);
}
function fpBusyStop(ok) {
  clearInterval(fpBusyTimer);
  fpBusyTimer = null;
  $('#fp-busy').addClass('hidden');
  $('[data-fp-run], #btn-diag-tx, #btn-diag-info, #btn-fp-read-lut').removeClass('is-busy').removeAttr('aria-busy');
  if (fpActiveBtn) {
    setBtnProgress(fpActiveBtn, ok === true ? 100 : 0);
    fpActiveBtn = null;
  }
}
function fpFlash($out) {
  if (!$out || !$out.length) return;
  $out.removeClass('is-fresh');
  void $out[0].offsetWidth;
  $out.addClass('is-fresh');
}
/* Every argument comes from the chip the run targets (runTarget): the part decides
   the tool family and the legacy --chip value, and the module is the device row. */
function flashProgArgs(action, dev, info, file, offsetAt) {
  const target = runTarget(info);
  const is82x = target.gen === 'bt82x';
  const cliArgs = [action];
  if (action === '--detect') {
    cliArgs.push(
      $('#fp-detect-readwrite').prop('checked') ? 'all'
        : ($('#fp-detect-write').prop('checked') ? 'write' : 'safe')
    );
  } else if (action === '--map-nand') {
    cliArgs.push($('#fp-map-bad').val().trim(), $('#fp-map-good').val());
  } else if (action === '--tx') {
    cliArgs.push($('#diag-tx').val().trim());
  } else if (action === '--read') {
    cliArgs.push(fpReadPath());
  } else if (FP_FILE_OPS.includes(action)) {
    cliArgs.push(String(file || ''));
  }
  if (dev) cliArgs.push('--module', dev);
  const frequency = devFreq(dev);
  if (frequency) cliArgs.push('--frequency', String(frequency));
  if (!is82x && target.prog) cliArgs.push('--chip', target.prog);
  if (action === '--tx') {
    const rx = $('#diag-rx').val().trim();
    cliArgs.push('--rx', rx === '' ? '1' : rx);
  }
  if (action === '--read') {
    if ($('#fp-read-entire').prop('checked')) {
      cliArgs.push('--offset', '0', '--length', 'end');
    } else {
      cliArgs.push('--offset', $.trim(String($('#fp-read-start').val() || '')) || '0');
      cliArgs.push('--length', $.trim(String($('#fp-read-length').val() || '')) || '4096');
    }
  } else {
    const offset = offsetAt == null
      ? $.trim(String($('#fp-offset').val() || ''))
      : String(offsetAt);
    if (offset) cliArgs.push('--offset', offset);
  }
  return cliArgs;
}
/* The chip a run will use, in precedence order:
   1. the part the board itself reported (every FTDI device),
   2. a part another connected board reported - a Pico has no probe of its own and
      is wired to the same EVE, so the FTDI adapter that did probe it is the best
      evidence there is,
   3. the part picked in the Generator's chip card (the image format).
   The tool family drives the command name (the host only registers bt82x/bt81x/
   ft80x/flash_prog style names), the part only the legacy --chip. */
function runTarget(info) {
  let part = String((info && info.part) || '');
  if (!CHIP_TABLE[part]) {
    part = '';
    Object.keys(deviceInfo).forEach(function (id) {
      const p = String((deviceInfo[id] || {}).part || '');
      if (!part && CHIP_TABLE[p]) part = p;
    });
  }
  if (!CHIP_TABLE[part]) part = selectedChipPart();
  const row = part ? CHIP_TABLE[part] : null;
  const gen = row ? row[1] : String((info && info.gen) || chipGeneration() || 'ft80x');
  return {
    part: part,
    gen: gen,
    prog: row ? row[2] : String((info && info.prog) || ''),
    command: gen + ' flash_prog',
  };
}
function selectedChipPart() {
  const part = String($('#chip-name').val() || '');
  return CHIP_TABLE[part] ? part : '';
}
let fpLastError = '';
let fpLastOutput = '';
function formatEveFlashResult(d) {
  const lines = [
    'Host: ' + (d.host || 'FT4222'),
    'Detected EVE Chip: ' + d.chip + ' (' + d.chip_id + ')',
    'JEDEC ID: ' + d.jedec_id,
    'Flash size: ' + d.flash_size_mb + ' MBytes',
    d.flash_type ? ('Flash type: ' + d.flash_type) : (d.chip === 'BT820' ? 'Flash type: NOR' : ''),
    d.message || '',
  ];
  if (d.sfdp_hex) lines.push('SFDP: ' + d.sfdp_hex);
  return lines.filter(Boolean).join('\n');
}

function parseFlashCliToEveArgs(command, cliArgs) {
  const isBt82x = String(command || '').toLowerCase().startsWith('bt82x');
  const out = {
    host: 'FT4222',
    spi_clock_mhz: 12,
    chip: isBt82x ? 'BT820' : undefined,
    action: 'detect',
    verify: false,
  };
  for (let i = 0; i < cliArgs.length; i++) {
    const a = String(cliArgs[i]);
    const next = function () { return i + 1 < cliArgs.length ? String(cliArgs[++i]) : ''; };
    if (a === '--module') out.host = next() || 'FT4222';
    else if (a === '--frequency') out.spi_clock_mhz = Number(next()) || 12;
    else if (a === '-c' || a === '--chip') out.chip = next() || out.chip;
    else if (a === '--offset') out.offset = Number(next());
    else if (a === '--length') out.length = Number(next());
    else if (a === '--detect') {
      out.action = 'detect';
      if (i + 1 < cliArgs.length && !String(cliArgs[i + 1]).startsWith('-')) {
        out.detect_mode = String(cliArgs[++i]).toLowerCase();
      }
    } else if (a === '--check-type') out.action = 'check-type';
    else if (a === '--erase') out.action = 'erase';
    else if (a === '--read-info' || a === '--readinfo') out.action = 'read-info';
    else if (a === '--read-sfdp' || a === '--readsfdp' || a === '--readSFDP') out.action = 'read-sfdp';
    else if (a === '--chip-id') out.action = 'chip-id';
    else if (a === '--program') { out.action = 'program'; out.file = next(); }
    else if (a === '--program-verify') { out.action = 'program-verify'; out.file = next(); out.verify = true; }
    else if (a === '--update') { out.action = 'update'; out.file = next(); }
    else if (a === '--update-verify') { out.action = 'update-verify'; out.file = next(); out.verify = true; }
    else if (a === '--verify') { out.action = 'verify'; out.file = next(); }
    else if (a === '--read') { out.action = 'read'; out.file = next(); }
    else if (a === '--newblob') { out.action = 'new-blob'; out.file = next(); }
    else if (a === '--tx') { out.action = 'tx'; out.tx_hex = next(); }
    else if (a === '--pad') { out.pad = Number(next()) || 0; }
    else if (a === '--verify-read') {
      out.action = 'verify-read';
      out.files = [];
      while (i + 1 < cliArgs.length && !(String(cliArgs[i + 1]).startsWith('-') && String(cliArgs[i + 1]).length > 1)) {
        out.files.push(String(cliArgs[++i]));
      }
    }
  }
  return out;
}

async function runFlashCommand(cliArgs, $out, opts) {
  fpLastError = '';
  fpLastOutput = '';
  const append = !!(opts && opts.append);
  const gen = (opts && opts.gen) || 'ft80x';
  const command = (opts && opts.command) || gen + ' flash_prog';
  const header = '▶ ' + command + ' ' + cliArgs.join(' ');
  const prev = append && $.trim($out.text()) ? $out.text().replace(/\s+$/, '') + '\n\n' : '';
  let ok = true;
  fpRunning = true;
  syncFpRun();
  syncDiagnosticGate();
  hideError();
  fpBusyStart(cliArgs[0], cliArgs, opts && opts.label, command, opts && opts.btn);
  $out.text(prev + header);
  fpFlash($out);
  log(header);
  try {
    let result;
    if (typeof API_EAB_callService !== 'function') {
      throw new Error('EVE service bridge (API_EAB_callService) is unavailable');
    }
    const t0 = Date.now();
    if (cliArgs.indexOf('--pico-list') !== -1) {
      const svcResp = await API_EAB_callService({ service: 'eve', method: 'picoList', args: {} });
      const elapsed_ms = Date.now() - t0;
      if (svcResp && svcResp.ok && svcResp.result) {
        result = { success: true, output: svcResp.result.message || '', elapsed_ms: elapsed_ms };
      } else {
        result = {
          success: false,
          error: (svcResp && svcResp.error) || 'Pico list failed',
          output: '',
          elapsed_ms: elapsed_ms,
        };
      }
    } else {
      const eveArgs = parseFlashCliToEveArgs(command, cliArgs);
      const svcResp = await API_EAB_callService({ service: 'eve', method: 'flash', args: eveArgs });
      const elapsed_ms = Date.now() - t0;
      if (svcResp && svcResp.ok && svcResp.result) {
        const d = svcResp.result;
        result = { success: true, output: formatEveFlashResult(d), elapsed_ms: elapsed_ms };
      } else {
        result = {
          success: false,
          error: (svcResp && svcResp.error) || 'EVE flash service failed',
          output: '',
          elapsed_ms: elapsed_ms,
        };
      }
    }
    const body = result && typeof result.output === 'string' ? result.output.replace(/\s+$/, '') : '';
    fpLastOutput = body;
    if (body !== '') {
      $out.text(prev + header + '\n' + body);
      fpFlash($out);
      log(body);
      if (opts && opts.device) recordFlashSize(opts.device, body);
    }
    if (result && result.success === false) {
      const reason = fpFailure(
        typeof result.exit_code === 'number' ? result.exit_code : null,
        result.error || '',
        result.output || '');
      fpLastError = reason;
      const msg = 'flash_prog failed: ' + reason;
      showError(msg);
      $out.text($out.text().replace(/\s+$/, '') + '\n✗ ' + msg);
      fpFlash($out);
      log('✗ ' + msg);
      ok = false;
    } else {
      // The vendor tool can finish silently, so the console always ends on a
      // result line instead of leaving the user with only the command echo.
      const ms = result && typeof result.elapsed_ms === 'number' ? result.elapsed_ms : 0;
      const written = opts && typeof opts.bytesWritten === 'number' ? opts.bytesWritten : null;
      const writtenNote = written != null ? ' · ' + written.toLocaleString() + ' bytes written' : '';
      $out.text($out.text().replace(/\s+$/, '') + '\n✓ done' +
        (ms ? ' in ' + (ms / 1000).toFixed(1) + 's' : '') + writtenNote);
      fpFlash($out);
      log('✓ flash_prog finished' + writtenNote);
    }
  } catch (err) {
    const cancelled = String(err) === 'cancelled';
    if (cancelled) {
      $out.text($out.text().replace(/\s+$/, '') + '\n■ cancelled');
      fpFlash($out);
      log('■ flash_prog cancelled');
      ok = 'cancelled';
    } else {
      fpLastError = String(err);
      const msg = 'flash_prog failed: ' + err;
      showError(msg);
      $out.text($out.text().replace(/\s+$/, '') + '\n✗ ' + msg);
      fpFlash($out);
      log('✗ flash_prog: ' + err);
      ok = false;
    }
  } finally {
    fpRunning = false;
    fpBusyStop(ok);
    syncFpRun();
    syncDiagnosticGate();
  }
  return ok;
}
function fpParseAddr(raw, fallback) {
  const s = $.trim(String(raw || ''));
  if (!s) return fallback;
  const n = /^0x/i.test(s) ? parseInt(s, 16) : parseInt(s, 10);
  return isNaN(n) || n < 0 ? fallback : n;
}
function fpSetReadStatus(stateName, text, pct) {
  const $box = $('#fp-read-status');
  if (!$box.length) return;
  $box.removeClass('hidden is-running is-done is-failed');
  if (stateName) $box.addClass('is-' + stateName);
  const $fill = $box.find('.fp-read-bar-fill');
  if (stateName === 'running') {
    if (typeof pct === 'number' && pct > 0 && pct <= 100) {
      $fill.removeClass('is-indeterminate').css('width', pct + '%');
    } else {
      $fill.addClass('is-indeterminate').css('width', '');
    }
  } else {
    $fill.removeClass('is-indeterminate').css('width', stateName ? '100%' : '0%');
  }
  $('#fp-read-text').text(text || '');
}
async function runFlashRead(dev, info, $out, append) {
  const outPath = fpReadPath();
  const entire = $('#fp-read-entire').prop('checked');
  const startOffset = entire ? 0 : fpParseAddr($('#fp-read-start').val(), 0);
  const expectedBytes = entire ? flashSizeOf(dev) : fpParseAddr($('#fp-read-length').val(), 4096);
  const totalLabel = expectedBytes > 0 ? expectedBytes.toLocaleString() + ' bytes' : 'unknown size';
  let lastPct = 0;
  let polling = false;
  const paintProgress = function (bytesRead, pctHint) {
    let pct = typeof pctHint === 'number' ? Math.round(pctHint) : 0;
    if (expectedBytes > 0 && typeof bytesRead === 'number' && bytesRead >= 0) {
      pct = Math.min(100, Math.round((bytesRead / expectedBytes) * 100));
    }
    pct = Math.max(lastPct, pct);
    lastPct = pct;
    const shownBytes = typeof bytesRead === 'number' && bytesRead >= 0
      ? bytesRead.toLocaleString()
      : (expectedBytes > 0 ? Math.round((pct / 100) * expectedBytes).toLocaleString() : '0');
    const msg = expectedBytes > 0
      ? 'In progress (' + pct + '% · ' + shownBytes + ' bytes / ' + totalLabel + ')'
      : 'In progress (' + pct + '% · ' + shownBytes + ' bytes)';
    fpSetReadStatus('running', msg, pct);
  };
  paintProgress(0, 0);
  const timer = (expectedBytes > 0 && expectedBytes <= 8 * 1024 * 1024)
    ? setInterval(function () {
      if (polling) return;
      polling = true;
      fpFileSize(outPath).then(function (sz) {
        paintProgress(sz, null);
      }, function () { }).finally(function () { polling = false; });
    }, 700)
    : null;
  let res;
  try {
    res = await runFlashCommand(flashProgArgs('--read', dev, info, ''), $out, {
      append: append,
      label: dev,
      gen: info.gen,
      command: runTarget(info).command,
      device: dev,
      onProgress: function (_st, pct) {
        if (typeof pct === 'number' && pct > 0) paintProgress(null, pct);
      },
    });
  } finally {
    if (timer) clearInterval(timer);
  }
  if (res === true) {
    let actualBytes = expectedBytes;
    try { actualBytes = await fpFileSize(outPath); } catch (_e) { }
    const bytesText = actualBytes > 0 ? actualBytes.toLocaleString() : String(actualBytes || 0);
    fpSetReadStatus('done',
      'Done reading ' + bytesText + ' bytes from ' + addrHex(startOffset) + ' (' + assetName(outPath) + ')',
      100);
  } else if (res === 'cancelled') {
    fpSetReadStatus('failed', 'Cancelled reading from ' + addrHex(startOffset));
  } else {
    fpSetReadStatus('failed', 'Failed to read: ' + (fpLastError || 'read failed'));
  }
  return res;
}
async function runFlashProg(logTo, btnSelector) {
  const action = String($('#fp-action').val() || '');
  if (!action) { showError('Please choose an operation.'); return; }
  if (!selectedDevices.size) { showError('Scan the Connection panel and select a device first.'); return; }
  if (action === '--map-nand') {
    if ($('#fp-map-bad').val().trim() === '' || !$('#fp-map-good').val()) {
      showError('Map NAND needs both a bad-block and a good-block number.');
      return;
    }
  } else if (action === '--tx') {
    if (!$('#diag-tx').val().trim()) { showError('Enter the bytes to transmit.'); return; }
  } else if (action === '--read') {
    if (!fpReadPath()) { showError('Pick an output folder for the read.'); return; }
  } else if (FP_FILE_OPS.includes(action)) {
    if (!state.fpFiles.length) { showError('Please select a flash image for this operation.'); return; }
  }
  const devices = Array.from(selectedDevices);
  const $out = $(logTo || fpOutSelector(action));
  if (FP_PROGRAM_OPS.indexOf(action) >= 0) {
    await runFlashImages(action, devices, $out, btnSelector);
    return;
  }
  const file = FP_FILE_OPS.includes(action) ? state.fpFiles[0] : '';
  let ran = 0;
  for (let i = 0; i < devices.length; i++) {
    const dev = devices[i];
    const info = infoFor(dev);
    if (picoCantRun(dev, action)) {
      log('skip ' + dev + ': a Pico only programs an image');
      continue;
    }
    if (!info.gen) {
      log('skip ' + dev + ': no EVE chip detected - connect it again');
      continue;
    }
    const only = $('#fp-action option[value="' + action + '"]').attr('data-chip');
    if (only && !genInFamily(info.gen, only)) {
      log('skip ' + dev + ': ' + action + ' is not available on ' + info.gen.toUpperCase());
      continue;
    }
    if (action === '--program' && !canProgram(info)) {
      log('skip ' + dev + ': Program is only available on BT817, BT818, BT819 and BT82X');
      continue;
    }
    if (action === '--read') {
      await runFlashRead(dev, info, $out, ran > 0);
    } else {
      await runFlashCommand(flashProgArgs(action, dev, info, file), $out, {
        append: ran > 0,
        label: devices.length > 1 ? dev + ' (' + (i + 1) + '/' + devices.length + ')' : dev,
        gen: info.gen,
        command: runTarget(info).command,
        btn: btnSelector,
      });
    }
    ran++;
  }
  if (!ran) showError('No selected device can run this action.');
}
function verifyReadArgs(dev, info, files, startOffset, pad) {
  const target = runTarget(info);
  const cliArgs = [];
  (files || []).forEach(function (f) { cliArgs.push('--verify-read', f); });
  if (dev) cliArgs.push('--module', dev);
  const frequency = devFreq(dev);
  if (frequency) cliArgs.push('--frequency', String(frequency));
  if (target.gen !== 'bt82x' && target.prog) cliArgs.push('--chip', target.prog);
  cliArgs.push('--offset', String(startOffset), '--pad', String(pad));
  return cliArgs;
}
function parseVerifyReadStatus(output) {
  const byPath = {};
  String(output || '').split(/\r?\n/).forEach(function (line) {
    const m = line.match(/^\[(PASS|FAIL)\]\s+(.+?)\s+\|\s+path=(.+)$/);
    if (!m) return;
    byPath[m[3].trim()] = { ok: m[1] === 'PASS', detail: m[2].trim() };
  });
  return byPath;
}
/* Program runs once per queued image, one after the other: image n starts where
   image n-1 ended (padded to #fp-pad), so every image keeps its own flash_prog
   call, its own offset, its own row and its own clock. */
async function runFlashImages(action, devices, $out, btnSelector) {
  const files = state.fpFiles.slice();
  const pad = fpPadBytes();
  const start = fpStartOffset();
  const runs = devices.length * files.length;
  const sizes = {};
  const isWriteAction = ['--program', '--program-verify', '--update', '--update-verify', '--newblob'].indexOf(action) >= 0;
  const isVerifyAction = ['--verify', '--program-verify', '--update-verify'].indexOf(action) >= 0;
  const runningStatus = {
    '--verify': 'verifying…',
    '--update': 'updating…',
    '--update-verify': 'updating & verifying…',
    '--program-verify': 'programming & verifying…',
  }[action] || 'programming…';
  if (isWriteAction) $('#fp-offset-note').addClass('hidden').text('');
  let totalBytesWritten = 0;
  let done = 0;
  let ran = 0;
  let unreadable = false;
  let overrun = false;
  fpBatchBegin(runs);
  fpDropProgress(runs ? 'indeterminate' : 0);
  try {
    for (const path of files) {
      try {
        sizes[path] = await fpFileSize(path);
      } catch (err) {
        sizes[path] = -1;
        unreadable = true;
        fpPaintRow(path, 'failed', 'unreadable');
        log('✗ ' + ((err && err.message) || err));
      }
    }
    for (let d = 0; d < devices.length; d++) {
      const dev = devices[d];
      const info = infoFor(dev);
      if (picoCantRun(dev, action)) {
        log('skip ' + dev + ': a Pico only programs an image');
        continue;
      }
      if (!info.gen) {
        log('skip ' + dev + ': no EVE chip detected - connect it again');
        continue;
      }
      const only = $('#fp-action option[value="' + action + '"]').attr('data-chip');
      if (only && !genInFamily(info.gen, only)) {
        log('skip ' + dev + ': ' + action + ' is not available on ' + info.gen.toUpperCase());
        continue;
      }
      if (action === '--program' && !canProgram(info)) {
        log('skip ' + dev + ': Program is only available on BT817, BT818, BT819 and BT82X');
        continue;
      }
      if (action === '--verify') {
        const validFiles = files.filter(function (p) { return sizes[p] >= 0; });
        if (!validFiles.length) {
          done += files.length;
          fpBatch.done = done;
          fpDropProgress(runs ? done / runs * 100 : 0);
          continue;
        }
        let verifyStart = start;
        if (verifyStart === 0 && typeof fpLastOffset[validFiles[0]] === 'number') {
          verifyStart = fpLastOffset[validFiles[0]];
        }
        const capacity = flashSizeOf(dev);
        const plan = [];
        let cursor = verifyStart;
        let fits = true;
        for (let i = 0; i < validFiles.length; i++) {
          const p = validFiles[i];
          const sz = sizes[p];
          if (capacity && cursor + sz > capacity) {
            overrun = true;
            log('✗ ' + dev + ': ' + assetName(p) + ' at ' + addrHex(cursor) + ' + ' + sz +
              ' B does not fit in ' + mbText(capacity));
            fpPaintRest(validFiles.slice(i), '', 'does not fit · beyond ' + mbText(capacity));
            fits = false;
            break;
          }
          plan.push({ path: p, at: cursor, size: sz, step: validFiles.length > 1 ? (i + 1) + '/' + validFiles.length + ' · ' : '' });
          cursor += padLength(sz, pad);
        }
        if (!fits || !plan.length) continue;
        plan.forEach(function (item) {
          fpPaintRow(item.path, 'converting', 'verifying…', item.step + addrHex(item.at));
        });
        fpBatch.current = validFiles[0];
        const res = await runFlashCommand(
          verifyReadArgs(dev, info, validFiles, verifyStart, pad), $out, {
          append: ran > 0,
          label: (devices.length > 1 ? dev + ' · ' : '') + addrHex(verifyStart),
          gen: info.gen,
          command: runTarget(info).command,
          device: dev,
          bytesWritten: null,
          btn: btnSelector,
          onProgress: function (_st, pct) {
            if (typeof pct === 'number' && pct > 0 && runs) {
              fpDropProgress(((done + (pct / 100) * validFiles.length) / runs) * 100);
            }
          },
        });
        fpBatch.current = '';
        done += validFiles.length;
        fpBatch.done = done;
        fpDropProgress(runs ? done / runs * 100 : 0);
        if (res === 'cancelled') {
          plan.forEach(function (item) { fpPaintRow(item.path, 'cancelled', 'cancelled · ' + addrHex(item.at)); });
          continue;
        }
        const byPath = parseVerifyReadStatus(fpLastOutput);
        plan.forEach(function (item) {
          const st = byPath[item.path];
          if (st) {
            fpPaintRow(item.path, st.ok ? 'done' : 'failed',
              st.ok
                ? 'Success (PASS): Verified byte-to-byte at ' + addrHex(item.at) + ' (' + item.size + ' bytes)'
                : 'Failed (FAIL): ' + st.detail);
          } else {
            fpPaintRow(item.path, res ? 'done' : 'failed',
              res === true
                ? 'Success (PASS): Verified byte-to-byte at ' + addrHex(item.at) + ' (' + item.size + ' bytes)'
                : 'Failed (FAIL): ' + (fpLastError || 'verify failed'));
          }
        });
        ran++;
        continue;
      }
      const writeAction = action === '--update-verify' ? '--update'
        : action === '--program-verify' ? '--program' : action;
      const writtenEntries = [];
      let offset = start;
      for (let i = 0; i < files.length; i++) {
        const path = files[i];
        const size = sizes[path];
        const step = files.length > 1 ? (i + 1) + '/' + files.length + ' · ' : '';
        if (size < 0) {
          done++;
          fpBatch.done = done;
          fpDropProgress(runs ? done / runs * 100 : 0);
          continue;
        }
        /* Never write past the end of the flash: the rest of the queue is marked
           as not fitting instead of asking the tool to write out of range. The
           limit can also come from the previous run's own output. */
        const capacity = flashSizeOf(dev);
        if (capacity && offset + size > capacity) {
          overrun = true;
          log('✗ ' + dev + ': ' + assetName(path) + ' at ' + addrHex(offset) + ' + ' + size +
            ' B does not fit in ' + mbText(capacity));
          fpPaintRest(files.slice(i), '', 'does not fit · beyond ' + mbText(capacity));
          break;
        }
        let at = offset;
        fpBatch.current = path;
        fpPaintRow(path, 'converting', runningStatus, step + addrHex(at));
        const res = await runFlashCommand(
          flashProgArgs(writeAction, dev, info, path, at), $out, {
          append: ran > 0,
          label: (devices.length > 1 ? dev + ' · ' : '') + (step || '') + addrHex(at),
          gen: info.gen,
          command: runTarget(info).command,
          device: dev,
          bytesWritten: isWriteAction ? size : null,
          btn: btnSelector,
          onProgress: function (_st, pct) {
            if (typeof pct === 'number' && pct > 0 && runs) {
              fpDropProgress(((done + pct / 100) / runs) * 100);
            }
          },
        });
        let offsetCorrected = false;
        if (res === true && isWriteAction && writeAction !== '--newblob' && at < 4096 &&
          /WARNING:\s*This flash image has no blob/i.test(fpLastOutput)) {
          at = 4096;
          offsetCorrected = true;
          if (i === 0) $('#fp-offset').val('4096');
          $('#fp-offset-note')
            .text('Success (offset corrected to 4096 - image has no blob)')
            .removeClass('hidden');
          log('ℹ WARNING: This flash image has no blob - offset corrected to 4096.');
        }
        fpBatch.current = '';
        offset = at + padLength(size, pad);
        done++;
        fpBatch.done = done;
        fpDropProgress(runs ? done / runs * 100 : 0);
        /* 'cancelled' only comes back when the host cancelled the job itself (from
           its own task list) - the queue still moves on to the next image. */
        if (res === 'cancelled') {
          fpPaintRow(path, 'cancelled', 'cancelled · ' + addrHex(at));
          continue;
        }
        if (res === true && isWriteAction) {
          totalBytesWritten += size;
          fpLastOffset[path] = at;
          if (isVerifyAction) {
            writtenEntries.push({ path: path, at: at, size: size, step: step, offsetCorrected: offsetCorrected });
            fpPaintRow(path, 'converting', 'verifying…', step + addrHex(at));
            ran++;
            continue;
          }
        }
        fpPaintRow(path, res ? 'done' : 'failed',
          res === true
            ? (offsetCorrected
              ? 'Success (offset corrected to 4096): Flashed at offset ' + at + ' ' + size + ' bytes'
              : 'Success: Flashed to offset ' + at + ' ' + size + ' bytes')
            : 'Failed: ' + (fpLastError || 'flash failed'));
        ran++;
      }
      if (isVerifyAction && writtenEntries.length > 0) {
        const verifyPaths = writtenEntries.map(function (e) { return e.path; });
        const verifyStart = writtenEntries[0].at;
        fpBatch.current = verifyPaths[0];
        const vRes = await runFlashCommand(
          verifyReadArgs(dev, info, verifyPaths, verifyStart, pad), $out, {
          append: true,
          label: (devices.length > 1 ? dev + ' · ' : '') + 'verify · ' + addrHex(verifyStart),
          gen: info.gen,
          command: runTarget(info).command,
          device: dev,
          bytesWritten: null,
          btn: btnSelector,
        });
        fpBatch.current = '';
        if (vRes === 'cancelled') {
          writtenEntries.forEach(function (e) {
            fpPaintRow(e.path, 'cancelled', 'verify cancelled · ' + addrHex(e.at));
          });
        } else {
          const byPath = parseVerifyReadStatus(fpLastOutput);
          writtenEntries.forEach(function (e) {
            const st = byPath[e.path];
            const ok = st ? st.ok : vRes === true;
            const prefix = e.offsetCorrected ? 'Success (PASS, offset corrected to 4096)' : 'Success (PASS)';
            fpPaintRow(e.path, ok ? 'done' : 'failed',
              ok
                ? prefix + ': Flashed & verified byte-to-byte at ' + addrHex(e.at) + ' (' + e.size + ' bytes)'
                : 'Failed (FAIL): ' + (st ? st.detail : (fpLastError || 'verify failed')));
          });
        }
      }
    }
  } finally {
    fpBatch.done = done;
    fpBatchEnd();
    fpDropProgress(runs ? done / runs * 100 : 0);
  }
  if (isWriteAction && totalBytesWritten > 0 && ran > 1) {
    const summary = 'Total written to flash: ' + totalBytesWritten.toLocaleString() + ' bytes';
    $out.text($out.text().replace(/\s+$/, '') + '\n' + summary);
    log(summary);
  }
  if (!ran && !unreadable && !overrun) showError('No selected device can run this action.');
}
function fpOutSelector(action) {
  return fpPageForAction(action) === 'detect' ? '#fp-detect-out' : '#fp-out';
}
function fpRunAction(action) {
  if (fpRunning || !action) return;
  $('#fp-action').val(action);
  onFpActionChange();
  runFlashProg();
}
function fpReadLut() {
  const t = targetDevice();
  if (!t) { showError('Scan the Connection panel and select a device first.'); return; }
  const info = t.info;
  const target = runTarget(info);
  const args = ['--tx', '0xa5, 0', '--rx', '80'];
  if (t.id !== 'Pico' || picoHasBridgeModule(t.id)) args.push('--module', t.id);
  const frequency = devFreq(t.id);
  if (frequency) args.push('--frequency', String(frequency));
  if (target.gen !== 'bt82x' && target.prog) args.push('--chip', target.prog);
  runFlashCommand(args, $('#fp-out'), { gen: target.gen, command: target.command, label: t.id, btn: '#btn-fp-read-lut' });
}
window.fpRunAction = fpRunAction;
window.fpReadLut = fpReadLut;
window.pickFpReadDir = pickFpReadDir;
window.openFpReadDir = openFpReadDir;
window.clearFpOut = clearFpOut;
window.clearDetectOut = clearDetectOut;
function buildFlashArgs() {
  const outputDir = $('#output-dir').val() || '.';
  const outputName = $('#output-name').val() || 'flash';
  const blobPath = $('#blob-path').val();
  const cliArgs = ['-o', outputDir, '-n', outputName];
  if (blobPath) cliArgs.push('-b', blobPath);
  if (!$('#align-check').prop('checked')) cliArgs.push('-k');
  if ($('#edf-check').prop('checked')) cliArgs.push('-d');
  state.assetFiles.forEach(f => cliArgs.push(f.path));
  return cliArgs;
}
async function startBatch() {
  if (buildRunning) return;
  if (state.assetFiles.length === 0) {
    showError('Please add at least one input asset file.');
    return;
  }
  if (!chipGeneration()) {
    showError('Please select an EVE chip.');
    return;
  }
  buildRunning = true;
  lastJobStatus = 0;
  showBuildStop(true);
  updateBatchState();
  hideError();
  $('#result-panel').addClass('hidden');
  setTotalProgress('indeterminate');
  paintBuildRows('converting', '', 'building…');
  try {
    const resultJson = await invokeHost('execute_extension_command', {
      extensionId: 'flash_utilities',
      cliCommand: (chipGeneration() || 'ft80x') + ' flash_gen',
      cliArgs: buildFlashArgs(),
    }, function (status, pct) {
      lastJobStatus = status;
      if (pct) setTotalProgress(pct);
    });
    onConvertComplete(JSON.parse(resultJson));
  } catch (err) {
    const cancelled = lastJobStatus === 4;
    setTotalProgress(0);
    paintBuildRows(cancelled ? 'cancelled' : 'failed', cancelled ? '⊘ cancelled' : '✗ ' + err);
    showError(cancelled ? 'Build cancelled.' : 'Build failed: ' + err);
    log((cancelled ? '⊘ ' : '✗ ') + 'flash image: ' + (cancelled ? 'cancelled' : err));
  } finally {
    buildRunning = false;
    showBuildStop(false);
    updateBatchState();
  }
}
function onConvertComplete(result) {
  if (!result || result.success !== true) {
    const reason = (result && result.error) || 'unknown conversion error';
    setTotalProgress(0);
    paintBuildRows('failed', '✗ ' + reason);
    showError(reason);
    log('✗ flash image: ' + reason);
    return;
  }
  const n = state.assetFiles.length;
  paintBuildRows('done', '✓ ' + n + (n === 1 ? ' asset' : ' assets'));
  setTotalProgress(100);
  $('#result-panel').removeClass('hidden');
  const stats = [];
  if (result.output_size !== undefined) stats.push(['Flash Size', result.output_size + ' B']);
  if (result.num_assets !== undefined) stats.push(['Assets', result.num_assets]);
  if (result.elapsed_ms !== undefined) stats.push(['Time', (result.elapsed_ms / 1000).toFixed(2) + 's']);
  $('#result-stats').html(stats.map(([l, v]) => `
    <div class="stat-item">
      <span class="stat-label">${l}</span>
      <span class="stat-value">${v}</span>
    </div>
  `).join(''));
  if (result.output_files && result.output_files.length > 0) {
    const filesHtml = result.output_files.map(f =>
      `<div class="file-out" onclick="openFile('${f.replace(/'/g, "\\'")}')">📄 ${f}</div>`
    ).join('');
    $('#result-files').html(`<div class="result-files-head">Output Files:</div>${filesHtml}`);
  }
  log('✓ flash image built in ' + ((result.elapsed_ms || 0) / 1000).toFixed(1) + 's');
}
function openFile(path) {
  invokeHost('open_in_explorer', { path });
}
/* The sidebar log keeps the last N lines, so a long scan does not grow the DOM. */
const CONN_LOG_MAX = 500;
function log(msg) {
  console.log('[eab] ' + msg);
  const $log = $('#conn-log');
  if (!$log.length) return;
  const lines = ($log.text().replace(/\n+$/, '') + '\n' + String(msg)).replace(/^\n+/, '').split(/\r?\n/);
  $log.text(lines.slice(-CONN_LOG_MAX).join('\n') + '\n');
  $log[0].scrollTop = $log[0].scrollHeight;
  // the log is collapsed by default, so the summary carries a dot for the
  // activity a user would otherwise miss
  if (!$('#conn-log-card').prop('open')) $('#conn-log-dot').removeClass('hidden');
}
window.clearConnLog = function (event) {
  if (event) { event.preventDefault(); event.stopPropagation(); }
  $('#conn-log').text('');
  $('#conn-log-dot').addClass('hidden');
};
function showError(msg) {
  const $panel = $('.tab-content.active .error-panel').first();
  if (!$panel.length) return;
  if (!$panel.closest('#tab-programmer').length) {
    $panel.text(msg).removeClass('hidden');
    return;
  }
  if (!$panel.children().length) {
    $panel.html('<span class="fp-error-icon" aria-hidden="true">!</span>' +
      '<span class="fp-error-text"></span>' +
      '<button class="fp-error-close" type="button" aria-label="Dismiss message">×</button>');
    $panel.find('.fp-error-close').on('click', hideError);
  }
  $panel.removeClass('hidden is-in');
  void $panel[0].offsetWidth;
  $panel.addClass('is-in');
  const parts = String(msg || '').split(/,\s*detail:\s*/i);
  const $text = $panel.find('.fp-error-text').empty();
  if (parts.length > 1) {
    $text.append($('<b>').text(parts[0]))
      .append($('<span>').addClass('fp-error-detail').text('detail: ' + parts.slice(1).join(', ')));
  } else {
    $text.text(parts[0]);
  }
}
function hideError() {
  $('.error-panel').addClass('hidden').removeClass('is-in');
}
function toolDetail(output) {
  const lines = String(output || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    .filter(l => !/^BT81[57] blob path:/.test(l) && !/^EVE flash pico path:/.test(l));
  return lines.length ? lines[lines.length - 1] : '';
}
function fpFailure(code, reason, output) {
  const parts = ['failed'];
  if (typeof code === 'number') parts.push('error code: ' + code);
  const tail = toolDetail(output);
  let detail = String(reason || '')
    .replace(/^[^:]*\.exe exited with code \d+:\s*/i, '')
    .replace(/^[^:]*\.exe exited with code \d+\.?\s*$/i, '');
  if (!detail) {
    detail = tail;
  } else if (tail && !/[.!?](\s|$)/.test(detail) &&
    detail.toLowerCase().indexOf(tail.toLowerCase()) < 0) {
    detail = detail.replace(/[.\s]+$/, '') + '. ' + tail;
  }
  parts.push('detail: ' + (detail ||
    'the programmer stopped without a message. Check the board connection and the selected host interface.'));
  return parts.join(', ');
}
function runCliJob(cliCommand, cliArgs, onProgress) {
  return API_EAB_startJob({ command: cliCommand, args: cliArgs }).then(function (resp) {
    if (!resp || !resp.ok || !resp.jobId) throw new Error((resp && resp.error) || 'Could not start the job');
    currentJobId = resp.jobId;
    const t0 = Date.now();
    return new Promise(function (resolve, reject) {
      const poll = setInterval(function () {
        API_EAB_pollJob({ jobId: resp.jobId }).then(function (p) {
          if (!p || !p.ok || !p.progress) return;
          const st = p.progress.status;
          if (typeof onProgress === 'function') onProgress(st, p.progress.progress || 0);
          if (st === 0 || st === 1) return;
          clearInterval(poll);
          currentJobId = null;
          const ms = Date.now() - t0;
          let code = null, reason = '', output = '';
          try {
            const r = JSON.parse(p.progress.result || '{}');
            if (typeof r.exit_code === 'number') code = r.exit_code;
            reason = r.error || '';
            output = r.output || '';
          } catch (e) { }
          if (st === 2) {
            resolve(p.progress.result || '{}');
          } else {
            reject(st === 3 ? fpFailure(code, reason, output) : 'cancelled');
          }
        }).catch(function () { });
      }, 250);
    });
  });
}
function invokeHost(cmd, args, onProgress) {
  switch (cmd) {
    case 'execute_extension_command':
      return runCliJob(args.cliCommand, args.cliArgs, onProgress);
    case 'open_in_explorer':
      return API_EAB_openOutputLocation({ path: args.path }).then(resp => {
        if (resp.ok) return;
        return Promise.reject(resp.error || 'Failed to open location');
      });
    default:
      return Promise.reject('Unknown command: ' + cmd);
  }
}
window.eabCancelBatch = function () {
  const id = currentJobId;
  if (!id) return;
  currentJobId = null;
  lastJobStatus = 4;
  API_EAB_cancelJob({ jobId: id }).catch(function () { });
};
function switchTab(which) {
  $('.tab-content').removeClass('active');
  $('#tab-' + which).addClass('active');
  $('.tab-btn').removeClass('active');
  const $tab = $('.tab-btn[data-tab="' + which + '"]').addClass('active');
  if (which === 'samplecode') ensureFlashSamples();
  // a locked tab still opens so its tooltip and controls are readable; the
  // Connection card blinks to show what has to happen before anything runs
  if ($tab.hasClass('is-locked')) blinkMissing('#conn-card');
  if (which === 'blobrelease' && typeof syncBlobRelease === 'function') syncBlobRelease();
  if (which === 'generator' && typeof syncBlobChoices === 'function') syncBlobChoices();
  // repaint the image rows: a generator build writes every .file-item-progress-fill
  if (which === 'programmer' && typeof renderFpFiles === 'function') renderFpFiles();
  if (typeof window.eabSyncQueueChrome === 'function') window.eabSyncQueueChrome();
  if (window.__EAB_WORKBENCH && typeof window.__EAB_WORKBENCH.relayout === 'function') {
    window.__EAB_WORKBENCH.relayout();
  }
}
var FLASH_SAMPLES = window.FLASH_SAMPLES || {};
var flashSamplesPromise = null;
var FLASH_SCOPE_NOTE = {
  bt82x: 'NAND flash extension samples',
  legacy: 'NOR flash samples'
};
var flashSampleScope = 'bt82x';
var flashSampleKey = '';
function ensureFlashSamples() {
  if (window.FLASH_SAMPLES) {
    FLASH_SAMPLES = window.FLASH_SAMPLES;
    if (!$('#sample-tabs').children().length || !$('#sample-code').text()) {
      renderFlashSampleTabs();
      showFlashSample(flashSampleKey);
    }
    return Promise.resolve(true);
  }
  if (flashSamplesPromise) return flashSamplesPromise;
  if (typeof API_EAB_readExtFile !== 'function') {
    $('#sample-hint').text('Sample code is unavailable.');
    console.error('[Flash Utilities] readExtFile API is unavailable.');
    return Promise.resolve(false);
  }
  flashSamplesPromise = API_EAB_readExtFile({ path: 'flash_samples.js' }).then(function (resp) {
    if (!resp || !resp.ok || !resp.data) throw new Error(resp && resp.error || 'Could not read flash_samples.js');
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.async = true;
      script.src = resp.data;
      script.onload = function () {
        script.remove();
        if (!window.FLASH_SAMPLES) reject(new Error('flash_samples.js did not define FLASH_SAMPLES'));
        else resolve();
      };
      script.onerror = function () {
        script.remove();
        reject(new Error('Could not execute flash_samples.js'));
      };
      document.head.appendChild(script);
    });
  }).then(function () {
    FLASH_SAMPLES = window.FLASH_SAMPLES;
    renderFlashSampleTabs();
    showFlashSample(flashSampleKey);
    return true;
  }).catch(function (error) {
    flashSamplesPromise = null;
    $('#sample-hint').text('Sample code could not be loaded.');
    console.error('[Flash Utilities] Failed to load sample code:', error);
    return false;
  });
  return flashSamplesPromise;
}
function flashSampleSet() {
  return FLASH_SAMPLES[flashSampleScope] || {};
}
function renderFlashSampleTabs() {
  var set = flashSampleSet();
  var keys = Object.keys(set);
  var $row = $('#sample-tabs');
  if (!$row.length) return;
  if (!set[flashSampleKey]) flashSampleKey = keys[0] || '';
  $row.html(keys.map(function (key) {
    var label = $('<span>').text(set[key].label || key).html();
    return '<button class="tab-sub-btn" type="button" data-sample="' + key + '">' + label + '</button>';
  }).join(''));
  $row.find('.tab-sub-btn').on('click', function () {
    showFlashSample(String($(this).attr('data-sample')));
  });
}
function setFlashSampleScope(scope) {
  ensureFlashSamples().then(function (loaded) {
    if (!loaded) return;
    flashSampleScope = FLASH_SAMPLES[scope] ? scope : 'bt82x';
    $('.sample-scope-btn').each(function () {
      var on = String($(this).attr('data-scope')) === flashSampleScope;
      $(this).toggleClass('active', on).attr('aria-selected', on ? 'true' : 'false');
    });
    $('#sample-scope-note').text(FLASH_SCOPE_NOTE[flashSampleScope] || '');
    renderFlashSampleTabs();
    showFlashSample(flashSampleKey);
  });
}
function syncFlashSampleScope() {
  if (!chipGeneration()) return;
  var scope = chipGroup();
  if (scope !== flashSampleScope) setFlashSampleScope(scope);
}
window.setFlashSampleScope = setFlashSampleScope;
function showFlashSample(key) {
  var set = flashSampleSet();
  var s = set[key] || set[flashSampleKey];
  if (!s) return;
  flashSampleKey = set[key] ? key : flashSampleKey;
  $('#sample-hint').text(s.hint);
  $('#sample-code').text(s.code);
  $('.tab-sub-btn').each(function () {
    $(this).toggleClass('active', $(this).attr('data-sample') === flashSampleKey);
  });
}
function copySample() {
  var $code = $('#sample-code');
  if (!$code.length) return;
  var text = $code.text() || '';
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(function () { });
  } else {
    var $t = $('<textarea>').val(text);
    $('body').append($t);
    $t.get(0).select();
    try { document.execCommand('copy'); } catch (e) { }
    $t.remove();
  }
  var $hint = $('#sample-hint');
  if ($hint.length) {
    $hint.text('📋 Copied to the clipboard.');
    setTimeout(function () { showFlashSample(flashSampleKey); }, 1200);
  }
}
/* The bundled blobs live in flash_blob/, one folder per chip family, and the
   folder name is the only thing that ties a blob to a chip. */
var BLOB_ROOT = 'flash_blob';
var BLOB_FAMILIES = [
  { key: 'bt82x', label: 'BT82X · BT820', dir: 'bt82x' },
  { key: 'BT815/6', label: 'BT815/6 · BT815 / BT816', dir: 'bt815_6-blob' },
  { key: 'BT817/8', label: 'BT817/8 · BT817 / BT818', dir: 'bt817_8-blob' },
  { key: 'BT819', label: 'BT819 · BT819', dir: 'bt819-blob' }
];
var blobScan = null;
var blobScanPromise = null;
var blobReleaseDir = '';
var blobFolderAbs = '';
function blobFamily(key) {
  for (var i = 0; i < BLOB_FAMILIES.length; i++) {
    if (BLOB_FAMILIES[i].key === key) return BLOB_FAMILIES[i];
  }
  return null;
}
/* The chip picked in the generator decides the family; the legacy programmer
   chip only stands in when no chip is picked at all. */
function blobFamilyKey() {
  if (chipGeneration()) {
    if (chipGroup() === 'bt82x') return 'bt82x';
    if (chipPart() === 'BT819') return 'BT819';
    return String($('#fp-chip').val() || 'BT815/6');
  }
  return String($('#fp-chip').val() || 'BT815/6');
}
function blobFamilyDir() {
  var fam = blobFamily(blobFamilyKey()) || BLOB_FAMILIES[1];
  return fam.dir;
}
function blobScanFiles() {
  return (blobScan && blobScan.files) || [];
}
function blobScanIn(dir) {
  return blobScanFiles().filter(function (f) { return f.folder === dir; });
}
function blobScanLoad() {
  if (blobScanPromise) return blobScanPromise;
  if (typeof API_EAB_listExtAssets !== 'function') return Promise.reject(new Error('no host scan'));
  blobScanPromise = API_EAB_listExtAssets({ path: BLOB_ROOT }).then(function (resp) {
    if (!resp || !resp.ok) throw new Error((resp && resp.error) || 'list failed');
    var files = (resp.files || []).map(function (rel) {
      var at = String(rel).lastIndexOf('/');
      return { folder: at < 0 ? '' : rel.slice(0, at), name: at < 0 ? rel : rel.slice(at + 1), rel: rel };
    });
    blobScan = { files: files };
    return blobScan;
  }).catch(function (err) {
    blobScanPromise = null;
    throw err;
  });
  return blobScanPromise;
}
/* The generator runs the CLI from the app folder, not the extension folder, so a
   scanned blob is handed over as an absolute path: reading its README tells the
   host's absolute folder once per chip folder. */
var blobAbsDirs = {};
function blobAbsDir(dir) {
  if (blobAbsDirs[dir] !== undefined) return Promise.resolve(blobAbsDirs[dir]);
  var probe = blobReadmeName(dir) || (blobScanIn(dir)[0] || {}).name;
  if (!probe) { blobAbsDirs[dir] = ''; return Promise.resolve(''); }
  return API_EAB_readExtFile({ path: BLOB_ROOT + '/' + dir + '/' + probe }).then(function (resp) {
    var abs = (resp && resp.ok && resp.path) ? String(resp.path).replace(/[\\/][^\\/]+$/, '') : '';
    blobAbsDirs[dir] = abs;
    return abs;
  }).catch(function () { blobAbsDirs[dir] = ''; return ''; });
}
function blobPathOf(dir, name) {
  var abs = blobAbsDirs[dir];
  if (abs) return abs + '\\' + name;
  return BLOB_ROOT + '/' + dir + '/' + name;
}
/* The generator's Blob File list: every scanned blob, the selected chip's
   folder first, plus whatever the user browsed to on the PC. A chip change
   forces the chip's default blob, so the image never keeps another chip's. */
function renderBlobChoices(force) {
  var $sel = $('#blob-path');
  if (!$sel.length) return Promise.resolve();
  var dir = blobFamilyDir();
  var dirs = {};
  blobScanFiles().forEach(function (f) { if (f.folder) dirs[f.folder] = 1; });
  var resolve = Object.keys(dirs).map(blobAbsDir);
  return Promise.all(resolve).then(function () {
    var current = String($sel.val() || '');
    var files = blobScanFiles().filter(function (f) { return /\.blob$/i.test(f.name); })
      .slice().sort(function (a, b) {
        var fa = a.folder === dir ? 0 : 1, fb = b.folder === dir ? 0 : 1;
        return fa - fb || a.rel.localeCompare(b.rel);
      });
    var html = '<option value="">(none - no blob in the image)</option>';
    files.forEach(function (f) {
      var path = blobPathOf(f.folder, f.name);
      var label = f.folder ? f.folder + '/' + f.name : f.name;
      html += '<option value="' + escAttr(path) + '">' + escAttr(label) + '</option>';
    });
    $sel.html(html);
    if (current && !files.some(function (f) { return blobPathOf(f.folder, f.name) === current; })) {
      $sel.append('<option value="' + escAttr(current) + '">' + escAttr(current) + '</option>');
    }
    /* A blob from another chip folder is replaced by this chip's default; a path
       the user browsed to on the PC is not in the scan and stays. */
    var mine = files.filter(function (f) { return f.folder === dir; })
      .map(function (f) { return blobPathOf(f.folder, f.name); });
    var scanned = files.some(function (f) { return blobPathOf(f.folder, f.name) === current; });
    /* Nothing scanned (no flash_blob/ next to the extension) leaves the box as
       it was, so a browsed path is never dropped. */
    var keep = !files.length || (!force && (mine.indexOf(current) >= 0 || (!scanned && current)));
    $sel.val(keep ? current : blobDefaultFor(dir));
  });
}
function blobDefaultFor(dir) {
  var files = blobScanIn(dir).filter(function (f) { return /\.blob$/i.test(f.name); });
  if (!files.length) return '';
  var def = files.filter(function (f) { return /^default/i.test(f.name); })[0];
  return blobPathOf(dir, (def || files[0]).name);
}
function syncBlobChoices(force) {
  var ready = blobScan ? Promise.resolve(blobScan) : blobScanLoad().catch(function () { return null; });
  return ready.then(function () { return renderBlobChoices(force); });
}
function onBlobReleaseChip() {
  var key = String($('#blob-release-chip').val() || '');
  var fam = blobFamily(key);
  if (!fam) return;
  var $name = $('#chip-name');
  if (fam.key === 'bt82x') {
    if ($name.length) $name.val('BT820');
  } else if ($name.length) {
    $name.val(fam.key === 'BT819' ? 'BT819' : (fam.key === 'BT817/8' ? 'BT817' : 'BT815'));
  }
  window.onChipPick('part');
}
function syncBlobReleaseChip() {
  var $sel = $('#blob-release-chip');
  if (!$sel.length) return;
  if (!$sel.find('option').length) {
    $sel.html(BLOB_FAMILIES.map(function (f) {
      return '<option value="' + escAttr(f.key) + '">' + escAttr(f.label) + '</option>';
    }).join(''));
  }
  $sel.val(blobFamilyKey());
}
function textFromDataUrl(dataUrl) {
  var raw = String(dataUrl || '');
  var at = raw.indexOf('base64,');
  if (at < 0) return raw;
  var bin = atob(raw.slice(at + 7));
  var bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}
function renderBlobFiles(files) {
  var $box = $('#blob-files');
  if (!$box.length) return;
  var names = (files || []).filter(function (name) { return /\.blob$/i.test(name); });
  if (!names.length) {
    $box.html('<span class="blob-files-empty">No .blob files in this folder yet - browse to one on the Generator tab, or drop the vendor blobs in here.</span>');
    return;
  }
  $box.html(names.map(function (name) {
    return '<span class="blob-file">💾 ' + escAttr(name) + '</span>';
  }).join(''));
}
/* The release notes are what the vendor README says, unchanged: the scan tells
   which file in the folder is the README (README or README.txt). */
function blobReadmeName(dir) {
  var hit = blobScanIn(dir).filter(function (f) {
    return /^README(\.[A-Za-z0-9]+)?$/i.test(f.name);
  })[0];
  return hit ? hit.name : '';
}
function syncBlobRelease() {
  syncBlobReleaseChip();
  var dir = blobFamilyDir();
  var folder = BLOB_ROOT + '/' + dir;
  if (!blobReleaseDir && !$('#tab-blobrelease').hasClass('active')) return;
  if (folder === blobReleaseDir) return;
  blobReleaseDir = folder;
  blobFolderAbs = '';
  $('#blob-folder-line').text('Bundled folder: ' + folder);
  $('#blob-files').empty();
  $('#blob-notes').text('Loading release notes…');
  var ready = blobScan ? Promise.resolve(blobScan) : blobScanLoad().catch(function () { return null; });
  ready.then(function () {
    if (blobReleaseDir !== folder) return null;
    renderBlobFiles(blobScanIn(dir).map(function (f) { return f.name; }));
    var readme = blobReadmeName(dir);
    if (!readme) throw new Error('no README in ' + folder);
    return API_EAB_readExtFile({ path: folder + '/' + readme });
  }).then(function (resp) {
    if (!resp || blobReleaseDir !== folder) return null;
    if (!resp.ok) throw new Error(resp.error || 'read failed');
    blobFolderAbs = String(resp.path || '').replace(/[\\/][^\\/]+$/, '');
    $('#blob-folder-line').text('Bundled folder: ' + (blobFolderAbs || folder));
    return textFromDataUrl(resp.data);
  }).then(function (text) {
    if (text == null || blobReleaseDir !== folder) return;
    var notes = String(text).replace(/\r\n/g, '\n').trim();
    $('#blob-notes').text(notes || 'No release notes bundled for this chip group.');
  }).catch(function (err) {
    if (blobReleaseDir !== folder) return;
    $('#blob-notes').text('No release notes bundled for this chip group.\n' + String((err && err.message) || err));
  });
}
window.openBlobFolder = function () {
  if (!blobFolderAbs) { showError('The bundled blob folder could not be resolved.'); return; }
  API_EAB_openOutputLocation({ path: blobFolderAbs }).then(function (resp) {
    if (!resp || !resp.ok) showError((resp && resp.error) || 'Could not open the blob folder.');
  }).catch(function (err) {
    showError(String((err && err.message) || err));
  });
};
/* Scan asks the tool itself which EVE is on the wire, so it never reads the chip
   picker. The BT82X tool has no --chip switch; the legacy tool takes BT815/6 or
   BT817/8, so the chip families are tried in that order. */
const SCAN_STEPS = [
  /* The legacy tool is asked first: it is the only one that names the board
     ("Detected EVE Chip: BT817"), while the BT82X tool answers for any EVE board
     with just "Found device:", which would mislabel a BT817 as BT82X. */
  { gen: 'bt81x', prog: 'BT815/6' },
  { gen: 'bt81x', prog: 'BT817/8' },
  { gen: 'bt82x', prog: '' }
];
function scanArgs(module, step) {
  const args = ['--detect', 'safe'];
  if (module && (module !== 'Pico' || picoHasBridgeModule(module))) args.push('--module', module);
  const freq = devFreq(module);
  if (freq) args.push('--frequency', String(freq));
  if (step && step.prog) args.push('--chip', step.prog);
  return args;
}

/* The vendor tool targets one adapter per module and takes no device selector,
   so the list holds the programmers this extension can actually drive. The
   selected rows name the target the flash actions run against. */
const FP_DEVICES = [
  { id: 'FT4222', name: 'FT4222', note: 'USB-SPI bridge · ftd2xx' },
  { id: 'MPSSE', name: 'MPSSE', note: 'LibMPSSE adapter' },
  { id: 'Pico', name: 'Raspberry Pi Pico', note: 'RP2040 USB bridge · GP2 SCK, GP3 MOSI, GP4 MISO, GP5 CS#', manual: true, mcu: true }
];
const deviceStatus = {};
const deviceInfo = {};
const selectedDevices = new Set();
/* Connection ▸ Options: one SPI clock for the FT4222 / MPSSE adapters (the
   Pico writes over USB and takes none) and the flash type the scan read, which
   only a BT82X board reports. */
const DEFAULT_FREQ = '12';
function picoHasBridgeModule(id) {
  return id === 'Pico' && !!(deviceInfo.Pico && deviceInfo.Pico.mcuOnline);
}
function isSpiModule(id) {
  return id === 'FT4222' || id === 'MPSSE' || picoHasBridgeModule(id);
}
function fpClockValue() {
  const t = targetDevice();
  const devSpi = t && deviceInfo[t.id] && deviceInfo[t.id].spiMhz;
  if (devSpi) return String(devSpi);
  if (picoAdv && picoAdv.mcu && picoAdv.mcu.spi_mhz) return String(picoAdv.mcu.spi_mhz);
  return DEFAULT_FREQ;
}
function devFreq(id) {
  if (!isSpiModule(id)) return '';
  const devSpi = deviceInfo[id] && deviceInfo[id].spiMhz;
  return String(devSpi || (picoAdv && picoAdv.mcu && picoAdv.mcu.spi_mhz) || DEFAULT_FREQ);
}
function selectedSpiDevice() {
  let out = '';
  selectedDevices.forEach(function (id) { if (!out && isSpiModule(id)) out = id; });
  return out;
}
function syncConnOptions() {
  // Per-device SPI clock rate and Flash chip type live inside each device's Advanced panel.
}
/* What the scan learned about each connected board: the tool family, the legacy
   --chip value and the EVE part the tool reported. The programmer and diagnostic
   tabs run against this, never against the generator's chip card. */
function infoFor(id) {
  if (deviceInfo[id]) return deviceInfo[id];
  // the Pico has no probe: it flashes the image built for the generator's chip
  if (id === 'Pico') return { gen: chipGeneration() || 'bt82x', prog: '', part: 'Pico' };
  return {};
}
function targetDevice() {
  let out = null;
  selectedDevices.forEach(function (id) {
    const info = infoFor(id);
    if (!out && info.gen) out = { id: id, info: info };
  });
  return out;
}
function targetGen() {
  const t = targetDevice();
  return t ? t.info.gen : '';
}
/* True when any selected device belongs to the option's EVE family. */
function anyDeviceFamily(family) {
  let ok = false;
  selectedDevices.forEach(function (id) {
    const gen = infoFor(id).gen;
    if (!gen) return;
    if (family === 'bt82x' ? gen === 'bt82x' : gen !== 'bt82x') ok = true;
  });
  return ok;
}
function genInFamily(gen, family) {
  if (!gen) return false;
  return family === 'bt82x' ? gen === 'bt82x' : gen !== 'bt82x';
}
function targetProgChip() {
  const t = targetDevice();
  return t ? (t.info.prog || '') : '';
}
function deviceStatusText(state, selected) {
  if (state === 'checking') return 'Checking…';
  if (selected) return 'Selected';
  if (state === 'connected') return 'Connected';
  return 'Not connected';
}
function deviceName(id) {
  const info = deviceInfo[id];
  const dev = FP_DEVICES.find(d => d.id === id);
  if (info && info.board) return info.board;
  return dev ? dev.name : id;
}
function formatEabDateTime(d) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = n => (n < 10 ? '0' + n : String(n));
  return d.getFullYear() + '/' + months[d.getMonth()] + '/' + pad(d.getDate()) + ' ' +
    pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
function isDetected(id) {
  const state = deviceStatus[id] || '';
  const info = deviceInfo[id];
  return state === 'connected' || state === 'checking' || !!(info && (info.mcuOnline || info.bootsel || info.part));
}
const EVE_DISPLAY_PRESETS = {
  qvga_320x240_56: { label: 'QVGA 320x240 56Hz', eve_mhz: 48, width: 320, height: 240, refresh: 56, hcycle: 408, hoffset: 70, hsync0: 0, hsync1: 10, vcycle: 263, voffset: 13, vsync0: 0, vsync1: 2, pclk: 8, pclk_pol: 0, pclk_freq: 0, swizzle: 2, cspread: 1, dither: 1 },
  wqvga_480x272_60: { label: 'WQVGA 480x272 60Hz', eve_mhz: 48, width: 480, height: 272, refresh: 60, hcycle: 548, hoffset: 43, hsync0: 0, hsync1: 41, vcycle: 292, voffset: 12, vsync0: 0, vsync1: 10, pclk: 5, pclk_pol: 1, pclk_freq: 0, swizzle: 0, cspread: 1, dither: 1 },
  wqvga_480x272_60_bt817: { label: 'WQVGA 480x272 60Hz (BT817+)', eve_mhz: 72, width: 480, height: 272, refresh: 60, hcycle: 548, hoffset: 43, hsync0: 0, hsync1: 41, vcycle: 292, voffset: 12, vsync0: 0, vsync1: 10, pclk: 1, pclk_pol: 1, pclk_freq: 0x885, swizzle: 0, cspread: 1, dither: 1 },
  wvga_800x480_74: { label: 'WVGA 800x480 74Hz', eve_mhz: 72, width: 800, height: 480, refresh: 74, hcycle: 928, hoffset: 88, hsync0: 0, hsync1: 48, vcycle: 525, voffset: 32, vsync0: 0, vsync1: 3, pclk: 2, pclk_pol: 1, pclk_freq: 0, swizzle: 0, cspread: 1, dither: 1 },
  wsvga_1024x600_59: { label: 'WSVGA 1024x600 59Hz', eve_mhz: 72, width: 1024, height: 600, refresh: 59, hcycle: 1344, hoffset: 160, hsync0: 0, hsync1: 100, vcycle: 635, voffset: 23, vsync0: 0, vsync1: 10, pclk: 1, pclk_pol: 1, pclk_freq: 0xD12, swizzle: 0, cspread: 0, dither: 1 },
  hdtv_1280x720_58: { label: 'HDTV 1280x720 58Hz', eve_mhz: 72, width: 1280, height: 720, refresh: 58, hcycle: 1650, hoffset: 260, hsync0: 0, hsync1: 40, vcycle: 750, voffset: 25, vsync0: 0, vsync1: 5, pclk: 1, pclk_pol: 0, pclk_freq: 0, swizzle: 0, cspread: 0, dither: 0 },
  wxga_1280x800_57: { label: 'WXGA 1280x800 57Hz', eve_mhz: 72, width: 1280, height: 800, refresh: 57, hcycle: 1411, hoffset: 120, hsync0: 0, hsync1: 100, vcycle: 815, voffset: 14, vsync0: 0, vsync1: 10, pclk: 1, pclk_pol: 0, pclk_freq: 0x8B1, swizzle: 0, cspread: 0, dither: 0 },
  fhd_1920x1080_60: { label: 'FHD 1920x1080 60Hz (BT820)', eve_mhz: 72, width: 1920, height: 1080, refresh: 60, hcycle: 2240, hoffset: 48, hsync0: 0, hsync1: 32, vcycle: 1115, voffset: 10, vsync0: 0, vsync1: 3, pclk: 1, pclk_pol: 1, pclk_freq: 0, swizzle: 0, cspread: 0, dither: 0 },
  wuxga_1920x1200_60: { label: 'WUXGA 1920x1200 60Hz (BT820)', eve_mhz: 72, width: 1920, height: 1200, refresh: 60, hcycle: 2100, hoffset: 80, hsync0: 64, hsync1: 74, vcycle: 1245, voffset: 25, vsync0: 20, vsync1: 23, pclk: 4, pclk_pol: 0, pclk_freq: 0, swizzle: 0, cspread: 0, dither: 0 },
  hvga_320x480_60: { label: 'HVGA 320x480 60Hz (Portrait)', eve_mhz: 48, width: 320, height: 480, refresh: 60, hcycle: 344, hoffset: 18, hsync0: 0, hsync1: 6, vcycle: 504, voffset: 18, vsync0: 0, vsync1: 6, pclk: 5, pclk_pol: 1, pclk_freq: 0, swizzle: 0, cspread: 0, dither: 1 },
};
let fpEvePresetKey = 'wvga_800x480_74';
function evePresetOptionsHtml() {
  return Object.keys(EVE_DISPLAY_PRESETS).map(function (k) {
    return '<option value="' + k + '"' + (k === fpEvePresetKey ? ' selected' : '') + '>' + EVE_DISPLAY_PRESETS[k].label + '</option>';
  }).join('');
}
const MCU_WIRING_PRESETS = {
  mm2040_spi0: { label: 'MM2040 (SPI0)', sck: 2, mosi: 3, miso: 4, cs: 5, pd: -1 },
  mm2040_spi1: { label: 'MM2040 (SPI1)', sck: 10, mosi: 11, miso: 12, cs: 13, pd: 17 },
  pd100_spi0: { label: 'PD100 (SPI0)', sck: 2, mosi: 3, miso: 4, cs: 14, pd: 7 },
};
const picoAdv = {
  open: false,
  openMap: {},
  eve: {
    eve_mhz: 72, width: 800, height: 480, refresh: 60,
    pclk: 1, pclk_pol: 1, pclk_freq: 0,
    hcycle: 928, hoffset: 88, hsync0: 0, hsync1: 48,
    vcycle: 525, voffset: 32, vsync0: 0, vsync1: 3,
    swizzle: 0, cspread: 0, dither: 0, brightness: 128,
  },
  mcu: { sys_mhz: 125, spi_mhz: 12, sck: 2, mosi: 3, miso: 4, cs: 5, pd: -1 },
};
function advFieldHtml(scope, key, label, val, min, max) {
  return '<div class="dev-adv-field">' +
    '<label for="pico-adv-' + scope + '-' + key + '">' + label + '</label>' +
    '<input id="pico-adv-' + scope + '-' + key + '" class="form-control" type="number"' +
    ' data-adv-scope="' + scope + '" data-adv-key="' + key + '" value="' + val + '"' +
    (min !== undefined ? ' min="' + min + '"' : '') +
    (max !== undefined ? ' max="' + max + '"' : '') + '>' +
    '</div>';
}
function mcuPanelHtml(dev, info, checking) {
  if (!dev) return '';
  const isPico = !!dev.mcu;
  const state = deviceStatus[dev.id] || '';
  const connected = state === 'connected';
  const mcuOn = isPico ? !!(info && info.mcuOnline) : (connected || !!(info && (info.hostOnline || info.part)));
  const bootsel = isPico && !!(info && info.bootsel);
  const rpPresent = isPico && !checking && (mcuOn || bootsel);
  const fw = (info && info.fw) ? info.fw : '';
  const hostLabel = isPico ? 'MCU Bridge' : 'EVE Host';
  const mcuText = isPico
    ? (mcuOn ? 'RP2040 online, Firmware version ' + (fw || 'unknown')
      : (bootsel ? 'RP2040 in BOOTSEL (RPI-RP2)' : 'RP2040 offline'))
    : (mcuOn
      ? (dev.name + ' online' + (devFreq(dev.id) ? ' · ' + devFreq(dev.id) + ' MHz SPI' : ''))
      : (checking ? ('Checking ' + dev.name + '…') : (dev.name + ' offline')));
  const mcuCls = mcuOn ? 'is-on' : (bootsel ? '' : 'is-off');
  const eveOn = isPico ? !!(info && info.eveConnected) : (connected && !!(info && info.part));
  const eveChip = (info && (info.eveChip || info.part)) ? (info.eveChip || info.part) : '';
  const eveErr = (!eveOn && info && info.eveError) ? info.eveError : '';
  const flashMb = (info && info.flashSize)
    ? (info.flashSize >= 1048576 ? Math.round(info.flashSize / 1048576) : info.flashSize)
    : 0;
  const eveText = eveOn && eveChip
    ? ('EVE chip ' + eveChip + (flashMb ? ' · ' + flashMb + ' MB Flash' : '') + ' online')
    : 'EVE is not connected';
  const eveCls = eveOn ? 'is-on' : 'is-off';
  const hostActions = isPico
    ? ('<button class="btn btn-secondary" type="button" data-mcu-act="load-fw"' +
      (rpPresent ? '' : ' disabled') +
      ' title="' + (rpPresent ? 'Load bridge firmware onto RP2040' : 'Connect RP2040 first') + '">Load firmware</button>' +
      '<button class="btn btn-secondary" type="button" data-mcu-act="reload-fw"' +
      (rpPresent ? '' : ' disabled') +
      ' title="' + (rpPresent ? 'Reboot RP2040 into BOOTSEL and reload the bridge firmware' : 'Connect RP2040 first') + '">Reload firmware</button>')
    : ('<button class="btn btn-secondary" type="button" data-dev-act="detect"' +
      (checking ? ' disabled' : '') +
      ' title="Detect and connect ' + dev.name + ' host">Detect host</button>');
  const advOpen = !!(picoAdv.openMap && picoAdv.openMap[dev.id]);
  return '<div class="dev-mcu-panel">' +
    '<div class="dev-subrow">' +
    '<div class="dev-sub-info">' +
    '<span class="dev-sub-label">' + hostLabel + '</span>' +
    '<span class="dev-sub-status ' + mcuCls + '">' + mcuText + '</span>' +
    '</div>' +
    '<div class="dev-sub-actions">' + hostActions + '</div>' +
    '</div>' +
    '<div class="dev-subrow">' +
    '<div class="dev-sub-info">' +
    '<span class="dev-sub-label">EVE Chip</span>' +
    '<span class="dev-sub-status ' + eveCls + '">' + eveText + '</span>' +
    (eveErr ? '<span class="dev-sub-err" title="' + escAttr(eveErr) + '">' + escAttr(eveErr) + '</span>' : '') +
    '</div>' +
    '<div class="dev-sub-actions">' +
    '<button class="btn btn-secondary" type="button" data-mcu-act="eve-connect"' +
    ((!mcuOn || eveOn) ? ' disabled' : '') +
    ' title="' + (eveOn ? 'EVE chip is already online' : (!mcuOn ? 'Connect EVE host first' : 'Connect and boot the EVE chip over SPI')) + '">EVE connect</button>' +
    '<button class="btn btn-secondary" type="button" data-mcu-act="eve-reset"' +
    (eveOn ? '' : ' disabled') +
    ' title="' + (eveOn ? 'Reset the EVE chip over SPI' : 'Connect EVE first') + '">EVE reset</button>' +
    '<button class="btn btn-secondary" type="button" data-mcu-act="eve-init"' +
    (eveOn ? '' : ' disabled') +
    ' title="' + (eveOn ? 'Display Welcome to EAB with current PC date/time on EVE LCD' : 'Connect EVE first') + '">EVE init</button>' +
    '</div>' +
    '</div>' +
    '<div class="dev-advanced' + (advOpen ? ' is-open' : '') + '">' +
      '<div class="dev-advanced-toggle" role="button" tabindex="0" aria-expanded="' + (advOpen ? 'true' : 'false') + '">Advanced (EVE &amp; ' + (isPico ? 'MCU' : 'Host') + ')</div>' +
      '<div class="dev-adv-body">' +
        '<div class="dev-adv-group">' +
          '<div class="dev-adv-head">' +
            '<span class="dev-sub-label">EVE LCD &amp; Clock</span>' +
            '<div class="dev-sub-actions">' +
              '<select class="form-control" data-eve-preset title="Select display timing preset" style="width:auto;min-width:170px;height:28px;padding:2px 6px;font-size:12px;">' + evePresetOptionsHtml() + '</select>' +
              '<button class="btn btn-secondary" type="button" data-mcu-act="eve-read"' + (eveOn ? '' : ' disabled') + '>Read EVE</button>' +
              '<button class="btn btn-secondary" type="button" data-mcu-act="eve-apply"' + ((mcuOn || !isPico) ? '' : ' disabled') + '>Apply EVE</button>' +
            '</div>' +
          '</div>' +
          '<div id="fp-adv-eve-status" role="status" aria-live="polite" style="display:none;margin:4px 0 8px;font-size:12px;padding:4px 8px;border-radius:4px;"></div>' +
          '<div class="dev-adv-grid">' +
            advFieldHtml('eve', 'eve_mhz', 'Sys Clk (MHz)', picoAdv.eve.eve_mhz, 24, 84) +
            advFieldHtml('eve', 'width', 'Width', picoAdv.eve.width, 16, 2047) +
            advFieldHtml('eve', 'height', 'Height', picoAdv.eve.height, 16, 2047) +
            advFieldHtml('eve', 'refresh', 'Refresh (Hz)', picoAdv.eve.refresh, 1, 240) +
            advFieldHtml('eve', 'pclk', 'PCLK', picoAdv.eve.pclk, 0, 255) +
            advFieldHtml('eve', 'pclk_pol', 'PCLK Pol', picoAdv.eve.pclk_pol, 0, 1) +
            advFieldHtml('eve', 'pclk_freq', 'PCLK Freq', picoAdv.eve.pclk_freq, 0, 65535) +
            advFieldHtml('eve', 'hcycle', 'HCycle', picoAdv.eve.hcycle, 0, 4095) +
            advFieldHtml('eve', 'hoffset', 'HOffset', picoAdv.eve.hoffset, 0, 4095) +
            advFieldHtml('eve', 'hsync0', 'HSync0', picoAdv.eve.hsync0, 0, 4095) +
            advFieldHtml('eve', 'hsync1', 'HSync1', picoAdv.eve.hsync1, 0, 4095) +
            advFieldHtml('eve', 'vcycle', 'VCycle', picoAdv.eve.vcycle, 0, 4095) +
            advFieldHtml('eve', 'voffset', 'VOffset', picoAdv.eve.voffset, 0, 4095) +
            advFieldHtml('eve', 'vsync0', 'VSync0', picoAdv.eve.vsync0, 0, 4095) +
            advFieldHtml('eve', 'vsync1', 'VSync1', picoAdv.eve.vsync1, 0, 4095) +
            advFieldHtml('eve', 'swizzle', 'Swizzle', picoAdv.eve.swizzle, 0, 15) +
            advFieldHtml('eve', 'cspread', 'CSpread', picoAdv.eve.cspread, 0, 1) +
            advFieldHtml('eve', 'dither', 'Dither', picoAdv.eve.dither, 0, 1) +
            advFieldHtml('eve', 'brightness', 'Brightness', picoAdv.eve.brightness, 0, 128) +
            '<div class="dev-adv-field">' +
              '<label>Flash chip type</label>' +
              '<select class="form-control" data-dev-flash-type' + ((info && info.gen === 'bt82x') ? '' : ' disabled') + ' title="Read from the BT82X board by Scan; NAND parts need the NAND Flash Extension">' +
                '<option value=""' + (!(info && info.flashType) ? ' selected' : '') + '>Scan to read</option>' +
                '<option value="NOR"' + (info && info.flashType === 'NOR' ? ' selected' : '') + '>NOR</option>' +
                '<option value="NAND"' + (info && info.flashType === 'NAND' ? ' selected' : '') + '>NAND</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="dev-adv-group">' +
          '<div class="dev-adv-head">' +
            '<span class="dev-sub-label">' + (isPico ? 'MCU Clock &amp; Wiring (GP)' : 'Host SPI Clock') + '</span>' +
            '<div class="dev-sub-actions">' +
              (isPico ? '<button class="btn btn-secondary" type="button" data-mcu-act="mcu-preset" title="Choose a board wiring preset (MM2040 / PD100)">Preset…</button>' : '') +
              '<button class="btn btn-secondary" type="button" data-mcu-act="mcu-apply"' + ((mcuOn || !isPico) ? '' : ' disabled') + '>' + (isPico ? 'Apply MCU' : 'Apply SPI') + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="dev-adv-grid">' +
            advFieldHtml('mcu', 'spi_mhz', 'SPI Clk (MHz)', (info && info.spiMhz) || picoAdv.mcu.spi_mhz, 1, 30) +
            (isPico ? (
              advFieldHtml('mcu', 'sys_mhz', 'Sys Clk (MHz)', picoAdv.mcu.sys_mhz, 48, 250) +
              advFieldHtml('mcu', 'sck', 'SCK (GP)', picoAdv.mcu.sck, 0, 28) +
              advFieldHtml('mcu', 'mosi', 'MOSI (GP)', picoAdv.mcu.mosi, 0, 28) +
              advFieldHtml('mcu', 'miso', 'MISO (GP)', picoAdv.mcu.miso, 0, 28) +
              advFieldHtml('mcu', 'cs', 'CS# (GP)', picoAdv.mcu.cs, 0, 28) +
              advFieldHtml('mcu', 'pd', 'PD# (-1=Off)', picoAdv.mcu.pd, -1, 28)
            ) : '') +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '</div>';
}
function deviceRowHtml(id) {
  const dev = FP_DEVICES.find(d => d.id === id);
  if (!dev) return '';
  const state = deviceStatus[id] || '';
  const selected = selectedDevices.has(id);
  const connected = state === 'connected';
  const info = deviceInfo[id];
  const mcuOn = !!(info && info.mcuOnline);
  const cls = ['dev-row', (connected || mcuOn) ? 'is-on' : '', selected ? 'is-selected' : ''].filter(Boolean).join(' ');
  const sub = connected && info && info.part
    ? info.part + (info.flashType ? ' · ' + info.flashType : '')
    : (mcuOn && info.port ? info.port + (info.fw ? ' · FW ' + info.fw : '') : deviceStatusText(state, selected));
  return '<div class="' + cls + '" data-device="' + id + '">' +
    '<div class="dev-main" title="' + dev.note + '">' +
    '<div class="dev-name">' + deviceName(id) + '</div>' +
    '<div class="dev-status' + (state === 'checking' ? ' is-busy' : '') + '">' +
    '<span class="dev-dot" aria-hidden="true"></span>' + sub +
    (dev.manual ? '' : '<span class="dev-host">' + dev.name + '</span>') +
    '</div>' +
    '</div>' +
    '<div class="dev-actions">' +
    '<button class="btn btn-secondary dev-connect" type="button" data-dev-act="connect"' +
    (connected || state === 'checking' ? ' disabled' : '') + ' title="' +
    (connected ? 'Already connected - press Reset to probe it again'
      : dev.manual ? 'Open the BOOTSEL guide and look for the Pico USB drive'
        : 'Probe this programmer for a board') +
    '">Connect</button>' +
    '<button class="btn btn-secondary" type="button" data-dev-act="disconnect"' +
    (connected ? '' : ' disabled') + ' title="' +
    (connected ? 'Clear this device and stop using it' : 'Connect the device first') +
    '">Disconnect</button>' +
    '<button class="btn btn-secondary" type="button" data-dev-act="reset"' +
    (connected ? '' : ' disabled') + ' title="' +
    (connected ? 'Clear the cached state and probe again' : 'Connect the device first') +
    '">Reset</button>' +
    '<button class="btn btn-secondary dev-select" type="button" data-dev-act="select" aria-pressed="' + (selected ? 'true' : 'false') +
    '"' + (connected ? '' : ' disabled') +
    ' title="' + (connected ? 'Use this device for detect, program, update and the other actions' : 'Connect the device first') +
    '">' + (selected ? 'Selected' : 'Select') + '</button>' +
    '</div>' +
    mcuPanelHtml(dev, info, state === 'checking') +
    '</div>';
}
function syncDevices() {
  const $detected = $('#dev-detected');
  const $supported = $('#dev-supported');
  if (!$detected.length || !$supported.length) return;
  const pico = picoSelected();
  $('#pico-hint').toggleClass('hidden', !pico || picoHasBridgeModule('Pico'));
  if (pico) {
    const target = runTarget(infoFor('Pico'));
    $('#pico-chip').text(target.part || target.gen.toUpperCase());
  }
  const found = FP_DEVICES.map(d => d.id).filter(isDetected);
  // A row that is no longer detected keeps its old element for one animation so
  // an unplug reads as "this one went away" instead of the list jumping.
  const leaving = [];
  $detected.children('.dev-row').each(function () {
    const id = String($(this).attr('data-device') || '');
    if (id && found.indexOf(id) < 0 && !$(this).hasClass('is-leaving')) {
      leaving.push({ id: id, el: this });
    }
  });
  paintDeviceLists(found, leaving);
}
/* A row that is still fading out counts as "something is there", so the empty
   hint does not flash underneath it; once it is removed the hint appears. */
function syncDevEmpty() {
  const $detected = $('#dev-detected');
  if (!$detected.length) return;
  $('#dev-empty').toggleClass('hidden', $detected.children('.dev-row').length > 0);
}
function paintDeviceLists(found, leaving) {
  const $detected = $('#dev-detected');
  const $supported = $('#dev-supported');
  if (!$detected.length || !$supported.length) return;
  $detected.html(found.map(deviceRowHtml).join(''));
  (leaving || []).forEach(function (row) {
    const $row = $(row.el).addClass('is-leaving');
    $detected.append($row);
    setTimeout(function () {
      $row.remove();
      syncDevEmpty();
    }, 600);
  });
  $supported.html(FP_DEVICES.map(d => deviceRowHtml(d.id)).join(''));
  syncDevEmpty();
  $('#dev-detected-count').text(found.length ? '(' + found.length + ')' : '');
  saveDeviceCache();
  syncTabAvailability();
  syncConnOptions();
}
window.syncDevices = syncDevices;
/* Hotplug notification: a short toast in the corner, so a plug or unplug is
   announced even while the Log card is collapsed. */
const DEV_TOAST_MS = 6000;
const DEV_TOAST_ICON = { on: '🔌', off: '⏏', info: 'ℹ' };
/* Fills a toast that is already on screen - a plug shows "looking for an EVE
   device" at once and the same card turns into the result a few seconds later,
   so one hotplug never leaves two cards behind. */
function paintDeviceToast($toast, kind, title, text) {
  $toast.removeClass('is-on is-off is-info').addClass('is-' + kind)
    .find('.dev-toast-icon').text(DEV_TOAST_ICON[kind] || DEV_TOAST_ICON.info).end()
    .find('.dev-toast-title').text(title).end()
    .find('.dev-toast-text').text(text || '');
  return $toast;
}
function deviceToast(kind, title, text) {
  const $wrap = $('#dev-toast-wrap');
  if (!$wrap.length) return $();
  const $toast = paintDeviceToast($('<div>').addClass('dev-toast')
    .append($('<span>').addClass('dev-toast-icon'))
    .append($('<div>').addClass('dev-toast-body')
      .append($('<div>').addClass('dev-toast-title'))
      .append($('<div>').addClass('dev-toast-text'))), kind, title, text);
  $wrap.append($toast);
  // keep the stack short: the oldest toast leaves first
  const $all = $wrap.children('.dev-toast');
  if ($all.length > 3) $all.slice(0, $all.length - 3).remove();
  clearTimeout($toast.get(0).devToastTimer);
  const leave = function () {
    $toast.addClass('is-out');
    setTimeout(function () { $toast.remove(); }, 320);
  };
  $toast.get(0).devToastTimer = setTimeout(leave, DEV_TOAST_MS);
  $toast.on('click', leave);
  return $toast;
}
/* Repaints a toast already on screen; a no-op when it has closed itself. */
function updateDeviceToast($toast, kind, title, text) {
  if (!$toast || !$toast.length || !$toast.parent().length) return deviceToast(kind, title, text);
  paintDeviceToast($toast.removeClass('is-out'), kind, title, text);
  clearTimeout($toast.get(0).devToastTimer);
  $toast.get(0).devToastTimer = setTimeout(function () {
    $toast.addClass('is-out');
    setTimeout(function () { $toast.remove(); }, 320);
  }, DEV_TOAST_MS);
  return $toast;
}
window.deviceToast = deviceToast;
/* Share scanned device state across extensions via localStorage + BroadcastChannel. */
const DEV_CACHE_KEY = 'eab.flash.devices';
const DEV_CACHE_INSTANCE = 'fu-' + Math.random().toString(36).slice(2);
let suppressDeviceBroadcast = false;
const devCacheChannel = (typeof BroadcastChannel === 'function') ? new BroadcastChannel('eab.devices') : null;
function readDeviceStore() {
  try {
    return localStorage.getItem(DEV_CACHE_KEY) || sessionStorage.getItem(DEV_CACHE_KEY) || 'null';
  } catch (e) {
    try { return sessionStorage.getItem(DEV_CACHE_KEY) || 'null'; } catch (e2) { return 'null'; }
  }
}
function saveDeviceCache() {
  if (suppressDeviceBroadcast) return;
  const stateObj = {
    source: DEV_CACHE_INSTANCE,
    status: deviceStatus,
    info: deviceInfo,
    selected: Array.from(selectedDevices),
    family: familyCache,
    clock: fpClockValue(),
  };
  const payload = JSON.stringify(stateObj);
  try { localStorage.setItem(DEV_CACHE_KEY, payload); } catch (e) { }
  try { sessionStorage.setItem(DEV_CACHE_KEY, payload); } catch (e) { }
  if (devCacheChannel) {
    try { devCacheChannel.postMessage({ source: DEV_CACHE_INSTANCE, payload: payload }); } catch (e) { }
  }
  if (typeof API_EAB_callService === 'function') {
    API_EAB_callService({ service: 'eve', method: 'setHardwareState', args: stateObj }).catch(function () { });
  }
}
function loadHardwareStateFromEve() {
  if (typeof API_EAB_callService !== 'function') return Promise.resolve(false);
  return API_EAB_callService({ service: 'eve', method: 'getHardwareState', args: {} }).then(function (r) {
    if (!r || !r.ok || !r.result || !r.result.info) return false;
    const keys = Object.keys(r.result.info || {});
    if (!keys.length) return false;
    suppressDeviceBroadcast = true;
    try {
      applySharedDevicePayload(r.result);
      syncDevices();
      syncFpRun();
      syncDiagnosticGate();
    } finally {
      suppressDeviceBroadcast = false;
    }
    return true;
  }).catch(function () { return false; });
}
function applySharedDevicePayload(raw) {
  if (!raw || !raw.info) return false;
  Object.keys(deviceStatus).forEach(k => { delete deviceStatus[k]; });
  Object.keys(deviceInfo).forEach(k => { delete deviceInfo[k]; });
  Object.keys(familyCache).forEach(k => { delete familyCache[k]; });
  selectedDevices.clear();
  Object.keys(raw.status || {}).forEach(k => { deviceStatus[k] = raw.status[k]; });
  Object.keys(raw.info || {}).forEach(k => { deviceInfo[k] = raw.info[k]; });
  Object.keys(raw.family || {}).forEach(k => { familyCache[k] = raw.family[k]; });
  (raw.selected || []).forEach(id => { if (deviceStatus[id] === 'connected') selectedDevices.add(id); });
  return Object.keys(deviceInfo).length > 0;
}
function loadDeviceCache() {
  let raw = null;
  try { raw = JSON.parse(readDeviceStore()); } catch (e) { raw = null; }
  return applySharedDevicePayload(raw);
}
function onExternalDeviceCache(payloadStr) {
  let raw = null;
  try { raw = JSON.parse(payloadStr || 'null'); } catch (e) { raw = null; }
  if (!raw || raw.source === DEV_CACHE_INSTANCE) return;
  suppressDeviceBroadcast = true;
  try {
    if (applySharedDevicePayload(raw)) {
      syncDevices();
      syncFpRun();
      syncDiagnosticGate();
    }
  } finally {
    suppressDeviceBroadcast = false;
  }
}
if (devCacheChannel) {
  devCacheChannel.onmessage = function (ev) {
    if (ev && ev.data && ev.data.source !== DEV_CACHE_INSTANCE) {
      onExternalDeviceCache(ev.data.payload);
    }
  };
}
window.addEventListener('storage', function (ev) {
  if (ev && ev.key === DEV_CACHE_KEY && ev.newValue) {
    onExternalDeviceCache(ev.newValue);
  }
});
/* The generator's chip card is a user choice, so it is kept on its own and
   restored once the picker has been built. */
const CHIP_CACHE_KEY = 'eab.flash.chip';
function saveChipCache() {
  const value = String($('#chip-one').val() || '');
  if (!value) return;
  try { sessionStorage.setItem(CHIP_CACHE_KEY, value); } catch (e) { }
}
function restoreChipCache() {
  let value = '';
  try { value = sessionStorage.getItem(CHIP_CACHE_KEY) || ''; } catch (e) { }
  if (value && $('#chip-one option[value="' + value + '"]').length) {
    $('#chip-one').val(value).trigger('change');
  }
}
function setDeviceStatus(id, state) {
  deviceStatus[id] = state;
  if (state !== 'connected') {
    selectedDevices.delete(id);
    delete deviceInfo[id];
  }
  syncDevices();
  syncFpRun();
  syncDiagnosticGate();
}
/* Runs one flash_prog command and resolves with its output; gen picks the tool
   family so a probe never depends on the chip picked in the UI. A quiet probe is
   the background watch re-checking the bus, which must not fill the log with the
   commands it tries. */
function probeCommand(args, gen, quiet) {
  const command = (gen || 'ft80x') + ' flash_prog';
  if (!quiet) log('→ ' + command + ' ' + args.join(' '));
  try {
    if (typeof API_EAB_callService !== 'function') {
      return Promise.reject(new Error('EVE service bridge (API_EAB_callService) is unavailable'));
    }
    if (args.indexOf('--pico-list') !== -1) {
      return API_EAB_callService({ service: 'eve', method: 'picoList', args: {} }).then(function (svcResp) {
        if (svcResp && svcResp.ok && svcResp.result) {
          const text = String(svcResp.result.message || '').trim();
          if (!quiet) log(text || '(no output)');
          return { ok: true, text: text };
        }
        const errText = String((svcResp && svcResp.error) || 'Pico list failed');
        if (!quiet) log(errText);
        return { ok: false, text: errText };
      });
    }
    const eveArgs = parseFlashCliToEveArgs(command, args);
    return API_EAB_callService({ service: 'eve', method: 'flash', args: eveArgs }).then(function (svcResp) {
      if (svcResp && svcResp.ok && svcResp.result) {
        const text = formatEveFlashResult(svcResp.result);
        if (!quiet) log(text || '(no output)');
        return { ok: true, text: text };
      }
      const errText = String((svcResp && svcResp.error) || 'EVE flash service failed');
      if (!quiet) log(errText);
      return { ok: false, text: errText };
    });
  } catch (err) {
    return Promise.reject(err);
  }
}
/* The vendor tools only say a board answered in words, so the strings are the
   only signal: a plain "no compatible EVE device" or a chip mismatch means this
   chip family is not the one on the wire. The legacy tool lists the adapter
   before it boots the EVE, so a failed boot still carries its "Found device"
   lines and must not be taken as an answer. The BT82X tool names no board at
   all - it answers with the flash info block. */
function scanAnswered(res) {
  const text = String((res && res.text) || '');
  if (!text) return false;
  if (/no compatible eve device/i.test(text)) return false;
  if (/chip mismatch/i.test(text)) return false;
  if (/Failed to boot up EVE chip/i.test(text)) return false;
  if (/Total EVE devices found:\s*0\b/i.test(text)) return false;
  if (!res || !res.ok) return false;
  return /(Detected EVE Chip|Found device|Total EVE devices found|Fetching basic information|Flash size)/i.test(text);
}
/* The tools report the adapter name and, in the debug lines, the EVE ChipId they
   read off the wire (BT816 → 0x30816). Both are parsed so the Detected list can
   name the board without the user picking a chip. */
var CHIP_IDS = {
  0x0810: 'FT810', 0x0811: 'FT811', 0x0812: 'FT812', 0x0813: 'FT813',
  0x0880: 'BT880', 0x0881: 'BT881', 0x0882: 'BT882', 0x0883: 'BT883',
  0x0815: 'BT815', 0x0816: 'BT816', 0x0817: 'BT817', 0x0818: 'BT818', 0x0819: 'BT819',
  0x0820: 'BT820'
};
function scanBoardName(text) {
  const match = String(text).match(/(?:Found device:\s*|Device \[\d+\]:\s*)([^(\r\n]+?) \(/i);
  return match ? match[1].trim() : '';
}
function chipPartFromId(text) {
  let part = '';
  (String(text).match(/ChipId=0x[0-9A-Fa-f]+/gi) || []).forEach(function (raw) {
    const code = parseInt(raw.replace(/^ChipId=0x/i, ''), 16) & 0xFFFF;
    part = CHIP_IDS[code] || part;
  });
  return part;
}
/* Reads the reported board as a chip-picker part without touching the picker. */
function parseChipPart(text, step) {
  let part = chipPartFromId(text);
  if (!part) {
    const match = String(text).match(/Detected EVE Chip:\s*([A-Za-z0-9\/]+)/i);
    if (match) part = match[1].toUpperCase().replace(/\/\d+$/, '');
  }
  if (!part && step) part = step.gen === 'bt82x' ? 'BT820' : (step.prog === 'BT817/8' ? 'BT817' : 'BT815');
  return part && CHIP_TABLE[part] ? part : '';
}
/* Maps the reported board onto a part in the chip picker. */
function scanApplyChip(text, step) {
  const part = parseChipPart(text, step);
  if (!part) return '';
  $('#chip-one').val('part:' + part).trigger('change');
  return part;
}
function scanInfo(hit, part) {
  return {
    gen: hit.step.gen,
    prog: hit.step.prog,
    part: part,
    flashType: hit.flashType || '',
    flashSize: parseFlashSize(hit.text),
    board: scanBoardName(hit.text),
  };
}
/* The CLI family follows the part the board reported, not the tool that
   answered: the BT82X tool also names a BT817, and that board has to be driven
   through the legacy tool with --chip BT817/8. */
function familyForPart(part) {
  const row = chipRow(part);
  return row ? { gen: row[1], prog: row[2] } : null;
}
/* The tools fall back to another host when the requested one is missing
   ("Target host FT4222 not found, trying MPSSE..."), so the interface that
   actually answered has to be read out of the log - otherwise one board shows up
   once per interface we asked for. */
function scanHost(text) {
  const body = String(text);
  const fallback = body.match(/Target host \S+ not found, trying (\w+)/i);
  if (fallback) return fallback[1].toUpperCase();
  const line = body.match(/^\s*Host:\s*([A-Za-z0-9]+)\s*$/mi);
  if (line) return line[1].toUpperCase();
  const listed = body.match(/Host:\s*\d+\s*\(([^)]+)\)/i);
  if (listed) return listed[1].toUpperCase();
  return '';
}
function hostId(text, requested, present) {
  const host = scanHost(text);
  if (host && FP_DEVICES.some(d => d.id === host)) return host;
  /* BT82X flash.exe often names no Host and may still succeed for --module MPSSE
     when only an FT4222 is plugged in (and the other way around). Prefer the
     adapter the earlier enumeration already listed. */
  if (present && present.length && present.indexOf(requested) < 0) {
    if (present.length === 1) return present[0];
    const spi = present.filter(isSpiModule);
    if (spi.length === 1) return spi[0];
  }
  return requested;
}
/* Every module the tool says it can see, so interfaces that are not there are
   not probed again in the same scan. */
function presentHosts(text) {
  const body = String(text);
  const out = [];
  const add = function (name) {
    const id = String(name || '').toUpperCase();
    if (id && FP_DEVICES.some(d => d.id === id) && out.indexOf(id) < 0) out.push(id);
  };
  (body.match(/Host:\s*\d+\s*\(([^)]+)\)/gi) || []).forEach(function (raw) {
    add((raw.match(/\(([^)]+)\)/) || [])[1]);
  });
  (body.match(/^\s*Host:\s*([A-Za-z0-9]+)\s*$/gmi) || []).forEach(function (raw) {
    add(raw.replace(/^\s*Host:\s*/i, ''));
  });
  const fallback = body.match(/Target host \S+ not found, trying (\w+)/i);
  if (fallback) add(fallback[1]);
  return out;
}
function mergePresent(present, text) {
  if (!present) return;
  presentHosts(text).forEach(function (h) {
    if (present.indexOf(h) < 0) present.push(h);
  });
}
/* Files a hit under the interface that really answered and reports it. The EVE
   family and the legacy --chip value come from the part that answered, so a
   BT817 is never driven by bt82x flash_prog. */
function applyHit(id, hit, present, opts) {
  const host = hostId(hit.text, id, present);
  // the background watch reports the board but leaves the generator's chip
  // choice alone: it is a user decision, not something a hotplug should rewrite
  const part = opts && opts.passive
    ? parseChipPart(hit.text, hit.step)
    : scanApplyChip(hit.text, hit.step);
  const fam = familyForPart(part);
  const step = fam ? { gen: fam.gen, prog: fam.prog } : hit.step;
  const known = {
    step: step,
    text: hit.text,
    flashType: step.gen === 'bt82x' ? hit.flashType : '',
  };
  deviceInfo[host] = scanInfo(known, part);
  familyCache[host] = { gen: step.gen, prog: step.prog };
  // a board that just answered is the one the user wants to drive, so it is
  // selected right away instead of waiting for a Select click
  selectedDevices.add(host);
  setDeviceStatus(host, 'connected');
  if (host !== id) {
    deviceStatus[id] = '';
    selectedDevices.delete(id);
    delete deviceInfo[id];
    syncDevices();
  }
  return { host: host, part: part, gen: step.gen, prog: step.prog };
}
/* A family that already answered on an interface is tried first next time, so a
   repeat scan costs one command instead of three. */
const familyCache = {};
function scanStepsFor(id, full) {
  const steps = full === false ? SCAN_STEPS.slice(0, 1) : SCAN_STEPS.slice();
  const known = familyCache[id];
  if (!known) return steps;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].gen === known.gen && steps[i].prog === known.prog) {
      steps.unshift(steps.splice(i, 1)[0]);
      break;
    }
  }
  return steps;
}
/* Tries each chip family on one interface and stops at the first board found.
   present (when given) collects Host: lines from every probe - including a
   legacy boot failure - so Scan can skip adapters that are not on the bus. */
function scanInterface(id, steps, present, quiet) {
  let hit = null;
  let chain = Promise.resolve();
  steps.forEach(function (step) {
    chain = chain.then(function () {
      if (hit) return null;
      // A family the board is not in exits non-zero, so a rejection here only
      // means "try the next family" - never abort the sweep.
      return probeCommand(scanArgs(id, step), step.gen, quiet).then(function (res) {
        if (res) mergePresent(present, res.text);
        if (!res || !scanAnswered(res)) return null;
        hit = { step: step, text: res.text };
        // Only a BT82X board shows a Flash Type row, so the extra --check-type
        // run is skipped everywhere else - and skipped again once the type is known.
        if (step.gen !== 'bt82x') return null;
        const known = deviceInfo[id] && deviceInfo[id].flashType;
        if (known) { hit.flashType = known; return null; }
        return probeCommand(checkTypeArgs(id, step), step.gen, quiet).then(function (type) {
          if (type) mergePresent(present, type.text);
          const match = type.text.match(/Flash type:\s*(NOR|NAND)/i);
          hit.flashType = match ? match[1].toUpperCase() : '';
        }).catch(function () { });
      }, function () { return null; });
    });
  });
  return chain.then(function () { return hit; }, function () { return hit; });
}
/* The Pico has no FTDI-style enumeration, so its row is only "Connected" when
   uf2conv4eve lists a mounted RPI-RP2 / BTEVE-FLASH volume. Clicking Connect
   opens the BOOTSEL guide and asks that list - it never marks the row by itself. */
function releaseEvePicoPortIfOpen() {
  if (typeof API_EAB_callService !== 'function') return Promise.resolve();
  return API_EAB_callService({ service: 'eve', method: 'hwStatus', args: {} }).then(function (st) {
    if (st && st.ok && st.result && st.result.connected && st.result.host === 'Pico') {
      return API_EAB_callService({ service: 'eve', method: 'disconnect', args: {} });
    }
  }).catch(function () { });
}
function parsePicoCliFlags(args) {
  const f = {};
  for (let i = 0; i < (args || []).length; i++) {
    const k = String(args[i]);
    if (k.indexOf('--') === 0 && i + 1 < args.length) {
      f[k.slice(2)] = args[++i];
    }
  }
  return f;
}
function callEveSvc(method, args) {
  if (typeof API_EAB_callService !== 'function') {
    return Promise.reject(new Error('EVE service bridge (API_EAB_callService) is unavailable'));
  }
  return API_EAB_callService({ service: 'eve', method: method, args: args || {} }).then(function (r) {
    if (!r || !r.ok) throw new Error(String((r && r.error) || method + ' failed'));
    return r.result || {};
  });
}
function picoCli(command, args) {
  const f = parsePicoCliFlags(args);
  if (command === 'pico-probe') {
    return Promise.all([
      callEveSvc('picoProbe', {}),
      callEveSvc('hwStatus', {}).catch(function () { return {}; }),
    ]).then(function (pair) {
      const p = pair[0] || {};
      const hw = pair[1] || {};
      const ports = Array.isArray(p.ports) ? p.ports : [];
      const bootsel = Array.isArray(p.bootselDrives) ? p.bootselDrives : [];
      if (ports.length > 0) {
        const first = ports[0] || {};
        const eveOn = !!(hw.connected && hw.host === 'Pico');
        return {
          mcu_online: true,
          port: first.port || '',
          fw: first.fw || first.product || '',
          bootsel: false,
          eve_connected: eveOn,
          eve_chip: eveOn ? (hw.part || '') : '',
        };
      }
      return {
        mcu_online: false,
        bootsel: bootsel.length > 0,
        bootsel_drives: bootsel,
        eve_connected: false,
      };
    });
  }
  if (command === 'pico-flash') return callEveSvc('picoFlash', {});
  if (command === 'pico-reload') return callEveSvc('picoReload', f.port ? { port: f.port } : {});
  if (command === 'pico-eve-reset') return callEveSvc('eveReset', {});
  if (command === 'pico-eve-text') return callEveSvc('eveInit', { text: f.text || 'Welcome to EAB' });
  if (command === 'pico-eve-connect') {
    return callEveSvc('connect', {
      host: 'Pico',
      port: f.port || undefined,
      spi_clock_mhz: Number(f['spi-clock'] || 12),
      width: Number(f.width || 800),
      height: Number(f.height || 480),
    }).then(function (st) {
      return { chip: st.part || '', chip_id: st.chip_id || '' };
    });
  }
  if (command === 'pico-read-screen') return callEveSvc('readScreen', {});
  if (command === 'pico-write-screen') {
    return callEveSvc('writeScreen', {
      width: Number(f.width || 800),
      height: Number(f.height || 480),
      hcycle: Number(f.hcycle || 928),
      hoffset: Number(f.hoffset || 88),
      hsync0: Number(f.hsync0 || 0),
      hsync1: Number(f.hsync1 || 48),
      vcycle: Number(f.vcycle || 525),
      voffset: Number(f.voffset || 32),
      vsync0: Number(f.vsync0 || 0),
      vsync1: Number(f.vsync1 || 3),
      pclk: Number(f.pclk || 2),
      pclk_pol: Number(f['pclk-pol'] || 1),
      swizzle: Number(f.swizzle || 0),
      cspread: Number(f.cspread || 1),
      dither: Number(f.dither || 1),
      rotate: Number(f.rotate || 0),
    });
  }
  if (command === 'pico-set-mcu') {
    return callEveSvc('picoSetMcu', {
      port: f.port || undefined,
      sck: f.sck != null ? Number(f.sck) : undefined,
      mosi: f.mosi != null ? Number(f.mosi) : undefined,
      miso: f.miso != null ? Number(f.miso) : undefined,
      cs: f.cs != null ? Number(f.cs) : undefined,
      pd: f.pd != null ? Number(f.pd) : undefined,
      spi_mhz: f['spi-clock'] != null ? Number(f['spi-clock']) : undefined,
      sys_mhz: f['sys-clock'] != null ? Number(f['sys-clock']) : undefined,
    });
  }
  return Promise.reject(new Error('unsupported pico command: ' + command));
}
let picoEveAutoTried = false;
function probePico() {
  deviceStatus.Pico = 'checking';
  syncDevices();
  picoGuideStatus('busy', 'Looking for Pico RP2040 bridge or RPI-RP2 / BTEVE-FLASH drive…');
  return picoCli('pico-probe', []).then(function (st) {
    if (st && st.mcu_online) {
      const fam = st.eve_chip ? familyForPart(st.eve_chip) : null;
      const prevErr = (deviceInfo.Pico && !st.eve_connected) ? (deviceInfo.Pico.eveError || '') : '';
      deviceInfo.Pico = {
        gen: (fam && fam.gen) || chipGeneration() || 'bt81x',
        prog: (fam && fam.prog) || '',
        part: st.eve_chip || st.port || 'Pico',
        board: 'Pico RP2040',
        port: st.port || '',
        fw: st.fw || '',
        mcuOnline: true,
        bootsel: false,
        eveConnected: !!st.eve_connected,
        eveChip: st.eve_chip || '',
        eveError: prevErr,
      };
      selectedDevices.add('Pico');
      setDeviceStatus('Pico', 'connected');
      const eveMsg = st.eve_connected && st.eve_chip
        ? 'EVE chip ' + st.eve_chip + ' online'
        : 'EVE is not connected';
      picoGuideStatus('ok', 'RP2040 online, Firmware version ' + (st.fw || 'unknown') + ' · ' + eveMsg);
      $('#conn-detail').text('RP2040 online (' + (st.port || 'CDC') + '), Firmware version ' + (st.fw || 'unknown') + ' · ' + eveMsg);
      log('connection (Pico): RP2040 online, FW ' + (st.fw || 'unknown') + ', ' + eveMsg);
      if (!st.eve_connected && !picoEveAutoTried) {
        picoEveAutoTried = true;
        return picoEveConnect(true).then(function () { return { ok: true, host: 'Pico' }; });
      }
      return { ok: true, host: 'Pico' };
    }
    picoEveAutoTried = false;
    if (st && st.bootsel) {
      const drives = (st.bootsel_drives || []).join(', ');
      deviceInfo.Pico = {
        gen: chipGeneration() || 'bt81x',
        prog: '',
        part: drives || 'RPI-RP2',
        board: 'Pico RP2040',
        mcuOnline: false,
        bootsel: true,
        eveConnected: false,
        eveChip: '',
      };
      selectedDevices.add('Pico');
      setDeviceStatus('Pico', 'connected');
      picoGuideStatus('ok', 'RP2040 in BOOTSEL (' + (drives || 'RPI-RP2') + ') - click Load firmware or Program.');
      $('#conn-detail').text('RP2040 in BOOTSEL (' + (drives || 'RPI-RP2') + ')');
      log('connection (Pico): BOOTSEL ' + (drives || 'RPI-RP2'));
      return { ok: true, host: 'Pico' };
    }
    return probeCommand(['--module', 'Pico', '--pico-list'], 'bt81x').then(function (res) {
      if (!res || !res.ok) {
        setDeviceStatus('Pico', '');
        picoGuideStatus('off', 'No Pico RP2040 found - hold BOOTSEL while plugging the Pico in, wait for the RPI-RP2 drive, then check again.');
        log('connection (Pico): no USB drive or CDC bridge found');
        return { ok: false, host: 'Pico' };
      }
      const drive = (res.text.match(/Pico found:\s*(.+)/i) || [])[1] || '';
      deviceInfo.Pico = {
        gen: chipGeneration() || 'bt81x',
        prog: '',
        part: drive || 'USB drive',
        board: 'Pico RP2040',
        mcuOnline: false,
        bootsel: false,
        eveConnected: false,
        eveChip: '',
      };
      selectedDevices.add('Pico');
      setDeviceStatus('Pico', 'connected');
      picoGuideStatus('ok', 'Pico connected' + (drive ? ' · ' + drive : '') + ' - selected; press Program on the Flash Programmer tab.');
      $('#conn-detail').text('Pico · ' + (drive || 'USB drive mounted'));
      log('connection (Pico): ' + (drive || 'found'));
      return { ok: true, host: 'Pico' };
    });
  }, function (err) {
    picoEveAutoTried = false;
    setDeviceStatus('Pico', '');
    picoGuideStatus('off', String((err && err.message) || err));
    return { ok: false, host: 'Pico' };
  });
}
function picoLoadFirmware() {
  if (deviceInfo.Pico && deviceInfo.Pico.mcuOnline && !deviceInfo.Pico.bootsel) {
    picoReloadFirmware();
    return;
  }
  $('#conn-detail').text('Loading bridge firmware onto RP2040 (RPI-RP2)…');
  const flashPromise = (typeof API_EAB_callService === 'function')
    ? API_EAB_callService({ service: 'eve', method: 'picoFlash', args: {} }).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || 'picoFlash failed');
        return r.result;
      })
    : picoCli('pico-flash', []);
  flashPromise.then(function (res) {
    log('Pico firmware loaded: ' + (res && res.written));
    $('#conn-detail').text('Firmware loaded - waiting for RP2040 to reboot…');
    setTimeout(function () { probePico(); }, 3000);
  }).catch(function (err) {
    const msg = String((err && err.message) || err);
    $('#conn-detail').text('');
    log('Load firmware failed: ' + msg);
  });
}
function picoReloadFirmware() {
  const port = (deviceInfo.Pico && deviceInfo.Pico.port) || '';
  const args = port ? ['--port', port] : [];
  $('#conn-detail').text('Rebooting RP2040 into BOOTSEL and reloading firmware…');
  const reloadPromise = (typeof API_EAB_callService === 'function')
    ? API_EAB_callService({ service: 'eve', method: 'picoReload', args: port ? { port } : {} }).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || 'picoReload failed');
        return r.result;
      })
    : picoCli('pico-reload', args);
  reloadPromise.then(function (res) {
    log('Pico firmware reloaded: ' + (res && res.written));
    $('#conn-detail').text('Firmware reloaded - waiting for RP2040 to reboot…');
    setTimeout(function () { probePico(); }, 3000);
  }).catch(function (err) {
    const msg = String((err && err.message) || err);
    $('#conn-detail').text('');
    log('Reload firmware failed: ' + msg);
  });
}
function picoEveReset() {
  const port = (deviceInfo.Pico && deviceInfo.Pico.port) || '';
  const args = port ? ['--port', port] : [];
  picoCli('pico-eve-reset', args).then(function () {
    if (deviceInfo.Pico) {
      deviceInfo.Pico.eveConnected = false;
      deviceInfo.Pico.eveChip = '';
    }
    syncDevices();
    $('#conn-detail').text('EVE is not connected (reset complete).');
    log('EVE reset via RP2040 bridge');
  }).catch(function (err) {
    const msg = String((err && err.message) || err);
    $('#conn-detail').text(msg);
    log('EVE reset failed: ' + msg);
  });
}
function picoEveConnect(quiet) {
  const info = deviceInfo.Pico || {};
  const port = info.port || '';
  const args = (port ? ['--port', port] : []).concat([
    '--spi-clock', String(picoAdv.mcu.spi_mhz || fpClockValue()),
    '--eve-clock', String(picoAdv.eve.eve_mhz || 72),
    '--width', String(picoAdv.eve.width || 800),
    '--height', String(picoAdv.eve.height || 480),
    '--refresh', String(picoAdv.eve.refresh || 60),
  ]);
  if (!quiet) $('#conn-detail').text('Connecting EVE via Pico RP2040…');
  return picoCli('pico-eve-connect', args).then(function (res) {
    const chip = (res && res.chip) || 'EVE';
    const fam = familyForPart(chip);
    if (deviceInfo.Pico) {
      deviceInfo.Pico.eveConnected = true;
      deviceInfo.Pico.eveChip = chip;
      deviceInfo.Pico.eveError = '';
      deviceInfo.Pico.part = chip;
      if (fam) {
        deviceInfo.Pico.gen = fam.gen;
        deviceInfo.Pico.prog = fam.prog;
      }
    }
    syncDevices();
    log('EVE connect: ' + chip + ' online');
    $('#conn-detail').text('RP2040 online, Firmware version ' + (info.fw || 'unknown') + ' · EVE chip ' + chip + ' online');
    picoReadScreen(true);
    return { ok: true, chip: chip };
  }).catch(function (err) {
    const msg = String((err && err.message) || err || 'EVE did not answer');
    const mcuLost = /closed the connection|cannot open|cannot write|no answer from|not open|no RP2040 bridge/i.test(msg);
    if (deviceInfo.Pico) {
      deviceInfo.Pico.eveConnected = false;
      deviceInfo.Pico.eveChip = '';
      deviceInfo.Pico.eveError = msg;
      if (mcuLost) {
        deviceInfo.Pico.mcuOnline = false;
        deviceInfo.Pico.fw = '';
        deviceInfo.Pico.port = '';
        deviceStatus.Pico = '';
        selectedDevices.delete('Pico');
      }
    }
    syncDevices();
    $('#conn-detail').text((mcuLost ? 'RP2040 offline: ' : 'EVE is not connected: ') + msg);
    deviceToast('off', mcuLost ? 'RP2040 connection lost' : 'EVE connection failed', msg);
    log('EVE connect failed: ' + msg);
    return { ok: false, error: msg };
  });
}
function picoEveInit() {
  const info = deviceInfo.Pico || {};
  const port = info.port || '';
  const text = 'Welcome to EAB|' + formatEabDateTime(new Date());
  const args = (port ? ['--port', port] : []).concat(['--text', text]);
  $('#conn-detail').text('Displaying Welcome to EAB on EVE LCD…');
  picoCli('pico-eve-text', args).then(function () {
    log('EVE init display: ' + text.replace('|', ' '));
    $('#conn-detail').text('EVE LCD updated: ' + text.replace('|', ' '));
  }).catch(function (err) {
    const msg = String((err && err.message) || err || 'Failed to display text on EVE LCD');
    if (deviceInfo.Pico) deviceInfo.Pico.eveError = msg;
    syncDevices();
    $('#conn-detail').text('EVE init failed: ' + msg);
    deviceToast('off', 'EVE init failed', msg);
    log('EVE init failed: ' + msg);
  });
}
function picoGuideStatus(kind, text) {
  const $box = $('#pico-guide-status');
  if (!$box.length) return;
  $box.removeClass('is-busy is-ok is-off').addClass('is-' + kind);
  $box.find('.pico-status-text').text(text || '');
}
function openPicoGuide() {
  $('#pico-guide').removeClass('hidden');
  probePico();
}
function closePicoGuide() {
  $('#pico-guide').addClass('hidden');
}
window.openPicoGuide = openPicoGuide;
/* opts.quick keeps the sweep to one chip family, opts.quiet drops the command
   echo and opts.passive leaves the chip picker and the connection detail line
   alone. The last two are the background hotplug probe: it only reports whether
   a board answers. */
function probeDevice(id, opts) {
  const dev = FP_DEVICES.find(d => d.id === id);
  if (!dev) return Promise.resolve({ ok: false, host: id });
  if (dev.manual) return probePico();
  const quiet = !!(opts && opts.quiet);
  const passive = !!(opts && opts.passive);
  deviceStatus[id] = 'checking';
  syncDevices();
  const steps = (opts && opts.quick) ? scanStepsFor(id, false) : scanStepsFor(id, true);
  const present = [];
  return scanInterface(id, steps, present, quiet).then(function (hit) {
    if (!hit) {
      setDeviceStatus(id, 'offline');
      if (!quiet) log('connection (' + id + '): none');
      return { ok: false, host: id };
    }
    const found = applyHit(id, hit, present, opts);
    if (!passive) {
      if (found.host !== id) {
        $('#conn-detail').text('No ' + id + ' board answered - the board on ' + found.host +
          ' was detected instead (' + (found.part || hit.step.gen.toUpperCase()) +
          (hit.flashType ? ' · ' + hit.flashType : '') + ').');
      } else {
        $('#conn-detail').text(id + ' · ' + (found.part || hit.step.gen.toUpperCase()) +
          (hit.flashType ? ' · ' + hit.flashType : ''));
      }
    }
    if (!quiet) log('connection (' + id + '): detected ' + hit.step.gen + ' on ' + found.host);
    return { ok: true, host: found.host, part: found.part, gen: found.gen, flashType: hit.flashType };
  }).catch(function (err) {
    setDeviceStatus(id, 'offline');
    if (!passive) $('#conn-detail').text(String((err && err.message) || err));
    return { ok: false, host: id };
  });
}
/* Scan probes every interface instead of trusting the current selection: each
   one is asked which EVE answers and the reported chip fills the chip picker.
   Steps are ordered so a family that already worked is tried first. */
let scanSeq = 0;
function scanDevices(full) {
  if (fpRunning) return Promise.resolve();
  const run = ++scanSeq;
  const stale = function () { return run !== scanSeq; };
  // an interface that already answered is probed first; a repeat scan then costs one command
  const targets = FP_DEVICES.filter(d => !d.manual).map(d => d.id)
    .sort(function (a, b) { return (familyCache[b] ? 1 : 0) - (familyCache[a] ? 1 : 0); });
  const present = [];
  $('#conn-detail').text('Scanning ' + targets.concat(['Pico']).join(' · ') + ' for an EVE device…');
  targets.forEach(function (id) { deviceStatus[id] = 'checking'; });
  syncDevices();
  const notes = [];
  let chip = '';
  let chain = Promise.resolve();
  targets.forEach(function (id) {
    chain = chain.then(function () {
      if (stale()) return null;
      // a board found through another interface's fallback is already listed
      if (deviceStatus[id] === 'connected') return null;
      // the tool listed the interfaces it can see: this one is not among them
      if (present.length && present.indexOf(id) < 0) {
        setDeviceStatus(id, 'offline');
        notes.push(id + ' · not connected');
        return null;
      }
      return scanInterface(id, scanStepsFor(id, full), present).then(function (hit) {
        if (stale()) return;
        if (!hit) {
          setDeviceStatus(id, 'offline');
          notes.push(id + ' · not connected');
          return;
        }
        const found = applyHit(id, hit, present);
        mergePresent(present, hit.text);
        // BT82X flash.exe prints no Host: lines - lock onto the adapter that
        // answered so the other SPI module is not probed as a second board.
        if (present.indexOf(found.host) < 0) present.push(found.host);
        chip = chip || found.part;
        notes.push(found.host + ' · ' + (found.part || hit.step.gen.toUpperCase()) + ' detected' +
          (hit.flashType ? ' · ' + hit.flashType : '') +
          (found.host !== id ? ' (no ' + id + ' board)' : ''));
      });
    });
  });
  // The Pico has no FTDI enumeration of its own, so Scan looks for its USB
  // volume too instead of leaving the row to the BOOTSEL guide.
  chain = chain.then(function () {
    if (stale() || deviceStatus.Pico === 'connected') return null;
    return probePico().then(function (res) {
      if (stale()) return;
      if (res && res.ok) {
        notes.push('Pico · ' + ((deviceInfo.Pico && deviceInfo.Pico.part) || 'USB drive') + ' detected');
      } else {
        notes.push('Pico · not connected');
      }
    }, function () { notes.push('Pico · not connected'); });
  });
  return chain.then(function () {
    if (stale()) return;
    const firstConnected = FP_DEVICES.find(d => deviceStatus[d.id] === 'connected');
    if (firstConnected && !selectedDevices.size) selectedDevices.add(firstConnected.id);
    syncDevices();
    syncFpRun();
    syncDiagnosticGate();
    $('#conn-detail').text(notes.join('\n') || 'No interface answered.');
    if (firstConnected) log('scan: ' + (chip ? chip + ' on ' : '') + firstConnected.id);
    else log('scan: no device found');
  }).catch(function (err) {
    if (stale()) return;
    targets.forEach(function (id) { deviceStatus[id] = ''; });
    syncDevices();
    syncFpRun();
    syncDiagnosticGate();
    $('#conn-detail').text('Scan failed: ' + String((err && err.message) || err));
  });
}
window.scanDevices = scanDevices;

/* Background device watch. The extension's own DLL listens to the OS for device
   changes (`usb-watch <ms>` blocks until a device comes or goes and answers with
   the USB list that is present), so a board that is plugged in or pulled out is
   noticed without pressing Scan and without any host support. Each change runs
   one quiet probe and only the outcome reaches the log; a probe is skipped while
   a flash command owns the adapter, and a board that already answered is left
   alone so the watch never fights the programmer. */
const WATCH_WAIT_MS = 10000;
const WATCH_RETRY_MS = 10000;
/* A plug event arrives before the FTDI driver has bound the new interface, so the
   first probe can fail on a healthy board: retry a few times before giving up. */
const PROBE_RETRIES = 3;
const PROBE_RETRY_MS = 1000;
let watchUsbSig = null;
let watchHasFtdi = false;
let watchHasPico = false;
let watchPendingScan = false;
let watchStarted = false;
let bgProbeRunning = false;
let watchToast = null;
function usbSignature(list) {
  return (list || []).map(s => String(s).toLowerCase()).sort().join('|');
}
/* The tools only drive FTDI adapters, so the watch reports everything the OS has
   on the bus but only a plugged adapter is worth probing for an EVE. */
function ftdiCount(list) {
  return (list || []).filter(p => String(p).toLowerCase().indexOf('vid_0403') >= 0).length;
}
/* A Pico is a USB mass-storage device, not an FTDI adapter, so it never shows up
   in the FTDI count. Raspberry Pi's vendor id is the only bus-level signal that
   one was plugged in or pulled out. */
function picoCount(list) {
  return (list || []).filter(p => String(p).toLowerCase().indexOf('vid_2e8a') >= 0).length;
}
function usbCountLabel(n) {
  return n + ' USB device' + (n === 1 ? '' : 's');
}
/* One wait cycle in the DLL: it returns as soon as a device interface changes or
   the timeout runs out, and always carries the current list. */
function usbWatchCall(timeoutMs) {
  return callEveSvc('usbWatch', { timeoutMs: timeoutMs | 0 });
}
/* The adapter is gone, so nothing on the board can be reached any more. The Pico
   is a USB drive, not an FTDI adapter, so its row is left as it is. Returns the
   names of the rows that were cleared, so the caller can say what went away. */
function clearSpiDevices() {
  const gone = [];
  FP_DEVICES.filter(d => !d.manual).forEach(function (d) {
    if (!deviceStatus[d.id] && !deviceInfo[d.id]) return;
    gone.push(deviceName(d.id));
    deviceStatus[d.id] = '';
    selectedDevices.delete(d.id);
    delete deviceInfo[d.id];
  });
  if (!gone.length) return gone;
  syncDevices();
  syncFpRun();
  syncDiagnosticGate();
  return gone;
}
function backgroundProbe() {
  if (bgProbeRunning || fpRunning || !watchHasFtdi) return;
  if (FP_DEVICES.some(d => deviceStatus[d.id] === 'checking')) return;
  if (FP_DEVICES.some(d => !d.manual && deviceStatus[d.id] === 'connected')) return;
  // one adapter probe covers both modules: the tools fall back to the other host
  // and report which one answered, so the second sweep would only repeat it
  const id = selectedSpiDevice() || 'FT4222';
  bgProbeRunning = true;
  log('watch: checking for an EVE device on ' + id + '…');
  // The USB interface shows up before the FTDI driver has finished binding, so a
  // probe fired the instant the plug event arrives can fail on a board that is
  // perfectly fine. Retry a few times with a growing pause before giving up.
  const attempt = function (n) {
    return probeDevice(id, { quiet: true, passive: true }).then(function (res) {
      if (res && res.ok) return res;
      if (n >= PROBE_RETRIES) return res;
      return new Promise(function (resolve) {
        setTimeout(resolve, PROBE_RETRY_MS);
      }).then(function () {
        // the adapter was pulled out mid-probe, or a flash command took it
        if (fpRunning || !watchHasFtdi) return res;
        return attempt(n + 1);
      });
    });
  };
  attempt(0).then(function (res) {
    bgProbeRunning = false;
    // an unplug already told the user what happened - retrying after it would
    // only add a "programmer connected" card that is no longer true
    if (!watchHasFtdi) return;
    if (res && res.ok) {
      log('watch: ' + (deviceName(res.host) || res.host) + ' answered - ' +
        (res.part || String(res.gen || '').toUpperCase()) +
        (res.flashType ? ' · ' + res.flashType : '') + '. Selected.');
      watchToast = updateDeviceToast(watchToast, 'on', 'EVE device detected',
        (res.part || String(res.gen || '').toUpperCase()) +
        (res.flashType ? ' · ' + res.flashType : '') +
        ' on ' + (deviceName(res.host) || res.host) + ' - selected.');
    } else {
      log('watch: no EVE device answered');
      watchToast = updateDeviceToast(watchToast, 'info', 'Programmer connected',
        'No EVE device answered on ' + id + '. Check the board is powered and the SPI wiring.');
    }
  }, function (err) {
    bgProbeRunning = false;
    log('watch: probe failed: ' + String((err && err.message) || err));
  });
}
/* One scan at a time: a change that arrives while a flash command owns the
   adapter is remembered and picked up by the drain timer instead of racing it. */
function drainWatchScan() {
  if (!watchPendingScan || fpRunning || bgProbeRunning) return;
  watchPendingScan = false;
  backgroundProbe();
}
function onUsbDevices(list) {
  const devices = list || [];
  const sig = usbSignature(devices);
  if (sig === watchUsbSig) return;
  const known = watchUsbSig !== null;
  const hadFtdi = watchHasFtdi;
  const hadPico = watchHasPico;
  watchUsbSig = sig;
  const ftdi = ftdiCount(devices);
  const pico = picoCount(devices);
  watchHasFtdi = ftdi > 0;
  watchHasPico = pico > 0;
  log('watch: USB ' + (known ? 'change' : 'state') + ' - ' + usbCountLabel(devices.length) +
    (ftdi ? ', ' + ftdi + ' FTDI adapter' + (ftdi === 1 ? '' : 's') : ', no FTDI adapter') +
    (pico ? ', ' + pico + ' Raspberry Pi Pico' : ''));
  // A Pico is a USB drive, so the FTDI probe below can never see it: its row is
  // only refreshed by asking uf2conv4eve whether a volume is mounted.
  if (watchHasPico !== hadPico) {
    if (watchHasPico) {
      watchToast = updateDeviceToast(watchToast, 'on', 'Pico connected',
        'Raspberry Pi Pico detected - checking for its USB drive…');
    } else if (deviceStatus.Pico === 'connected') {
      setDeviceStatus('Pico', '');
      watchToast = updateDeviceToast(watchToast, 'off', 'Pico disconnected',
        'The Raspberry Pi Pico is no longer connected.');
    }
    probePico();
  }
  if (!watchHasFtdi) {
    const gone = clearSpiDevices();
    if (gone.length) {
      $('#conn-detail').text('The programmer adapter was unplugged.');
      watchToast = updateDeviceToast(watchToast, 'off', 'Device disconnected',
        gone.join(', ') + ' is no longer connected.');
    } else if (hadFtdi) {
      watchToast = updateDeviceToast(watchToast, 'off', 'Programmer unplugged',
        'No FTDI adapter is connected any more.');
    }
    return;
  }
  if (!hadFtdi && known) {
    watchToast = updateDeviceToast(watchToast, 'on', 'Programmer connected',
      'FTDI adapter detected - looking for an EVE device…');
  }
  watchPendingScan = true;
  drainWatchScan();
}
/* The watch loop never runs twice: it waits in the DLL, hands what changed to
   onUsbDevices and starts the next wait. A failed call backs off and retries
   quietly, because the adapter may simply be in a bad state. */
function startUsbWatch(tries) {
  if (watchStarted || !isEmbedded()) return;
  if (typeof API_EAB_callService !== 'function') {
    // eab-api.js is injected at the end of <body>, so the bridge can still be
    // missing when the document is ready - wait for it rather than give up
    if ((tries || 0) < 20) setTimeout(function () { startUsbWatch((tries || 0) + 1); }, 250);
    return;
  }
  watchStarted = true;
  setInterval(drainWatchScan, 1000);
  let first = true;
  let warned = false;
  const tick = function (delay) {
    setTimeout(function () {
      usbWatchCall(first ? 0 : WATCH_WAIT_MS).then(function (payload) {
        first = false;
        warned = false;
        onUsbDevices(payload && payload.devices);
        tick(0);
      }, function (err) {
        if (!warned) log('watch: USB listener unavailable - ' + String((err && err.message) || err));
        warned = true;
        tick(WATCH_RETRY_MS);
      });
    }, delay);
  };
  tick(0);
}
function handleDeviceAction(id, act) {
  if (act === 'connect') {
    const dev = FP_DEVICES.find(d => d.id === id);
    if (dev && dev.manual) { openPicoGuide(); return; }
    probeDevice(id).then(function (res) {
      if (!res || !res.ok) {
        $('#conn-detail').text(id + ' did not answer. Check the adapter and the SPI clock.');
      } else if (res.host && res.host !== id) {
        $('#conn-detail').text('No ' + id + ' board answered - the board on ' + res.host +
          ' was detected instead and selected.');
      } else {
        $('#conn-detail').text(id + ' answered - selected.');
      }
      syncFpRun();
      syncDiagnosticGate();
    });
    return;
  }
  if (act === 'reset') {
    deviceStatus[id] = '';
    probeDevice(id);
    return;
  }
  if (act === 'disconnect') {
    selectedDevices.delete(id);
    deviceStatus[id] = '';
    syncDevices();
    syncFpRun();
    syncDiagnosticGate();
    log('disconnected ' + id);
    return;
  }
  if (act === 'select') {
    if (selectedDevices.has(id)) selectedDevices.delete(id);
    else if (deviceStatus[id] === 'connected') selectedDevices.add(id);
    syncDevices();
    syncFpRun();
    syncDiagnosticGate();
    log('devices: ' + (selectedDevices.size ? Array.from(selectedDevices).join(' + ') : 'none'));
  }
}
$(document).on('click', '#conn-card [data-dev-act]', function () {
  const $row = $(this).closest('.dev-row');
  handleDeviceAction(String($row.attr('data-device') || ''), String($(this).attr('data-dev-act') || ''));
});
function picoReadScreen(quiet) {
  const port = (deviceInfo.Pico && deviceInfo.Pico.port) || '';
  const args = port ? ['--port', port] : [];
  return picoCli('pico-read-screen', args).then(function (s) {
    Object.keys(picoAdv.eve).forEach(function (k) {
      if (s && s[k] !== undefined) picoAdv.eve[k] = Number(s[k]);
    });
    syncDevices();
    if (!quiet) log('EVE LCD parameters read from board');
  }).catch(function (err) {
    if (!quiet) log('Read EVE failed: ' + String((err && err.message) || err));
  });
}
function picoApplyEve() {
  const port = (deviceInfo.Pico && deviceInfo.Pico.port) || '';
  if (!(deviceInfo.Pico && deviceInfo.Pico.eveConnected)) {
    picoEveConnect(false);
    return;
  }
  const args = port ? ['--port', port] : [];
  ['width', 'height', 'hcycle', 'hoffset', 'hsync0', 'hsync1',
    'vcycle', 'voffset', 'vsync0', 'vsync1', 'pclk', 'pclk_pol',
    'swizzle', 'cspread', 'dither', 'pclk_freq', 'brightness'].forEach(function (k) {
    args.push('--' + k.replace(/_/g, '-'), String(picoAdv.eve[k]));
  });
  picoCli('pico-write-screen', args).then(function () {
    log('EVE LCD settings applied');
    $('#conn-detail').text('EVE LCD settings applied.');
  }).catch(function (err) {
    const msg = String((err && err.message) || err);
    $('#conn-detail').text('Apply EVE failed: ' + msg);
    log('Apply EVE failed: ' + msg);
  });
}
function picoApplyMcu() {
  const port = (deviceInfo.Pico && deviceInfo.Pico.port) || '';
  const args = port ? ['--port', port] : [];
  args.push('--sck', String(picoAdv.mcu.sck));
  args.push('--mosi', String(picoAdv.mcu.mosi));
  args.push('--miso', String(picoAdv.mcu.miso));
  args.push('--cs', String(picoAdv.mcu.cs));
  args.push('--pd', String(picoAdv.mcu.pd));
  args.push('--spi-clock', String(picoAdv.mcu.spi_mhz));
  args.push('--sys-clock', String(picoAdv.mcu.sys_mhz));
  picoCli('pico-set-mcu', args).then(function (m) {
    if (m) {
      ['sck', 'mosi', 'miso', 'cs', 'pd', 'spi_mhz', 'sys_mhz'].forEach(function (k) {
        if (m[k] !== undefined) picoAdv.mcu[k] = Number(m[k]);
      });
    }
    log('MCU settings applied (SPI ' + picoAdv.mcu.spi_mhz + ' MHz, SCK=GP' + picoAdv.mcu.sck + ', MOSI=GP' + picoAdv.mcu.mosi + ', MISO=GP' + picoAdv.mcu.miso + ', CS=GP' + picoAdv.mcu.cs + ')');
    $('#conn-detail').text('MCU clock & wiring applied.');
    syncDevices();
  }).catch(function (err) {
    const msg = String((err && err.message) || err);
    $('#conn-detail').text('Apply MCU failed: ' + msg);
    log('Apply MCU failed: ' + msg);
  });
}
function openMcuPresetModal() {
  $('#mcu-preset-modal').removeClass('hidden');
}
function closeMcuPresetModal() {
  $('#mcu-preset-modal').addClass('hidden');
}
function applyMcuPreset(key) {
  const p = MCU_WIRING_PRESETS[key];
  if (!p) return;
  ['sck', 'mosi', 'miso', 'cs', 'pd'].forEach(function (k) {
    picoAdv.mcu[k] = p[k];
  });
  closeMcuPresetModal();
  syncDevices();
  const msg = 'Preset ' + p.label + ' loaded (SCK=GP' + p.sck + ', MOSI=GP' + p.mosi + ', MISO=GP' + p.miso + ', CS=GP' + p.cs + ', PD=' + p.pd + ').';
  $('#conn-detail').text(msg);
  log(msg);
}
$(document).on('click', '#conn-card .dev-advanced-toggle', function (e) {
  if ((e.originalEvent && !e.originalEvent.isTrusted) || e.detail === 0) return;
  e.stopPropagation();
  const $adv = $(this).closest('.dev-advanced');
  const devId = String($(this).closest('.dev-row').attr('data-device') || '');
  const nextOpen = !$adv.hasClass('is-open');
  const $targets = devId
    ? $('#conn-card .dev-row').filter(function () { return String($(this).attr('data-device') || '') === devId; }).find('.dev-advanced')
    : $adv;
  $targets.toggleClass('is-open', nextOpen);
  $targets.children('.dev-advanced-toggle').attr('aria-expanded', nextOpen ? 'true' : 'false');
  if (!picoAdv.openMap) picoAdv.openMap = {};
  if (nextOpen) {
    if (devId) picoAdv.openMap[devId] = true;
    picoAdv.open = !!picoAdv.openMap.Pico;
    if (devId) picoAdv.openFor = devId;
  } else {
    if (devId) delete picoAdv.openMap[devId];
    picoAdv.open = !!picoAdv.openMap.Pico;
    if (picoAdv.openFor === devId) picoAdv.openFor = Object.keys(picoAdv.openMap)[0] || '';
  }
});
$(document).on('change', '#conn-card [data-eve-preset]', function () {
  const key = String($(this).val() || '');
  const p = EVE_DISPLAY_PRESETS[key];
  if (!p) return;
  fpEvePresetKey = key;
  Object.keys(p).forEach(function (k) {
    if (k !== 'label' && picoAdv.eve[k] !== undefined) picoAdv.eve[k] = p[k];
  });
  syncDevices();
  const $sel = $('#conn-card [data-eve-preset]');
  if ($sel.length) $sel.first().focus();
  log('Loaded display preset: ' + p.label);
});
$(document).on('input change', '#conn-card [data-adv-scope]', function () {
  const scope = String($(this).attr('data-adv-scope') || '');
  const key = String($(this).attr('data-adv-key') || '');
  const val = Number($(this).val());
  if (picoAdv[scope] && key && !isNaN(val)) picoAdv[scope][key] = val;
  if (scope === 'mcu' && key === 'spi_mhz' && !isNaN(val)) {
    const devId = String($(this).closest('.dev-row').attr('data-device') || '');
    if (devId) {
      deviceInfo[devId] = Object.assign({}, deviceInfo[devId] || {}, { spiMhz: val });
      saveDeviceCache();
    }
  }
});
$(document).on('change', '#conn-card [data-dev-flash-type]', function () {
  const devId = String($(this).closest('.dev-row').attr('data-device') || '');
  const value = String($(this).val() || '');
  if (devId) {
    deviceInfo[devId] = Object.assign({}, deviceInfo[devId] || {}, { flashType: value });
    saveDeviceCache();
    syncDevices();
  }
});
$(document).on('click', '#conn-card [data-mcu-act]', function () {
  const act = String($(this).attr('data-mcu-act') || '');
  const devId = String($(this).closest('.dev-row').attr('data-device') || 'Pico');
  const isPico = devId === 'Pico';
  if (act === 'load-fw') picoLoadFirmware();
  else if (act === 'reload-fw') picoReloadFirmware();
  else if (act === 'eve-connect') {
    if (isPico) picoEveConnect(false);
    else if (typeof API_EAB_callService === 'function') {
      API_EAB_callService({ service: 'eve', method: 'connect', args: { host: devId, spi_clock_mhz: Number(fpClockValue() || 12) } })
        .then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || 'EVE connect failed');
          const st = r.result;
          deviceStatus[devId] = 'connected';
          deviceInfo[devId] = Object.assign({}, deviceInfo[devId] || {}, { part: st.part, gen: st.family, hostOnline: true });
          if ((String(st.family || '').toLowerCase() === 'bt82x' || /^BT82/i.test(String(st.part || ''))) && EVE_DISPLAY_PRESETS.wuxga_1920x1200_60) {
            const p = EVE_DISPLAY_PRESETS.wuxga_1920x1200_60;
            Object.keys(p).forEach(function (k) {
              if (k !== 'label' && picoAdv.eve[k] !== undefined) picoAdv.eve[k] = p[k];
            });
          }
          selectedDevices.add(devId);
          syncDevices();
          log('EVE connected on ' + devId + ': ' + st.part + ' (' + st.chip_id + ')');
        })
        .catch(function (err) { log('EVE connect failed: ' + (err.message || err)); });
    }
  } else if (act === 'eve-reset') {
    if (isPico) picoEveReset();
    else if (typeof API_EAB_callService === 'function') {
      API_EAB_callService({ service: 'eve', method: 'eveReset', args: { host: devId, spi_clock_mhz: Number(fpClockValue() || 12) } })
        .then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || 'EVE reset failed');
          log('EVE reset complete on ' + devId);
        })
        .catch(function (err) { log('EVE reset failed: ' + (err.message || err)); });
    }
  } else if (act === 'eve-init') {
    if (isPico) picoEveInit();
    else if (typeof API_EAB_callService === 'function') {
      const text = 'Welcome to EAB|' + formatEabDateTime(new Date());
      API_EAB_callService({ service: 'eve', method: 'eveInit', args: { host: devId, spi_clock_mhz: Number(fpClockValue() || 12), text: text } })
        .then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || 'EVE init failed');
          log('EVE init display on ' + devId + ': ' + text.replace('|', ' '));
        })
        .catch(function (err) { log('EVE init failed: ' + (err.message || err)); });
    }
  } else if (act === 'eve-read') {
    const setEveStatus = function (kind, text) {
      const $st = $('#fp-adv-eve-status');
      if (!$st.length) return;
      $st.text(text).css({
        display: 'block',
        background: kind === 'ok' ? 'rgba(34,197,94,0.14)' : kind === 'err' ? 'rgba(239,68,68,0.14)' : 'rgba(59,130,246,0.12)',
        color: kind === 'ok' ? '#16a34a' : kind === 'err' ? '#dc2626' : '#2563eb',
        border: '1px solid ' + (kind === 'ok' ? 'rgba(34,197,94,0.35)' : kind === 'err' ? 'rgba(239,68,68,0.35)' : 'rgba(59,130,246,0.3)')
      });
    };
    if (isPico) picoReadScreen(false);
    else if (typeof API_EAB_callService === 'function') {
      setEveStatus('busy', 'Reading EVE LCD parameters…');
      API_EAB_callService({ service: 'eve', method: 'readScreen', args: {} }).then(function (r) {
        if (r && r.ok && r.result) {
          Object.keys(picoAdv.eve).forEach(function (k) {
            if (r.result[k] !== undefined) picoAdv.eve[k] = Number(r.result[k]);
          });
          const msg = 'PASS: Read ' + picoAdv.eve.width + 'x' + picoAdv.eve.height + ' (HCycle=' + picoAdv.eve.hcycle + ', VCycle=' + picoAdv.eve.vcycle + ', PCLK=' + picoAdv.eve.pclk + ')';
          syncDevices();
          setEveStatus('ok', msg);
          log(msg + ' from ' + devId);
        } else {
          throw new Error((r && r.error) || 'Read EVE failed');
        }
      }).catch(function (err) {
        const msg = 'FAIL: Read EVE failed - ' + String((err && err.message) || err);
        setEveStatus('err', msg);
        log(msg);
      });
    }
  } else if (act === 'eve-apply') {
    const setEveStatus = function (kind, text) {
      const $st = $('#fp-adv-eve-status');
      if (!$st.length) return;
      $st.text(text).css({
        display: 'block',
        background: kind === 'ok' ? 'rgba(34,197,94,0.14)' : kind === 'err' ? 'rgba(239,68,68,0.14)' : 'rgba(59,130,246,0.12)',
        color: kind === 'ok' ? '#16a34a' : kind === 'err' ? '#dc2626' : '#2563eb',
        border: '1px solid ' + (kind === 'ok' ? 'rgba(34,197,94,0.35)' : kind === 'err' ? 'rgba(239,68,68,0.35)' : 'rgba(59,130,246,0.3)')
      });
    };
    if (isPico) picoApplyEve();
    else if (typeof API_EAB_callService === 'function') {
      const payload = Object.assign({ rotate: 0 }, picoAdv.eve);
      setEveStatus('busy', 'Applying EVE LCD settings & verifying…');
      const applyIt = function () {
        return API_EAB_callService({ service: 'eve', method: 'writeScreen', args: payload });
      };
      applyIt().then(function (r) {
        if (r && r.ok) return r;
        return API_EAB_callService({
          service: 'eve',
          method: 'connect',
          args: { host: devId, spi_clock_mhz: Number(fpClockValue() || 12), width: payload.width, height: payload.height }
        }).then(function () { return applyIt(); });
      }).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || 'Apply EVE failed');
        const res = r.result || {};
        if (res.verified === false) {
          throw new Error(res.message || 'Readback verification failed');
        }
        const msg = res.message || ('PASS: EVE LCD settings applied & verified on ' + devId);
        setEveStatus('ok', msg);
        log(msg);
        $('#conn-detail').text(msg);
      }).catch(function (err) {
        const msg = 'FAIL: ' + String((err && err.message) || err);
        setEveStatus('err', msg);
        log('Apply EVE ' + msg);
        $('#conn-detail').text('Apply EVE ' + msg);
      });
    }
  } else if (act === 'mcu-preset') openMcuPresetModal();
  else if (act === 'mcu-apply') {
    if (isPico) picoApplyMcu();
    else if (typeof API_EAB_callService === 'function') {
      API_EAB_callService({ service: 'eve', method: 'setSpiClock', args: { mhz: picoAdv.mcu.spi_mhz } })
        .then(function () { log(devId + ' SPI clock set to ' + picoAdv.mcu.spi_mhz + ' MHz'); })
        .catch(function (err) { log('Apply SPI failed: ' + (err.message || err)); });
    }
  }
});
$(document).on('click', '#mcu-preset-modal [data-mcu-preset]', function () {
  applyMcuPreset(String($(this).attr('data-mcu-preset') || ''));
});
$(document).on('click', '#mcu-preset-modal [data-mcu-preset-close]', closeMcuPresetModal);
$(document).on('click', '#mcu-preset-modal', function (e) {
  if (e.target === this) closeMcuPresetModal();
});
$(document).on('keydown', function (e) {
  if (e.key === 'Escape' && !$('#mcu-preset-modal').hasClass('hidden')) closeMcuPresetModal();
});
/* Per-device SPI clock and flash type are handled via #conn-card [data-adv-scope] and [data-dev-flash-type]. */
$(document).on('click', '#pico-guide [data-pico-close]', closePicoGuide);
$(document).on('click', '#pico-guide [data-pico-act="check"]', probePico);
$(document).on('click', '#pico-guide', function (e) {
  if (e.target === this) closePicoGuide();
});
$(document).on('keydown', function (e) {
  if (e.key === 'Escape' && !$('#pico-guide').hasClass('hidden')) closePicoGuide();
});
function checkTypeArgs(module, step) {
  const args = [];
  if (module && (module !== 'Pico' || picoHasBridgeModule(module))) args.push('--module', module);
  const freq = devFreq(module);
  if (freq) args.push('--frequency', String(freq));
  if (step && step.gen !== 'bt82x') {
    const chip = step.prog || $('#fp-chip').val();
    if (chip) args.push('--chip', chip);
  }
  args.push('--check-type');
  return args;
}
function runDiagnostic(mode) {
  if (fpRunning) return;
  $('#fp-action').val(mode);
  onFpActionChange();
  syncDiagnosticGate();
  runFlashProg('#diag-out', mode === '--tx' ? '#btn-diag-tx' : '#btn-diag-info');
}
$(function () {
  diagPlaceholder = $.trim($('#diag-out').text());
  onChipChange();
  renderFileList();
  updateBatchState();
  syncFpRun();
  syncDiagnosticGate();
  syncNoPreviewRows();
  installSplitDivider(document.getElementById('shell-divider'), document.querySelector('.shell-body'),
    '--shell-side-w', { key: 'eab_flash_side_width', min: 220, max: 620 });
  installSplitDivider(document.getElementById('fp-rail-divider'), document.querySelector('#tab-programmer .fp-split'),
    '--fp-rail-w', { key: 'eab_flash_rail_width', min: 110, max: 340 });
  installSplitDivider(document.getElementById('gen-divider'), document.querySelector('#tab-generator .gen-split'),
    '--gen-side-w', { key: 'eab_flash_gen_side_width', min: 200, max: 460 });
  setTimeout(syncNoPreviewRows, 0);
  // Restore the last scan instead of probing the adapter again: the host tears
  // this page down whenever the extension is hidden, and a fresh probe per
  // switch costs seconds. Press Scan to look again.
  if (loadDeviceCache()) $('#conn-detail').text('Restored the last scan - press Scan to look again.');
  suppressDeviceBroadcast = true;
  try { syncDevices(); } finally { suppressDeviceBroadcast = false; }
  loadHardwareStateFromEve();
  setTimeout(restoreChipCache, 0);
  setTimeout(syncBlobChoices, 0);
  renderFpFiles();
  $('#fp-pad').on('input change', function () { syncFpRun(); });
  $('#diag-tx, #fp-map-bad, #fp-read-dir, #fp-read-name, #fp-read-start, #fp-read-length')
    .on('input', function () {
      syncFpRun();
    });
  $('#fp-map-good').on('change', function () { syncFpRun(); });
  $('#fp-detect-safe').on('change', function () { syncDetectMode('safe'); });
  $('#fp-detect-write').on('change', function () { syncDetectMode('write'); });
  $('#fp-detect-readwrite').on('change', function () { syncDetectMode('readwrite'); });
  // opening the log clears the unread dot; the toggle event does not bubble, so
  // it is bound directly instead of delegated
  $('#conn-log-card').on('toggle', function () {
    if (this.open) $('#conn-log-dot').addClass('hidden');
  });
  startUsbWatch();
  $('#fp-read-entire').on('change', function () {
    $('#fp-read-range').toggleClass('hidden', $(this).prop('checked'));
    syncFpRun();
  });
  const $goodBlock = $('#fp-map-good');
  if ($goodBlock.length && !$goodBlock.children().length) {
    for (let b = 1023; b > 1003; b--) $goodBlock.append('<option value="' + b + '">' + b + '</option>');
  }
  syncFpRun();
  $('#diag-tx').on('input', syncDiagnosticGate);
  if (typeof MutationObserver !== 'function') return;
  new MutationObserver(function (records) {
    for (let i = 0; i < records.length; i++) {
      const cls = records[i].target && records[i].target.classList;
      if (cls && (cls.contains('app-row') || cls.contains('tab-content'))) {
        queueNoPreviewSync();
        return;
      }
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });
  const diagOut = $('#diag-out').get(0);
  if (diagOut) {
    new MutationObserver(queueNoPreviewSync).observe(diagOut, { childList: true, characterData: true, subtree: true });
  }
});
(function pasteRouter() {
  if (!$('.drop-zone[data-for]').length) return;
  function activeZone() {
    var $pane = $('.tab-content.active').eq(0);
    // the zone of the tab that is open wins, so a paste on the Program page
    // fills the flash image queue instead of the generator's asset list
    var $own = $pane.find('.drop-zone[data-for]').filter(':visible').eq(0);
    if ($own.length) return $own;
    var $main = $pane.length ? $pane.find('.app-row').eq(0) : $('.app-row').filter(':visible').eq(0);
    if (!$main.length) $main = $('.app-row').eq(0);
    return $main.find('.drop-zone[data-for]').eq(0);
  }
  function queue(paths) {
    var $zone = activeZone();
    if (typeof window.eabOnDrop !== 'function') return false;
    try { window.eabOnDrop(paths, $zone.get(0) || null); return true; } catch (e) { return false; }
  }
  function unquote(s) { return String(s == null ? '' : s).trim().replace(/^"(.*)"$/, '$1'); }
  function looksLikePath(s) {
    s = unquote(s);
    return /^file:\/\//i.test(s)
      || /^[a-zA-Z]:[\\/]/.test(s)
      || /^\\\\[^\\]/.test(s)
      || /^\//.test(s);
  }
  function asPath(s) {
    s = unquote(s);
    if (/^file:\/\//i.test(s)) {
      s = s.replace(/^file:\/\/\/?/i, '');
      try { s = decodeURIComponent(s); } catch (e) { }
    }
    if (/^\/[a-zA-Z]:\//.test(s)) s = s.slice(1);
    return s.replace(/\//g, '\\');
  }
  function park(blob) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () {
        var url = String(reader.result || '');
        var comma = url.indexOf(',');
        var b64 = comma >= 0 ? url.slice(comma + 1) : '';
        if (!b64) { resolve(''); return; }
        API_EAB_writeTempFile({ name: blob.name || 'paste.png', dataBase64: b64 }).then(function (resp) {
          resolve(resp && resp.ok && resp.path ? resp.path : '');
        });
      };
      reader.onerror = function () { resolve(''); };
      reader.readAsDataURL(blob);
    });
  }
  function editable(el) {
    if (!el) return false;
    var $el = $(el);
    var tag = $el.prop('tagName');
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;
    if ($el.prop('readOnly') || $el.prop('disabled')) return false;
    if (tag === 'INPUT' && /^(checkbox|radio|button|submit|range|file)$/i.test($el.prop('type') || '')) return false;
    return true;
  }
  var pasteRun = null;
  var pasteSeq = 0;
  function pasteTextEl(zone) {
    if (!zone) return $();
    var $zone = $(zone);
    var $box = $zone.find('> .dz-paste');
    if (!$box.length) {
      $box = $('<div class="dz-paste" role="status" aria-live="polite">' +
        '<span class="dz-paste-spin" aria-hidden="true"></span>' +
        '<span class="dz-paste-text"></span></div>');
      $zone.append($box);
    }
    return $box.find('.dz-paste-text');
  }
  function pastePaint() {
    if (!pasteRun) return;
    var $text = pasteTextEl(pasteRun.zone);
    if (!$text.length) return;
    var dots = new Array(pasteRun.dots + 1).join('.');
    var n = pasteRun.done.length;
    if (!n) {
      $text.text('Pasting… reading the clipboard' + dots);
      return;
    }
    $text.text('Pasting ' + pasteRun.done.join('.') +
      (pasteRun.total > 1 ? ' of ' + pasteRun.total : '') +
      ' file' + (pasteRun.total === 1 ? '' : 's') + ' from clipboard' + dots);
  }
  function pasteBegin(zone, total) {
    if (pasteRun && pasteRun.ticker) clearInterval(pasteRun.ticker);
    var run = { zone: zone, done: [], total: total || 0, dots: 1, token: ++pasteSeq, ticker: null };
    pasteRun = run;
    if (zone) $(zone).addClass('is-pasting');
    pastePaint();
    run.ticker = setInterval(function () {
      if (pasteRun !== run) return;
      run.dots = (run.dots % 5) + 1;
      pastePaint();
    }, 240);
  }
  function pasteStep(n, total) {
    if (!pasteRun) return;
    pasteRun.total = total;
    pasteRun.done.push(n);
    pastePaint();
  }
  function pasteDone(count) {
    if (!pasteRun) return;
    var run = pasteRun;
    pasteRun = null;
    clearInterval(run.ticker);
    var $text = pasteTextEl(run.zone);
    if ($text.length) {
      $text.text(count
        ? 'Pasted ' + count + ' file' + (count === 1 ? '' : 's') + ' from clipboard'
        : 'Nothing usable on the clipboard');
    }
    if (!run.zone) return;
    setTimeout(function () {
      if (pasteSeq !== run.token) return;
      $(run.zone).removeClass('is-pasting');
      pasteTextEl(run.zone).text('');
    }, 1600);
  }
  $(document).on('paste', function (e) {
    var dt = (e.originalEvent || e).clipboardData;
    if (!dt) return;
    var $zone = activeZone();
    var zone = $zone.get(0) || null;
    if (editable(e.target) && (!zone || e.target.id !== $zone.attr('data-for'))) return;
    var files = [];
    try { files = $.makeArray(dt.files || []); } catch (err) { files = []; }
    if (!files.length && dt.items) {
      for (var i = 0; i < dt.items.length; i++) {
        if (dt.items[i].kind === 'file') {
          var f = dt.items[i].getAsFile();
          if (f) files.push(f);
        }
      }
    }
    var paths = [];
    var blobs = [];
    files.forEach(function (f) { if (f.path) paths.push(f.path); else blobs.push(f); });
    if (!paths.length && !blobs.length) {
      var text = '';
      try { text = dt.getData('text/plain') || ''; } catch (err) { text = ''; }
      paths = text.split(/\r?\n/).map(unquote).filter(looksLikePath).map(asPath);
    }
    var total = paths.length + blobs.length;
    if (!total) return;
    e.preventDefault();
    pasteBegin(zone, total);
    var landed = 0;
    if (paths.length) {
      if (queue(paths)) landed += paths.length;
      for (var k = 0; k < paths.length; k++) pasteStep(k + 1, total);
    }
    if (!blobs.length) {
      setTimeout(function () { pasteDone(landed); }, 450);
      return;
    }
    var parked = 0;
    var parkedPaths = [];
    Promise.all(blobs.map(function (blob) {
      return park(blob).then(function (path) {
        parked++;
        pasteStep(paths.length + parked, total);
        if (path) parkedPaths.push(path);
      });
    })).then(function () {
      var all = paths.concat(parkedPaths);
      if (all.length && queue(all)) landed = all.length;
      pasteDone(landed);
    }, function () { pasteDone(landed); });
  });
})();
var SAMPLE_DEFAULT_GROUP = 'legacy';
var SAMPLE_TABS = { generator: { folders: { bt82x: 'BT82X', legacy: 'Legacy' }, default: 'legacy' }, programmer: { folders: { bt82x: 'BT82X', legacy: 'Legacy' }, default: 'legacy' } };
var SAMPLE_CHIP = { bt82x: 'BT820', legacy: 'BT815' };
function eabSampleChip(group) {
  if (chipGeneration() && chipGroup() === group) return;
  var $name = $('#chip-name');
  if (!$name.length) return;
  $name.val(SAMPLE_CHIP[group] || SAMPLE_CHIP.legacy);
  window.onChipPick('part');
}
function eabSampleQueue(tab, paths) {
  if (tab === 'programmer') {
    if (typeof clearFpImages === 'function') clearFpImages();
    var file = paths[0];
    if (/BT817/.test(String($('#fp-chip').val() || ''))) {
      var want817 = paths.filter(function (p) { return /817/.test(p); });
      if (want817.length) file = want817[0];
    }
    var $action = $('#fp-action');
    if ($action.length && FP_FILE_OPS.indexOf(String($action.val() || '')) < 0) {
      var $program = $action.find('option[value="--program"]');
      if ($program.length && !$program.prop('disabled')) {
        $action.val('--program');
        onFpActionChange();
      }
    }
    if (typeof setFpImages === 'function' && file) setFpImages([file]);
    if (typeof planRender === 'function') planRender();
    if (typeof syncFpRun === 'function') syncFpRun();
    if (typeof window.eabSyncQueueChrome === 'function') window.eabSyncQueueChrome();
    return;
  }
  if (typeof clearAllInputs === 'function') clearAllInputs();
  var zone = document.querySelector('#tab-' + tab + ' .drop-zone[data-for]')
    || document.querySelector('#tab-' + tab + ' .drop-zone')
    || document.querySelector('.drop-zone[data-for]');
  if (typeof window.eabOnDrop === 'function') window.eabOnDrop(paths, zone);
  if (typeof syncStartDisabled === 'function') syncStartDisabled();
}


var SAMPLE_FOLDERS = { bt82x: 'BT82X', legacy: 'Legacy' };
var sampleRel = {};
function eabSampleRead(rel) {
  if (typeof API_EAB_readExtFile !== 'function') return Promise.resolve({});
  return API_EAB_readExtFile({ path: rel });
}
function eabSampleList(rel) {
  if (typeof API_EAB_listExtAssets !== 'function') return Promise.resolve({});
  return API_EAB_listExtAssets({ path: rel });
}
function eabSampleData(path) {
  var rel = sampleRel[path];
  if (rel) return eabSampleRead(rel);
  return API_EAB_readFileAsBase64({ path: path });
}
function eabSampleGroup() {
  var $picker = $('#chip-one');
  var pick = $picker.length ? String($picker.val() || '').split(':') : [];
  var kind = String(pick[0] || '');
  var value = String(pick[1] || '');
  if (kind === 'part' && typeof CHIP_TABLE !== 'undefined' && CHIP_TABLE[value]) return CHIP_TABLE[value][1];
  if (kind === 'gen' && typeof CHIP_GEN !== 'undefined' && CHIP_GEN[value]) return CHIP_GEN[value][1];
  var direct = chipGroup();
  if (SAMPLE_FOLDERS[direct]) return direct;
  return SAMPLE_DEFAULT_GROUP;
}
function eabSampleFail(ev) {
  var $btn = $(ev && ev.target ? ev.target : $('[data-sample]').first());
  if (!$btn.length) return;
  var text = $btn.text();
  $btn.text('\u26a0 No samples');
  setTimeout(function () { $btn.text(text); }, 6000);
}
window.eabUseSample = function (tab, ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (ev && ev.preventDefault) ev.preventDefault();
  var conf = SAMPLE_TABS[tab];
  if (!conf) return;
  if (tab === 'programmer') {
    if (typeof clearFpImages === 'function') clearFpImages();
  } else {
    if (typeof clearAllInputs === 'function') clearAllInputs();
  }
  var group = eabSampleGroup() === 'bt82x' ? 'bt82x' : SAMPLE_DEFAULT_GROUP;
  var folder = conf.folders[group] || SAMPLE_FOLDERS[SAMPLE_DEFAULT_GROUP];
  var base = 'samples/' + folder + '/';
  eabSampleList('samples/' + folder).then(function (resp) {
    var files = resp && resp.files ? resp.files : [];
    if (!files.length) return [];
    return Promise.all(files.map(function (name) {
      var rel = base + name;
      return eabSampleRead(rel).then(function (r) {
        if (r && r.ok && r.path) { sampleRel[r.path] = rel; return r.path; }
        return '';
      }, function () { return ''; });
    }));
  }).then(function (paths) {
    var good = (paths || []).filter(Boolean);
    if (!good.length) { eabSampleFail(ev); return; }
    eabSampleChip(group);
    eabSampleQueue(tab, good);
  });
};
