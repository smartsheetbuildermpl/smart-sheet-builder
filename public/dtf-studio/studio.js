(() => {
  'use strict';
  const DPI = 300;
  const MAX_PNG_DIMENSION = 0x7fffffff;
  const $ = id => document.getElementById(id);
  const all = query => [...document.querySelectorAll(query)];
  const stage = $('stage'), canvas = $('preview'), context = canvas.getContext('2d');
  const patternControl = $('pattern-control'), patternHandle = $('pattern-handle');
  const angleField = $('angle'), lpiField = $('lpi');
  const minLpi = Number(lpiField.min), maxLpi = Number(lpiField.max);
  const inspector = document.querySelector('.inspector');
  const inputs = all('.control-group:not(.saved-setups) :is(input, select)');
  const inspectorPanels = all('.studio-menu-bar button').map(button => ({
    button, panel: $(button.getAttribute('aria-controls'))
  }));
  const stageTools = all('[data-tool]').filter(node => node.tagName === 'BUTTON');
  const levelFields = ['level-black', 'level-white', 'level-gamma'].map($);
  const inkMode = $('ink-mode');
  const knockoutControls = all('#knockout, #restore, [data-color], [data-tool="sample"]');
  const settingsNames = ['ink-mode', ...levelFields.map(field => field.id),
    'knockout', 'pattern', 'lpi', 'angle', 'clustered', 'reach', 'dotWeight', 'minimumDot',
    'restore', 'removeBackground', 'removeInterior', 'tolerance', 'shrink', 'keep', 'alpha'];
  const setupFields = settingsNames.map($).concat($('shirt'), $('separate-shirt'), $('brush'));
  // Recipes tune tone and screening. Colors, print size, and cleanup edits stay artwork-specific.
  const presetFields = ['ink-mode', ...levelFields.map(field => field.id), 'pattern', 'lpi', 'angle',
    'clustered', 'reach', 'dotWeight', 'minimumDot', 'restore', 'keep', 'alpha'].map($);
  const fieldValue = field => field.type === 'checkbox' ? field.checked : field.value;
  const defaultPresetValues = Object.fromEntries(presetFields.map(field => [field.id, fieldValue(field)]));
  const quickPresets = [
    { group: 'Lettering & logos', name: 'Crisp Logo', detail: 'Hard alpha edges and solid fills for bold marks.',
      values: { reach: 66, dotWeight: 10, minimumDot: 5, keep: 4, alpha: 'cut' } },
    { group: 'Lettering & logos', name: 'Fine Script', detail: 'Tight, light screening for thin strokes and small counters.',
      values: { pattern: 'ellipse', lpi: 48, angle: 30, reach: 82, dotWeight: 3, minimumDot: 2, restore: 40, keep: 2 } },
    { group: 'Lettering & logos', name: 'Varsity Block', detail: 'A coarse diamond screen for shaded numbers and thick lettering.',
      values: { pattern: 'diamond', lpi: 22, angle: 0, reach: 95, dotWeight: 12, minimumDot: 6, keep: 3 } },
    { group: 'Photos & shading', name: 'Everyday DTF', detail: 'Round dots with balanced midtones for mixed artwork.', values: {} },
    { group: 'Photos & shading', name: 'Soft Photo Fade', detail: 'Fine elliptical dots for skin tones and soft shadows.',
      values: { pattern: 'ellipse', lpi: 44, clustered: true, reach: 120, dotWeight: -5, minimumDot: 2, restore: 52, keep: 1 } },
    { group: 'Photos & shading', name: 'Airbrush Glow', detail: 'An open, fine screen for feathered color and transparent glows.',
      values: { lpi: 50, angle: 15, reach: 138, dotWeight: -6, minimumDot: 1, restore: 65, keep: 0 } },
    { group: 'Photos & shading', name: 'Newsprint Portrait', detail: 'Chunky clustered dots and deeper shadows for editorial portraits.',
      values: { clustered: true, lpi: 24, angle: 45, 'level-black': 14, 'level-white': 244, dotWeight: 5, reach: 108, keep: 1 } },
    { group: 'Streetwear & texture', name: 'Bold Dots', detail: 'Oversized round dots for poster graphics and large back prints.',
      values: { lpi: 20, angle: 30, reach: 113, dotWeight: 10, minimumDot: 5, keep: 1 } },
    { group: 'Streetwear & texture', name: 'Vintage Lines', detail: 'Open diagonal stripes for retro illustrations.',
      values: { pattern: 'line', lpi: 24, angle: 45, reach: 115, dotWeight: -7, minimumDot: 6, keep: 1 } },
    { group: 'Streetwear & texture', name: 'Grain Wash', detail: 'Broken, irregular grain for a worn band-tee finish.',
      values: { pattern: 'grain', lpi: 26, angle: 15, reach: 122, dotWeight: -12, minimumDot: 5, restore: 62, keep: 1 } },
    { group: 'Streetwear & texture', name: 'Ripple Fade', detail: 'Wide, bending lines for motion graphics and sunset gradients.',
      values: { pattern: 'waveLine', lpi: 18, angle: 12, reach: 112, dotWeight: -3, minimumDot: 4, keep: 1 } },
    { group: 'Streetwear & texture', name: 'Mesh Jersey', detail: 'Reverse dots cut a perforated texture into shaded fills.',
      values: { pattern: 'perforated', lpi: 23, angle: 45, reach: 124, dotWeight: 6, minimumDot: 4, keep: 2 } },
    { group: 'Black ink · light shirts', name: 'Black Ink Sketch', detail: 'Narrow diagonal lines for pen drawings on a light shirt.',
      values: { 'ink-mode': 'black', 'level-black': 12, 'level-white': 238, 'level-gamma': 1.05,
        pattern: 'line', angle: 45, minimumDot: 5, keep: 2 } },
    { group: 'Black ink · light shirts', name: 'Engraved Portrait', detail: 'Fine horizontal waves follow the light and shadow of a face.',
      values: { 'ink-mode': 'black', pattern: 'waveLine', lpi: 40, angle: 4, reach: 116, dotWeight: -5, minimumDot: 2, keep: 0 } },
    { group: 'Black ink · light shirts', name: 'Noir Poster', detail: 'Heavy square dots and compressed tones for a high-contrast poster.',
      values: { 'ink-mode': 'black', pattern: 'square', clustered: true, lpi: 20, angle: 45,
        'level-black': 26, 'level-white': 225, reach: 93, dotWeight: 10, minimumDot: 6, keep: 1 } }
  ].map(preset => ({ ...preset, values: { ...defaultPresetValues, ...preset.values } }));
  const shirtColors = { Black: '#101010', White: '#ffffff', Natural: '#eee2c9', Heather: '#97999a',
    Navy: '#10263d', Forest: '#244438', Burgundy: '#672d40' };
  const garmentSettings = $('garment-settings');
  const garmentTool = $('garment-tool');
  const presetGuide = $('preset-guide');
  const clearPresetButton = $('clear-preset');
  const artworkStart = $('artwork-start');
  const startPresetButton = $('start-preset');
  const startPresets = $('start-presets');
  const fileInput = $('art-input');
  const exportScale = $('export-scale');
  const exportPercent = $('export-percent');
  const exportSize = $('export-size');
  const upscaleDetail = $('upscale-detail');
  const compareButton = $('compare-upscale');
  const compareOverlay = $('comparison-overlay');
  const compareSplit = $('compare-split');
  const historyFields = [...inputs.filter(field => !field.readOnly), exportScale, exportPercent, upscaleDetail];
  const undoStack = [], redoStack = [];
  const setupPrefix = 'ssb-dtf-setup:';
  const setupList = $('setup-list');
  const setupName = $('setup-name');
  const checker = document.createElement('canvas');
  checker.width = checker.height = 20;
  const checkerCtx = checker.getContext('2d');
  checkerCtx.fillStyle = '#f9fbfc';
  checkerCtx.fillRect(0, 0, 20, 20);
  checkerCtx.fillStyle = '#dce3e7';
  checkerCtx.fillRect(0, 0, 10, 10);
  checkerCtx.fillRect(10, 10, 10, 10);
  const pattern = context.createPattern(checker, 'repeat');

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const createEditor = () => new Worker('/dtf-studio/worker.js');
  let editor, pendingArtwork, sampleRequest = 0;
  let sequence = 0, sourceId = 0, file, original, originalUrl, detected, ready = false;
  let activePreset = null, manualPresetValues = null;
  let picture, print = null, zoom = 1, zoomMode = 'fit', center = [0, 0];
  let comparing = false, committedEdit, editingField;
  let tool = 'pan', view = 'shirt', gesture, revisions = 0, previewRequest, previewTimer, redraw;
  let deleted = [], strokes = [], outputRequest, outgoing, outgoingId;
  const bridgeId = new URLSearchParams(location.search).get('sheet');
  const channel = /^[a-f0-9-]{24,64}$/i.test(bridgeId || '') && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('ssb-dtf-studio-' + bridgeId)
    : null;
  if (channel) $('send').hidden = false;

  function report(message, error = false) {
    $('status').textContent = message;
    $('status').dataset.error = String(error);
  }

  function nextId() { return ++sequence; }

  function settings() {
    const values = { deleted: deleted.slice() };
    for (const name of settingsNames) {
      const input = $(name);
      values[name] = input.type === 'checkbox' ? input.checked
        : ['range', 'number'].includes(input.type) ? input.valueAsNumber
        : input.value;
    }
    return values;
  }

  function canRender() {
    return ready && !pendingArtwork && print && levelsValid() && inputs.every(input => input.checkValidity());
  }

  function validPngSize({ width, height }) {
    return width >= 1 && height >= 1 && width <= MAX_PNG_DIMENSION && height <= MAX_PNG_DIMENSION;
  }

  function exportDimensions() {
    const percent = exportScale.value === 'custom' ? exportPercent.valueAsNumber : Number(exportScale.value);
    if (!print || !Number.isFinite(percent) || percent < 100) return null;
    return {
      width: Math.round(print.width * (percent / 100)),
      height: Math.round(print.height * (percent / 100))
    };
  }

  function enlargesSource(size) {
    return (size.width > print.width || size.height > print.height) &&
      (size.width > original.naturalWidth || size.height > original.naturalHeight);
  }

  function comparisonSize() {
    const size = exportDimensions();
    return ready && size && validPngSize(size) && (size.width > print.width || size.height > print.height) ? size : null;
  }

  function toggleComparison() {
    if (!comparisonSize()) return;
    comparing = !comparing;
    if (comparing && view === 'original') selectView('shirt');
    else queuePreview(0);
  }

  function updateExportControls(outputBlocked) {
    $('custom-export-scale').hidden = exportScale.value !== 'custom';
    const size = exportDimensions();
    const valid = size && validPngSize(size);
    $('upscale-detail-field').hidden = !(valid && enlargesSource(size));
    let summary = 'Open artwork to see the export size.';
    if (original) summary = 'Set a valid width in Print Prep to see the export size.';
    if (print && !size) summary = 'Enter a size of 100% or more.';
    if (size && !valid) summary = 'These dimensions exceed the PNG format range. Lower the scale or print width.';
    if (valid) {
      const { width, height } = size;
      summary = width + ' × ' + height + ' px · ' + (width / DPI).toFixed(2) + ' × ' + (height / DPI).toFixed(2) + ' in · 300 DPI';
      if (width > print.width) summary += ' · ' + Math.max(1, Math.round(print.ppi * print.width / width)) + ' source PPI';
    }
    const invalid = invalidSetting();
    const fix = $('fix-setting');
    fix.hidden = !ready || !invalid;
    if (invalid) {
      const label = invalid.labels[0].firstChild.textContent.trim();
      fix.textContent = 'Review ' + label.toLowerCase();
    }
    $('export').disabled = outputBlocked || !valid;
    exportSize.dataset.error = String(Boolean(print && !valid));
    if (exportSize.textContent !== summary) exportSize.textContent = summary;
    const compareSize = comparisonSize();
    compareButton.disabled = !compareSize;
    compareButton.setAttribute('aria-pressed', String(Boolean(compareSize && comparing)));
    $('compare-slider').hidden = !compareSize || !comparing;
  }

  function invalidSetting() {
    return inputs.find(input => !input.checkValidity()) || (!levelsValid() && levelFields[0]);
  }

  function levelsValid() {
    return levelFields[0].valueAsNumber < levelFields[1].valueAsNumber;
  }

  function applyFieldValues(fields, values) {
    for (const field of fields) {
      if (field.type === 'checkbox') field.checked = values[field.id];
      else field.value = values[field.id];
    }
  }

  function captureEdit() {
    return {
      values: Object.fromEntries(historyFields.map(field => [field.id, fieldValue(field)])),
      deleted: deleted.slice(), strokes: strokes.slice(), activePreset, manualPresetValues
    };
  }

  function updateHistoryButtons() {
    $('undo-edit').disabled = !undoStack.length;
    $('redo-edit').disabled = !redoStack.length;
  }

  function recordEdit(field = null) {
    if (!committedEdit) return;
    const next = captureEdit();
    const sameList = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
    if (next.activePreset === committedEdit.activePreset && next.manualPresetValues === committedEdit.manualPresetValues &&
        sameList(next.strokes, committedEdit.strokes) && sameList(next.deleted, committedEdit.deleted) &&
        historyFields.every(input => next.values[input.id] === committedEdit.values[input.id])) return;
    if (!field || editingField !== field) {
      undoStack.push(committedEdit);
      if (undoStack.length > 100) undoStack.shift();
    }
    committedEdit = next;
    editingField = field;
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function moveHistory(redo) {
    if (gesture) return;
    const from = redo ? redoStack : undoStack;
    const to = redo ? undoStack : redoStack;
    const edit = from.pop();
    if (!edit) return;
    to.push(committedEdit);
    committedEdit = edit;
    editingField = null;
    applyFieldValues(historyFields, edit.values);
    deleted = edit.deleted.slice();
    strokes = edit.strokes.slice();
    activePreset = edit.activePreset;
    manualPresetValues = edit.manualPresetValues;
    renderDeleted();
    updatePrint();
    updateZoom();
    updateHistoryButtons();
    queuePreview(0);
    report(redo ? 'Edit redone.' : 'Edit undone.');
  }

  function applyQuickPreset(preset) {
    manualPresetValues ??= Object.fromEntries(presetFields.map(field => [field.id, fieldValue(field)]));
    activePreset = preset;
    applyFieldValues(presetFields, preset.values);
    recordEdit();
    if (view === 'original') selectView('transparent');
    else queuePreview(0);
    report('Applied preset: ' + preset.name + '.');
  }

  function clearQuickPreset() {
    if (!activePreset) return;
    const previous = activePreset;
    applyFieldValues(presetFields, manualPresetValues);
    activePreset = manualPresetValues = null;
    recordEdit();
    if (document.activeElement === clearPresetButton) previous.button.focus();
    queuePreview(0);
    report('Preset cleared. Restored your manual settings.');
  }

  function finishArtworkStart(preset) {
    if (preset) applyQuickPreset(preset);
    artworkStart.close();
    stage.focus({ preventScroll: true });
  }

  function previewShirtColor() {
    if ($('separate-shirt').checked) return $('shirt').value;
    return inkMode.value === 'black' ? '#e5ded2' : $('knockout').value;
  }

  function updateControls() {
    const blackInk = inkMode.value === 'black';
    const outputBlocked = !canRender() || Boolean(outputRequest || outgoing);
    $('send').disabled = outputBlocked;
    $('open-art').disabled = $('browse-canvas').disabled = $('demo').disabled = Boolean(outputRequest || outgoing);
    updateExportControls(outputBlocked);
    $('clear-eraser').disabled = !strokes.length;
    $('removeInterior').disabled = !$('removeBackground').checked;
    $('shirt').disabled = !$('separate-shirt').checked;
    for (const button of $('shirt-swatches').children) {
      button.setAttribute('aria-pressed', String($('separate-shirt').checked && $('shirt').value === button.dataset.shirt));
    }
    const shirtColor = previewShirtColor();
    const knockoutColor = $('knockout').value;
    $('shirt-icon-fill').setAttribute('fill', shirtColor);
    garmentTool.setAttribute('aria-label', 'Shirt preview color ' + shirtColor.toUpperCase() + ' (T)');
    $('knockout-icon-fill').setAttribute('fill', blackInk ? 'none' : knockoutColor);
    $('knockout-tool').setAttribute('aria-label', blackInk ? 'Knockout off in black ink mode' : 'Knockout color ' + knockoutColor.toUpperCase());
    $('knockout-tool').disabled = blackInk;
    $('sample-knockout').disabled = !ready || blackInk;
    $('auto-color').disabled = !ready || blackInk;
    $('black-mode-help').hidden = !blackInk;
    $('levels-error').hidden = !(levelFields[0].valueAsNumber >= levelFields[1].valueAsNumber);
    for (const control of knockoutControls) control.disabled = blackInk;
    if (blackInk && tool === 'sample') changeTool('pan');
    for (const preset of quickPresets) {
      preset.button.setAttribute('aria-pressed', String(activePreset === preset));
    }
    clearPresetButton.hidden = !activePreset;
    const modified = activePreset && presetFields.some(field => String(fieldValue(field)) !== String(activePreset.values[field.id]));
    const guide = activePreset ? activePreset.name + (modified ? ' · Modified' : '') + '. Clear to restore your manual settings.'
      : 'Manual settings';
    if (presetGuide.textContent !== guide) presetGuide.textContent = guide;
    for (const input of inputs.filter(node => node.hasAttribute('data-unit'))) {
      const output = document.querySelector('output[for="' + input.id + '"]');
      output.value = input.value + input.dataset.unit;
    }
  }

  function updatePrint() {
    if (!original || !$('print-width').checkValidity()) {
      print = null;
      $('print-height').value = '—';
      return;
    }
    const width = Math.round($('print-width').valueAsNumber * DPI);
    const height = Math.max(1, Math.round(width * original.naturalHeight / original.naturalWidth));
    const ppi = Math.max(1, original.naturalWidth / (width / DPI));
    $('print-height').value = (height / DPI).toFixed(2);
    $('art-meta').textContent = width + ' × ' + height + ' px · ' + Math.round(ppi) + ' source PPI';
    $('art-meta').dataset.warning = String(ppi < 300);
    if (!validPngSize({ width, height })) {
      print = null;
      report('Reduce the print width. These dimensions exceed the PNG format range.', true);
      return;
    }
    if (print && print.width === width && print.height === height) return;
    const relative = print ? [center[0] / print.width, center[1] / print.height] : [0.5, 0.5];
    print = { width, height, ppi };
    center = [relative[0] * width, relative[1] * height];
    discardPicture();
    if (zoomMode === 'fit') fit();
  }

  function viewport() {
    const w = stage.clientWidth, h = stage.clientHeight;
    const originX = w / 2 - center[0] * zoom;
    const originY = h / 2 - center[1] * zoom;
    return { w, h, originX, originY };
  }

  function fit() {
    if (!print) return;
    center = [print.width / 2, print.height / 2];
    zoom = Math.min(1, Math.max(0.015, Math.min((stage.clientWidth - 40) / print.width, (stage.clientHeight - 40) / print.height)));
    zoomMode = 'fit';
  }

  function patternRadii(w, h) {
    const max = Math.max(24, Math.min(105, Math.min(w, h) / 2 - 22));
    return { min: Math.min(34, max * 0.45), max };
  }

  function handleOffset(w, h) {
    const { min, max } = patternRadii(w, h);
    const angle = angleField.valueAsNumber * Math.PI / 180;
    const lpi = lpiField.valueAsNumber;
    const pitch = (1 / lpi - 1 / maxLpi) / (1 / minLpi - 1 / maxLpi);
    const radius = min + (max - min) * pitch;
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle), radius, angle };
  }

  function drawPatternControl(w, h) {
    patternControl.hidden = !ready || !print || tool !== 'pattern' || view === 'original' ||
      !angleField.checkValidity() || !lpiField.checkValidity();
    if (patternControl.hidden) return;
    const { x, y, radius, angle } = handleOffset(w, h);
    const guide = $('pattern-guide');
    guide.style.width = radius + 'px';
    guide.style.transform = 'rotate(' + angle + 'rad)';
    patternHandle.style.transform = 'translate(' + (x - 16) + 'px, ' + (y - 16) + 'px)';
    $('pattern-readout').value = angleField.valueAsNumber + '° · ' + lpiField.value + ' LPI';
  }

  function setPattern(angle, lpi) {
    const normalized = ((Math.round(angle * 10) % 3600 + 3600) % 3600) / 10;
    const frequency = clamp(Math.round(lpi), minLpi, maxLpi);
    if (angleField.valueAsNumber === normalized && lpiField.valueAsNumber === frequency) return;
    angleField.value = String(normalized);
    lpiField.value = String(frequency);
    if (!gesture) recordEdit();
    queuePreview(0);
  }

  function discardPicture() {
    picture?.bitmap.close();
    picture?.comparison?.close();
    picture = null;
  }

  function draw() {
    if (redraw) return;
    redraw = requestAnimationFrame(() => {
      redraw = 0;
      const { w, h, originX, originY } = viewport();
      const ratio = Math.min(2, devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, w, h);
      drawPatternControl(w, h);
      const size = comparing ? comparisonSize() : null;
      compareOverlay.hidden = !size;
      if (!print || !original) return;
      const width = print.width * zoom, height = print.height * zoom;
      context.fillStyle = view === 'shirt' ? previewShirtColor() : pattern;
      context.fillRect(originX, originY, width, height);
      context.imageSmoothingEnabled = zoom < 1;
      if (view === 'original') context.drawImage(original, originX, originY, width, height);
      else if (picture) {
        const b = picture.bounds;
        context.drawImage(picture.bitmap, originX + b.x * zoom, originY + b.y * zoom, b.w * zoom, b.h * zoom);
      }
      if (size) {
        const split = compareSplit.valueAsNumber;
        const matching = picture?.comparison && picture.size.width === size.width && picture.size.height === size.height &&
          picture.upscaleDetail === upscaleDetail.value;
        const before = '1× · ' + print.width + ' × ' + print.height;
        const after = matching ? 'Upscaled · ' + size.width + ' × ' + size.height : 'Rendering upscale…';
        if ($('compare-before').textContent !== before) $('compare-before').textContent = before;
        if ($('compare-after').textContent !== after) $('compare-after').textContent = after;
        compareOverlay.style.setProperty('--compare-split', split + '%');
        if (matching) {
          const x = w * split / 100;
          const b = picture.bounds;
          context.save();
          context.beginPath();
          context.rect(x, 0, w - x, h);
          context.clip();
          context.fillRect(originX, originY, width, height);
          context.drawImage(picture.comparison, originX + b.x * zoom, originY + b.y * zoom, b.w * zoom, b.h * zoom);
          context.restore();
        }
      }
      if (gesture?.stroke && view !== 'original') {
        const { points, size, mode } = gesture.stroke;
        const display = ([x, y]) => [originX + x * width, originY + y * height];
        context.save();
        context.beginPath();
        context.rect(originX, originY, width, height);
        context.clip();
        context.beginPath();
        context.moveTo(...display(points[0]));
        for (const point of points.slice(1)) context.lineTo(...display(point));
        context.lineCap = context.lineJoin = 'round';
        context.strokeStyle = context.fillStyle = mode === 'solid' ? '#ffbf608c' : '#5fe2c58c';
        context.lineWidth = size * DPI * zoom;
        if (points.length > 1) context.stroke();
        else {
          const [x, y] = display(points[0]);
          context.arc(x, y, context.lineWidth / 2, 0, 2 * Math.PI);
          context.fill();
        }
        context.restore();
      }
    });
  }

  function queuePreview(delay = 90) {
    draw();
    updateControls();
    revisions++;
    clearTimeout(previewTimer);
    if (!canRender() || view === 'original' || outputRequest || previewRequest) return;
    previewTimer = setTimeout(requestPreview, delay);
  }

  function requestPreview() {
    if (!canRender() || outputRequest || previewRequest) return;
    const { w, h, originX, originY } = viewport();
    const extra = 200 / zoom;
    const x = Math.max(0, Math.floor(-originX / zoom - extra));
    const y = Math.max(0, Math.floor(-originY / zoom - extra));
    const right = Math.min(print.width, Math.ceil((w - originX) / zoom + extra));
    const bottom = Math.min(print.height, Math.ceil((h - originY) / zoom + extra));
    if (right <= x || bottom <= y) return;
    const bounds = { x, y, w: right - x, h: bottom - y };
    const scale = Math.min(1, zoom * 1.8, 2200 / Math.max(bounds.w, bounds.h));
    const size = comparing ? comparisonSize() : null;
    let comparison;
    if (size) {
      const sx = size.width / print.width, sy = size.height / print.height;
      const region = { x: x * sx, y: y * sy, w: bounds.w * sx, h: bounds.h * sy };
      comparison = { ...size, bounds: region, sharpEdges: upscaleDetail.value === 'sharp' && enlargesSource(size),
        scale: Math.min(1, zoom * 1.8 / Math.max(sx, sy), 2200 / Math.max(region.w, region.h)) };
    }
    const id = nextId();
    previewRequest = { id, revision: revisions, size, upscaleDetail: upscaleDetail.value };
    editor.postMessage({ type: 'preview', id, sourceId, bounds, scale, ...print, comparison, settings: settings(), strokes });
  }

  function updateZoom() {
    $('zoom-label').value = zoomMode === 'fit' ? 'Fit' : Math.round(zoom * 100) + '%';
    $('zoom').value = String(Math.round(zoom * 100));
    for (const b of all('[data-zoom]')) b.setAttribute('aria-pressed', String(b.dataset.zoom === zoomMode));
  }

  function reposition(mode, next, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
    if (!print) return;
    if (mode === 'fit') fit();
    else {
      const { w, h, originX, originY } = viewport();
      const px = (x - originX) / zoom, py = (y - originY) / zoom;
      zoom = clamp(next, 0.015, 4);
      center = [px + (w / 2 - x) / zoom, py + (h / 2 - y) / zoom];
      zoomMode = mode;
    }
    updateZoom();
    queuePreview(50);
  }

  function changeTool(next) {
    tool = next;
    stage.dataset.tool = next;
    $('brush-cursor').hidden = true;
    for (const b of stageTools) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
    if (tool === 'sample' || tool === 'delete') report(tool === 'sample' ? 'Click a color to knock it out.' : 'Click a color to remove it from the artwork.');
    else if (tool === 'erase') report('Drag on the artwork to erase. Use [ and ] to change brush size.');
    else if (tool === 'solid') report('Paint over small text or other details to keep their original colors solid.');
    else if (tool === 'pattern') {
      if (view === 'original') selectView('transparent');
      report('Drag the handle around to rotate the pattern. Drag outward for larger dots or lines.');
    }
    else if (ready) report('Drag to pan. Scroll to zoom.');
    draw();
  }

  function selectView(next) {
    view = next;
    if (view === 'original') comparing = false;
    for (const b of all('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    queuePreview(10);
  }

  function refreshSetups(selected = setupList.value) {
    const options = [];
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(setupPrefix)) continue;
        try {
          const setup = JSON.parse(localStorage.getItem(key));
          if (typeof setup?.name === 'string' && setup.values) options.push(new Option(setup.name, key));
        } catch { /* A damaged setup does not block other setups. */ }
      }
    } catch {
      $('setup-save').disabled = true;
      setupList.replaceChildren(new Option('Browser storage unavailable', ''));
      $('setup-load').disabled = $('setup-delete').disabled = true;
      return;
    }
    options.sort((a, b) => a.text.localeCompare(b.text));
    setupList.replaceChildren(new Option(options.length ? 'Choose a setup' : 'No setups saved yet', ''), ...options);
    setupList.value = options.some(option => option.value === selected) ? selected : '';
    $('setup-load').disabled = $('setup-delete').disabled = !setupList.value;
  }

  function loadSetup() {
    try {
      const setup = JSON.parse(localStorage.getItem(setupList.value));
      // Existing setups used artwork color with neutral levels.
      const values = { 'ink-mode': inkMode.options[0].value,
        ...Object.fromEntries(levelFields.map(field => [field.id, field.defaultValue])), ...setup.values };
      const saved = setupFields.filter(field => Object.hasOwn(values, field.id));
      for (const field of saved) {
        const value = values[field.id];
        const candidate = field.cloneNode(true);
        if (field.type === 'checkbox') {
          if (typeof value !== 'boolean') throw new Error();
        } else {
          candidate.value = value;
          if (typeof value !== 'string' || candidate.value !== value || !candidate.checkValidity()) throw new Error();
        }
      }
      if (Number(values['level-black']) >= Number(values['level-white'])) throw new Error();
      applyFieldValues(saved, values);
      activePreset = manualPresetValues = null;
      setupName.value = setup.name;
      recordEdit();
      queuePreview(0);
      report('Loaded setup: ' + setup.name + '.');
    } catch {
      report('This setup could not be loaded.', true);
    }
  }

  function atStage(event) {
    const rect = stage.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  function artPoint([x, y]) {
    const { originX, originY } = viewport();
    return [(x - originX) / (zoom * print.width), (y - originY) / (zoom * print.height)];
  }

  function pick(point, deleting) {
    const pick = document.createElement('canvas');
    pick.width = pick.height = 1;
    const ctx = pick.getContext('2d', { willReadFrequently: true });
    const x = clamp(Math.floor(point[0] * original.naturalWidth), 0, original.naturalWidth - 1);
    const y = clamp(Math.floor(point[1] * original.naturalHeight), 0, original.naturalHeight - 1);
    ctx.drawImage(original, x, y, 1, 1, 0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (a < 12) return report('Choose a visible color in the original artwork.', true);
    const color = '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('');
    if (deleting && !deleted.includes(color)) {
      if (deleted.length >= 24) return report('Remove a saved color before adding another.', true);
      deleted.push(color);
      renderDeleted();
    } else if (!deleting) $('knockout').value = color;
    recordEdit();
    queuePreview(0);
    report(deleting ? 'Removing ' + color + ' from the artwork.' : 'Knockout color set to ' + color + '.');
  }

  function renderDeleted() {
    $('deleted-colors').replaceChildren(...deleted.map((color, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = 'Restore ' + color;
      const marker = document.createElement('i');
      marker.style.backgroundColor = color;
      marker.setAttribute('aria-hidden', 'true');
      button.append(marker, color + ' ×');
      button.onclick = () => {
        deleted.splice(index, 1);
        renderDeleted();
        recordEdit();
        queuePreview();
      };
      return button;
    }));
  }

  function cancelOpening() {
    if (!pendingArtwork) return;
    pendingArtwork.onImport?.(false);
    pendingArtwork.worker?.terminate();
    URL.revokeObjectURL(pendingArtwork.url);
    pendingArtwork = null;
  }

  // Vector Studio opens a fresh DTF tab. Only that tab accepts the PNG.
  function receiveVector() {
    const token = /^#vector=([a-f0-9-]{36})$/i.exec(location.hash);
    if (!token || typeof BroadcastChannel === 'undefined') return;
    history.replaceState(history.state, '', location.pathname + location.search);
    const inbox = new BroadcastChannel('ssb-vector-' + token[1]);
    const timer = setTimeout(() => finish(false), 90000);
    let used = false, closed = false;
    function finish(ok) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      inbox.postMessage({type:'imported',ok});
      inbox.close();
    }
    inbox.onmessage = ({data}) => {
      if (used || data?.type !== 'vector-png') return;
      used = true;
      if (file || pendingArtwork || !(data.blob instanceof Blob) || data.blob.type !== 'image/png'
          || data.blob.size > 50 * 1024 * 1024) return finish(false);
      const name = String(data.name || 'vector.png').replace(/[^a-z0-9._ -]/gi, '_');
      openArtwork(new File([data.blob], name, {type:'image/png'}), true, finish);
    };
    inbox.postMessage({type:'dtf-ready'});
  }
  async function openArtwork(input, promptForPreset = true, onImport) {
    if (!input || outputRequest || outgoing) return;
    cancelOpening();
    if (!/^image\/(png|jpeg|webp)$/.test(input.type) || input.size > 50 * 1024 * 1024) {
      queuePreview();
      report('Choose a PNG, JPG or WebP file up to 50 MB.', true);
      return;
    }
    sampleRequest++;
    const next = { input, promptForPreset, onImport, id: nextId(), img: new Image(), url: URL.createObjectURL(input) };
    pendingArtwork = next;
    updateControls();
    report('Opening ' + input.name + '…');
    function failed() {
      if (pendingArtwork !== next) return;
      cancelOpening();
      queuePreview();
      report('Could not open ' + input.name + '. Choose another PNG, JPG or WebP.', true);
    }
    try {
      next.img.src = next.url;
      await next.img.decode();
      if (pendingArtwork !== next) return;
      next.worker = createEditor();
      next.worker.onerror = failed;
      next.worker.onmessage = ({ data }) => {
        if (pendingArtwork !== next) return;
        if (data.type !== 'loaded') return failed();
        commitArtwork(next, data);
      };
      next.worker.postMessage({ type: 'load', id: next.id, file: input });
    } catch { failed(); }
  }

  function commitArtwork(next, data) {
    editor?.terminate();
    if (originalUrl) URL.revokeObjectURL(originalUrl);
    pendingArtwork = null;
    editor = next.worker;
    editor.onmessage = onEditorMessage;
    editor.onerror = onEditorError;
    originalUrl = next.url;
    original = next.img;
    file = next.input;
    sourceId = next.id;
    ready = true;
    gesture = print = previewRequest = null;
    activePreset = manualPresetValues = null;
    if (artworkStart.open) artworkStart.close();
    for (const field of inputs) {
      if (field.type === 'checkbox') field.checked = field.defaultChecked;
      else if (field.tagName === 'SELECT') field.selectedIndex = 0;
      else field.value = field.defaultValue;
    }
    exportScale.value = '100';
    exportPercent.value = exportPercent.defaultValue;
    upscaleDetail.selectedIndex = 0;
    comparing = false;
    compareSplit.value = compareSplit.defaultValue;
    committedEdit = editingField = null;
    undoStack.length = redoStack.length = 0;
    updateHistoryButtons();
    delete stage.dataset.dragging;
    discardPicture();
    deleted = [];
    strokes = [];
    renderDeleted();
    selectView('shirt');
    changeTool('pan');
    $('stage-empty').hidden = true;
    $('artwork-name').textContent = file.name;
    $('artwork-name').hidden = false;
    setupName.value = '';
    refreshSetups('');
    detected = data.background;
    $('print-width').value = String(Number((data.width / DPI).toFixed(6)));
    zoomMode = 'fit';
    updatePrint();
    updateZoom();
    committedEdit = captureEdit();
    queuePreview(0);
    next.onImport?.(true);
    report(data.background ? 'Artwork ready. Detected background ' + data.background + '.' : 'Artwork ready.');
    if (next.promptForPreset && print) {
      startPresets.hidden = true;
      startPresetButton.setAttribute('aria-expanded', 'false');
      artworkStart.showModal();
    }
  }

  function useSample() {
    cancelOpening();
    const initialId = ++sampleRequest;
    const sample = document.createElement('canvas');
    sample.width = 2100;
    sample.height = 1500;
    const ctx = sample.getContext('2d');
    ctx.scale(3, 3);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 700, 500);
    const blend = ctx.createRadialGradient(350, 245, 30, 350, 245, 250);
    blend.addColorStop(0, '#d67235');
    blend.addColorStop(0.58, '#6a3318');
    blend.addColorStop(1, '#000000');
    ctx.fillStyle = blend;
    ctx.fillRect(0, 0, 700, 500);
    ctx.strokeStyle = '#f5b462';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(350, 245, 180, 0.14 * Math.PI, 0.86 * Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(350, 259, 180, 1.16 * Math.PI, 1.84 * Math.PI); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe7bb';
    ctx.font = 'bold 19px system-ui';
    ctx.fillText('MASTER PRINTLAB', 350, 175);
    ctx.font = 'italic 900 99px system-ui';
    ctx.fillText('PRINT', 350, 270);
    ctx.fillStyle = '#ffa552';
    ctx.fillText('CLUB', 350, 350);
    sample.toBlob(blob => {
      if (blob && initialId === sampleRequest && !pendingArtwork) openArtwork(new File([blob], 'print-club.png', { type: 'image/png' }), false);
    });
  }

  function requestOutput(action) {
    if (!canRender() || outputRequest || outgoing) return;
    const dimensions = action === 'download' ? exportDimensions() : print;
    if (!dimensions || !validPngSize(dimensions)) return;
    const { width, height } = dimensions;
    outputRequest = { id: nextId(), action, sourcePpi: print.ppi };
    updateControls();
    report('Rendering a transparent PNG at 300 DPI…');
    editor.postMessage({
      type: 'output', id: outputRequest.id, sourceId, width, height,
      bounds: { x: 0, y: 0, w: width, h: height }, scale: 1,
      sharpEdges: action === 'download' && upscaleDetail.value === 'sharp' && enlargesSource(dimensions),
      settings: settings(), strokes
    });
  }

  function deliverOutput(blob, action, sourcePpi) {
    const name = file.name.replace(/\.[^.]+$/, '') + '-dtf.png';
    if (action === 'download') {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
      report('PNG downloaded at 300 DPI.');
      return;
    }
    outgoingId = crypto.randomUUID();
    report('Sending artwork to your open sheet…');
    outgoing = setTimeout(() => {
      outgoing = null;
      updateControls();
      report('The sheet did not respond. Keep the original Smart Sheet Builder tab open or use Export PNG.', true);
    }, 20_000);
    channel.postMessage({ type: 'artwork', id: outgoingId, blob, fileName: name, dpi: DPI, sourcePpi });
  }

  function onEditorMessage({ data }) {
    if (data.type === 'preview') {
      const current = previewRequest?.id === data.id ? previewRequest : null;
      if (!current || sourceId !== data.sourceId) {
        data.bitmap.close();
        data.comparison?.close();
        return;
      }
      previewRequest = null;
      discardPicture();
      picture = { bitmap: data.bitmap, bounds: data.bounds, comparison: data.comparison,
        size: current.size, upscaleDetail: current.upscaleDetail };
      draw();
      if (current.revision !== revisions) queuePreview(0);
    } else if (data.id === outputRequest?.id) {
      const { action, sourcePpi } = outputRequest;
      outputRequest = null;
      if (data.type === 'output') deliverOutput(data.blob, action, sourcePpi);
      else report(data.message, true);
      queuePreview();
    } else if (data.type === 'error') {
      if (previewRequest?.id === data.id) {
        const current = previewRequest;
        previewRequest = null;
        if (current.revision !== revisions) queuePreview(0);
        else report(data.message, true);
      } else if (data.id === sourceId) {
        $('stage-empty').hidden = false;
        report(data.message, true);
      }
    }
  }

  function onEditorError() {
    ready = false;
    outputRequest = null;
    previewRequest = null;
    if (artworkStart.open) artworkStart.close();
    updateControls();
    report('The editor stopped. Open the artwork again to restart it.', true);
  }

  if (channel) {
    channel.onmessage = ({ data }) => {
      if (data.type !== 'received' || data.id !== outgoingId) return;
      clearTimeout(outgoing);
      outgoing = null;
      outgoingId = null;
      updateControls();
      report(data.ok ? 'Added to Designs. Switch to your Smart Sheet Builder tab to arrange it.' : data.message, !data.ok);
    };
  }

  function showPanel(target, focusHeading) {
    for (const { button, panel } of inspectorPanels) {
      panel.hidden = panel !== target;
      button.setAttribute('aria-pressed', String(panel === target));
    }
    syncGarmentTool();
    if (target?.id === 'panel-presets') loadPresetSamples();
    inspector.scrollTop = 0;
    if (!target) return;
    if (focusHeading) target.querySelector('.panel-title').focus({ preventScroll: true });
    if (matchMedia('(max-width: 720px)').matches) target.scrollIntoView({ block: 'start' });
  }

  function syncGarmentTool() {
    garmentTool.setAttribute('aria-expanded', String(!$('panel-adjustments').hidden && garmentSettings.open));
  }

  garmentSettings.ontoggle = syncGarmentTool;
  garmentTool.onclick = () => {
    garmentSettings.open = true;
    showPanel($('panel-adjustments'), true);
    if (view !== 'shirt') selectView('shirt');
  };
  $('knockout-tool').onclick = () => {
    garmentSettings.open = true;
    showPanel($('panel-adjustments'), false);
    if (view === 'original') selectView('shirt');
    $('knockout').focus();
  };
  for (const { button, panel } of inspectorPanels) {
    button.onclick = event => showPanel(panel, event.detail === 0);
  }

  for (const [name, color] of Object.entries(shirtColors)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = name;
    button.setAttribute('aria-label', name + ' shirt');
    button.style.backgroundColor = color;
    button.dataset.shirt = color;
    button.onclick = () => {
      $('separate-shirt').checked = true;
      $('shirt').value = color;
      recordEdit();
      selectView('shirt');
    };
    $('shirt-swatches').append(button);
  }
  $('sample-knockout').onclick = () => {
    changeTool('sample');
    stage.focus();
  };

  $('open-art').onclick = $('browse-canvas').onclick = () => fileInput.click();
  $('back-to-artwork').onclick = () => {
    stage.scrollIntoView({ block: 'center' });
    (ready ? stage : $('browse-canvas')).focus({ preventScroll: true });
  };
  $('fix-setting').onclick = () => {
    const field = invalidSetting();
    if (!field) return;
    const group = field.closest('details');
    if (group) group.open = true;
    showPanel(field.closest('.inspector-panel'), false);
    field.focus();
  };
  fileInput.onchange = () => {
    openArtwork(fileInput.files[0]);
    fileInput.value = '';
  };
  $('demo').onclick = useSample;
  clearPresetButton.onclick = clearQuickPreset;
  startPresetButton.onclick = () => {
    startPresets.hidden = !startPresets.hidden;
    startPresetButton.setAttribute('aria-expanded', String(!startPresets.hidden));
    if (!startPresets.hidden) {
      loadPresetSamples();
      startPresets.querySelector('button').focus();
    }
  };
  $('start-scratch').onclick = () => finishArtworkStart();
  artworkStart.addEventListener('cancel', event => {
    event.preventDefault();
    finishArtworkStart();
  });
  $('export').onclick = () => requestOutput('download');
  $('send').onclick = () => requestOutput('sheet');
  compareButton.onclick = toggleComparison;
  compareSplit.oninput = draw;
  $('reset-levels').onclick = () => {
    for (const field of levelFields) field.value = field.defaultValue;
    recordEdit();
    queuePreview(0);
  };
  $('setup-form').onsubmit = event => {
    event.preventDefault();
    const name = setupName.value.trim();
    if (!name) {
      setupName.focus();
      return report('Enter a name for the setup.', true);
    }
    if (!levelsValid() || !setupFields.every(field => field.checkValidity())) return report('Correct the print settings before saving.', true);
    const key = setupPrefix + name.toLowerCase();
    const values = Object.fromEntries(setupFields.map(field => [field.id, fieldValue(field)]));
    try {
      localStorage.setItem(key, JSON.stringify({ name, values }));
      refreshSetups(key);
      report('Saved setup: ' + name + '.');
    } catch {
      report('This browser could not save the setup.', true);
    }
  };
  setupList.onchange = () => {
    $('setup-load').disabled = $('setup-delete').disabled = !setupList.value;
  };
  $('setup-load').onclick = loadSetup;
  $('setup-delete').onclick = () => {
    try {
      localStorage.removeItem(setupList.value);
      refreshSetups('');
      setupName.value = '';
      report('Saved setup deleted.');
    } catch {
      report('This browser could not delete the setup.', true);
    }
  };
  window.addEventListener('storage', event => {
    if (event.key === null || event.key.startsWith(setupPrefix)) refreshSetups();
  });
  for (const button of stageTools) button.onclick = () => changeTool(button.dataset.tool);
  for (const button of all('[data-view]')) button.onclick = () => selectView(button.dataset.view);
  for (const button of all('[data-zoom]')) button.onclick = () => reposition(button.dataset.zoom, Number(button.dataset.zoom));
  $('zoom').oninput = () => reposition('custom', $('zoom').valueAsNumber / 100);
  for (const button of all('[data-color], [data-preset]')) button.onclick = () => {
    if (button.dataset.color) $('knockout').value = button.dataset.color;
    else {
      const [input, value] = button.dataset.preset.split(':');
      $(input).value = value;
    }
    recordEdit();
    queuePreview();
  };
  $('auto-color').onclick = () => {
    if (!detected) return report('No solid background detected. Use Pick ink to choose one.', true);
    $('knockout').value = detected;
    recordEdit();
    report('Knockout color set to detected background ' + detected + '.');
    queuePreview();
  };
  inspector.addEventListener('input', event => {
    if (event.target.closest('#setup-form')) return;
    recordEdit(event.target);
    if (event.target === exportScale || event.target === exportPercent || event.target === upscaleDetail) {
      queuePreview(0);
      return;
    }
    if (event.target.id === 'print-width') {
      updatePrint();
      updateZoom();
    }
    if (event.target.id === 'removeBackground' && event.target.checked && !detected) {
      report('No solid background detected. Use Delete color or the eraser.', true);
    }
    if (event.target.id === 'brush') updateControls();
    else queuePreview();
  });
  inspector.addEventListener('change', () => { editingField = null; });
  $('undo-edit').onclick = () => moveHistory(false);
  $('redo-edit').onclick = () => moveHistory(true);
  $('clear-eraser').onclick = () => {
    strokes = [];
    recordEdit();
    queuePreview(0);
    report('Brush strokes cleared.');
  };
  patternHandle.onkeydown = event => {
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const adjustment = arrows[event.key];
    if (!adjustment) return;
    event.preventDefault();
    event.stopPropagation();
    setPattern(angleField.valueAsNumber + adjustment[0] * (event.shiftKey ? 15 : 1), lpiField.valueAsNumber + adjustment[1]);
  };
  stage.addEventListener('wheel', event => {
    if (!print) return;
    event.preventDefault();
    reposition('custom', zoom * Math.exp(-event.deltaY * 0.0018), ...atStage(event));
  }, { passive: false });
  stage.onpointerdown = event => {
    if (!print || !ready || gesture || ![0, 1].includes(event.button)) return;
    const position = atStage(event);
    if (event.button === 0 && patternHandle.contains(event.target)) {
      const { w, h } = viewport();
      const { x, y } = handleOffset(w, h);
      event.preventDefault();
      patternHandle.focus({ preventScroll: true });
      stage.setPointerCapture(event.pointerId);
      gesture = { id: event.pointerId, patternOffset: [position[0] - w / 2 - x, position[1] - h / 2 - y] };
      stage.dataset.dragging = 'true';
      return;
    }
    const point = artPoint(position);
    const within = point.every(value => value >= 0 && value <= 1);
    const mode = event.button === 1 ? 'pan' : tool;
    if (mode === 'sample' || mode === 'delete') {
      if (within) pick(point, mode === 'delete');
      return;
    }
    const brush = mode === 'erase' || mode === 'solid';
    if (brush && !within) return;
    event.preventDefault();
    stage.focus({ preventScroll: true });
    stage.setPointerCapture(event.pointerId);
    gesture = { id: event.pointerId, position };
    if (brush) {
      gesture.stroke = { mode, size: $('brush').valueAsNumber, points: [point] };
      if (view === 'original') selectView('transparent');
    } else stage.dataset.dragging = 'true';
    draw();
  };
  stage.onpointermove = event => {
    const position = atStage(event);
    if (print && (tool === 'erase' || tool === 'solid')) {
      const cursor = $('brush-cursor');
      const diameter = $('brush').valueAsNumber * DPI * zoom;
      cursor.hidden = false;
      Object.assign(cursor.style, { left: position[0] + 'px', top: position[1] + 'px', width: diameter + 'px', height: diameter + 'px' });
    }
    if (gesture?.id !== event.pointerId) return;
    if (gesture.patternOffset) {
      const { w, h } = viewport();
      const dx = position[0] - w / 2 - gesture.patternOffset[0];
      const dy = position[1] - h / 2 - gesture.patternOffset[1];
      const { min, max } = patternRadii(w, h);
      const radius = Math.hypot(dx, dy);
      const pitch = clamp((radius - min) / (max - min), 0, 1);
      const lpi = 1 / (1 / maxLpi + pitch * (1 / minLpi - 1 / maxLpi));
      const angle = radius < 6 ? angleField.valueAsNumber : Math.atan2(dy, dx) * 180 / Math.PI;
      setPattern(angle, lpi);
    } else if (gesture.stroke) {
      const delta = Math.hypot(position[0] - gesture.position[0], position[1] - gesture.position[1]);
      if (delta >= 0.9) {
        gesture.stroke.points.push(artPoint(position));
        gesture.position = position;
      }
      draw();
    } else {
      center[0] = clamp(center[0] - (position[0] - gesture.position[0]) / zoom, 0, print.width);
      center[1] = clamp(center[1] - (position[1] - gesture.position[1]) / zoom, 0, print.height);
      gesture.position = position;
      if (zoomMode === 'fit') zoomMode = 'custom';
      updateZoom();
      queuePreview(85);
    }
  };
  function finishGesture(event, commit) {
    if (gesture?.id !== event.pointerId) return;
    if (commit && gesture.stroke) {
      const point = artPoint(atStage(event));
      const last = gesture.stroke.points.at(-1);
      if (point[0] !== last[0] || point[1] !== last[1]) gesture.stroke.points.push(point);
      strokes.push(gesture.stroke);
    }
    if ((gesture.stroke && commit) || gesture.patternOffset) recordEdit();
    gesture = null;
    delete stage.dataset.dragging;
    queuePreview(0);
  }
  stage.onpointerup = event => finishGesture(event, true);
  stage.onpointercancel = event => finishGesture(event, false);
  stage.onpointerleave = () => { $('brush-cursor').hidden = true; };
  stage.onkeydown = event => {
    if (!print) return;
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (move) {
      event.preventDefault();
      center[0] = clamp(center[0] + move[0] * 42 / zoom, 0, print.width);
      center[1] = clamp(center[1] + move[1] * 42 / zoom, 0, print.height);
      zoomMode = 'custom';
      updateZoom();
      queuePreview();
    } else if (['+', '=', '-'].includes(event.key)) {
      event.preventDefault();
      reposition('custom', zoom * (event.key === '-' ? 0.8 : 1.25));
    }
  };

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || artworkStart.open || event.target.matches('input, select, textarea, [contenteditable]') || !ready) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (!event.altKey && (key === 'z' || key === 'y')) {
        event.preventDefault();
        moveHistory(key === 'y' || event.shiftKey);
      }
      return;
    }
    if (event.altKey) return;
    const toolButton = stageTools.find(button => button.dataset.shortcut === key);
    if (toolButton && !toolButton.disabled) {
      event.preventDefault();
      changeTool(toolButton.dataset.tool);
    } else if (key === 't') {
      event.preventDefault();
      garmentTool.click();
    } else if (key === 'c') {
      event.preventDefault();
      toggleComparison();
    } else if (key === 'f') {
      event.preventDefault();
      reposition('fit');
    }
    if (event.key === '[' || event.key === ']') {
      event.preventDefault();
      if (event.key === '[') $('brush').stepDown();
      else $('brush').stepUp();
      recordEdit($('brush'));
      updateControls();
    } else if (event.key === 'Escape') changeTool('pan');
  });

  stage.ondragover = event => { event.preventDefault(); stage.dataset.drop = 'true'; };
  stage.ondragleave = () => { delete stage.dataset.drop; };
  stage.ondrop = event => {
    event.preventDefault();
    delete stage.dataset.drop;
    openArtwork(event.dataTransfer.files[0]);
  };
  // Render each texture once on the same tonal ramp with the PNG preview renderer.
  // A separate worker keeps the sample source independent from the open artwork.
  let samplesStarted = false;
  async function loadPresetSamples() {
    if (samplesStarted) return;
    samplesStarted = true;
    let worker;
    try {
      const width = 144, height = 34;
      const ramp = document.createElement('canvas');
      ramp.width = width;
      ramp.height = height;
      const ctx = ramp.getContext('2d');
      const gradient = ctx.createLinearGradient(0, height, width, 0);
      gradient.addColorStop(0, '#262020');
      gradient.addColorStop(1, '#f6bc8f');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      const file = await new Promise(resolve => ramp.toBlob(resolve));
      worker = createEditor();
      let index = 0;
      worker.onerror = () => worker.terminate();
      worker.onmessage = ({ data }) => {
        if (data.type === 'error') { worker.terminate(); return; }
        if (data.type === 'preview') {
          for (const canvas of quickPresets[index].samples) {
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = quickPresets[index].values['ink-mode'] === 'black' ? '#eee2c9' : '#1b2026';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(data.bitmap, 0, 0);
          }
          data.bitmap.close();
          index++;
        }
        if (index === quickPresets.length) { worker.terminate(); return; }
        const values = { deleted: [], knockout: '#000000', shrink: 0, tolerance: 0, ...quickPresets[index].values };
        for (const field of presetFields) {
          if (field.type === 'range' || field.type === 'number') values[field.id] = Number(values[field.id]);
        }
        worker.postMessage({ type: 'preview', id: index + 2, sourceId: 1, width, height, scale: 1,
          bounds: { x: 0, y: 0, w: width, h: height }, settings: values, strokes: [] });
      };
      worker.postMessage({ type: 'load', id: 1, file });
    } catch { worker?.terminate(); }
  }

  for (const container of [$('quick-presets'), startPresets]) {
    let group;
    for (const preset of quickPresets) {
      if (group !== preset.group) {
        group = preset.group;
        const heading = document.createElement('h3');
        heading.textContent = group;
        container.append(heading);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button tool preset-card';
      button.setAttribute('aria-label', preset.name);
      button.title = preset.detail;
      const sample = document.createElement('canvas');
      sample.width = 144;
      sample.height = 34;
      sample.setAttribute('aria-hidden', 'true');
      (preset.samples ??= []).push(sample);
      const detail = document.createElement('small');
      detail.textContent = preset.detail;
      button.append(sample, preset.name, detail);
      if (container === startPresets) button.onclick = () => finishArtworkStart(preset);
      else {
        preset.button = button;
        button.onclick = () => activePreset === preset ? clearQuickPreset() : applyQuickPreset(preset);
      }
      container.append(button);
    }
  }
  new ResizeObserver(() => {
    if (zoomMode === 'fit') { fit(); updateZoom(); }
    queuePreview(50);
  }).observe(stage);
  updateControls();
  refreshSetups();
  receiveVector();
})();
