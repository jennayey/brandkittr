// app.js
// BrandKit client: project list, tabbed editor, live preview, file uploads.

let currentSlug = null;
let project = null;
let previewTimer = null;

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    ...opts
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res;
}

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

// ---------------------------------------------------------------------------
// Project list
// ---------------------------------------------------------------------------

async function loadProjectList() {
  try {
    const res = await api('/api/projects');
    const projects = await res.json();
    const grid = document.getElementById('project-grid');
    const empty = document.getElementById('empty-list');

    if (projects.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }

    empty.classList.add('hidden');
    grid.innerHTML = projects.map(p => `
      <div class="project-card" onclick="openProject('${p.slug}')">
        ${p.thumbnail
          ? `<img class="thumb" src="${p.thumbnail}" alt="">`
          : `<div class="thumb flex items-center justify-center text-2xl" style="color: var(--bk-text-dim);">◎</div>`
        }
        <div class="name">${esc(p.brandName)}</div>
        <div class="date">${new Date(p.updatedAt).toLocaleDateString()}</div>
      </div>
    `).join('');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function showCreateDialog() {
  const dialog = document.getElementById('create-dialog');
  dialog.classList.remove('hidden');
  dialog.classList.add('flex');
  document.getElementById('new-name').value = '';
  document.getElementById('new-name').focus();
}

function hideCreateDialog() {
  const dialog = document.getElementById('create-dialog');
  dialog.classList.add('hidden');
  dialog.classList.remove('flex');
}

async function createProject() {
  const name = document.getElementById('new-name').value.trim();
  if (!name) return;
  try {
    const res = await api('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name })
    });
    const data = await res.json();
    hideCreateDialog();
    openProject(data.slug);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// Enter key in create dialog
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !document.getElementById('create-dialog').classList.contains('hidden')) {
    createProject();
  }
  if (e.key === 'Escape') hideCreateDialog();
});

// ---------------------------------------------------------------------------
// Editor: open / save / delete
// ---------------------------------------------------------------------------

async function openProject(slug) {
  try {
    const res = await api(`/api/projects/${slug}`);
    project = await res.json();
    currentSlug = slug;

    document.getElementById('view-list').classList.add('hidden');
    document.getElementById('view-editor').classList.remove('hidden');

    populateEditor();
    refreshPreview();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function goToList() {
  document.getElementById('view-editor').classList.add('hidden');
  document.getElementById('view-list').classList.remove('hidden');
  currentSlug = null;
  project = null;
  loadProjectList();
}

async function saveProject() {
  if (!currentSlug || !project) return;
  collectFields();
  try {
    await api(`/api/projects/${currentSlug}`, {
      method: 'PUT',
      body: JSON.stringify(project)
    });
    toast('Saved');
    schedulePreview();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteProject() {
  if (!currentSlug) return;
  if (!confirm(`Delete "${project.brandName}"? This cannot be undone.`)) return;
  try {
    await api(`/api/projects/${currentSlug}`, { method: 'DELETE' });
    toast('Deleted');
    goToList();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------------------------------------------------------------------------
// Populate editor from project data
// ---------------------------------------------------------------------------

function populateEditor() {
  document.getElementById('editor-brand-name').textContent = project.brandName;

  // Simple fields
  setVal('field-brandName', project.brandName);
  setVal('field-tagline', project.tagline);
  setVal('field-description', project.description);
  setVal('field-clearSpace', project.clearSpace);
  setVal('field-minimumSize', project.minimumSize);
  setVal('field-headingFont', (project.typography || {}).headingFont || '');
  setVal('field-bodyFont', (project.typography || {}).bodyFont || '');

  // Logos
  renderLogoGrid();

  // Editable lists
  renderEditableList('logoDos', project.logoDos || []);
  renderEditableList('logoDonts', project.logoDonts || []);
  renderEditableList('typeRules', (project.typography || {}).typeRules || []);

  // Colors
  renderColorList();

  // Type scale
  renderTypeScale();

  // Mockups
  renderMockupGrid();
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val || '';
}

function collectFields() {
  project.brandName = document.getElementById('field-brandName').value;
  project.tagline = document.getElementById('field-tagline').value;
  project.description = document.getElementById('field-description').value;
  project.clearSpace = document.getElementById('field-clearSpace').value;
  project.minimumSize = document.getElementById('field-minimumSize').value;

  if (!project.typography) project.typography = {};
  project.typography.headingFont = document.getElementById('field-headingFont').value;
  project.typography.bodyFont = document.getElementById('field-bodyFont').value;

  // Collect editable lists
  project.logoDos = collectList('logoDos');
  project.logoDonts = collectList('logoDonts');
  project.typography.typeRules = collectList('typeRules');

  // Collect type scale
  collectTypeScale();

  // Update header
  document.getElementById('editor-brand-name').textContent = project.brandName;
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.querySelector(`[data-panel="${btn.dataset.tab}"]`).classList.add('active');
  });
});

// ---------------------------------------------------------------------------
// Auto-save on input change
// ---------------------------------------------------------------------------

document.addEventListener('input', (e) => {
  if (e.target.closest('.tab-panel') && (e.target.classList.contains('input') || e.target.classList.contains('textarea') || e.target.classList.contains('item-text') || e.target.classList.contains('color-role-input') || e.target.classList.contains('scale-input'))) {
    scheduleSave();
  }
});

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveProject(), 800);
}

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => refreshPreview(), 300);
}

// ---------------------------------------------------------------------------
// Logo uploads
// ---------------------------------------------------------------------------

function renderLogoGrid() {
  const grid = document.getElementById('logo-grid');
  const logos = project.logos || [];
  if (logos.length === 0) {
    grid.innerHTML = '<div class="empty-state col-span-2"><p>No logos uploaded yet.</p></div>';
    return;
  }
  grid.innerHTML = logos.map(l => `
    <div class="asset-thumb">
      <img src="/project-assets/${currentSlug}/assets/${l.filename}" alt="${l.variant}">
      <div class="asset-label">${l.variant.replace(/-/g, ' ')}</div>
      <button class="remove-btn" onclick="removeAsset('${l.filename}')" title="Remove">&times;</button>
    </div>
  `).join('');
}

const logoInput = document.getElementById('logo-file-input');
const logoZone = document.getElementById('logo-upload-zone');

logoInput.addEventListener('change', () => {
  if (logoInput.files.length) uploadLogo(logoInput.files[0]);
});

logoZone.addEventListener('dragover', (e) => { e.preventDefault(); logoZone.classList.add('dragover'); });
logoZone.addEventListener('dragleave', () => logoZone.classList.remove('dragover'));
logoZone.addEventListener('drop', (e) => {
  e.preventDefault();
  logoZone.classList.remove('dragover');
  if (e.dataTransfer.files.length) uploadLogo(e.dataTransfer.files[0]);
});

async function uploadLogo(file) {
  const variant = document.getElementById('logo-variant-select').value;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('variant', variant);
  try {
    const res = await fetch(`/api/projects/${currentSlug}/logos`, { method: 'POST', body: fd });
    if (!res.ok) throw new Error((await res.json()).error);
    const data = await res.json();
    // Reload project
    const updated = await (await api(`/api/projects/${currentSlug}`)).json();
    project = updated;
    populateEditor();
    toast(`${variant} logo uploaded`);
    schedulePreview();
  } catch (err) {
    toast(err.message, 'error');
  }
  logoInput.value = '';
}

// ---------------------------------------------------------------------------
// Mockup uploads
// ---------------------------------------------------------------------------

function renderMockupGrid() {
  const grid = document.getElementById('mockup-grid');
  const mockups = project.mockups || [];
  if (mockups.length === 0) {
    grid.innerHTML = '<div class="empty-state col-span-2"><p>No mockups uploaded yet.</p></div>';
    return;
  }
  grid.innerHTML = mockups.map(m => `
    <div class="asset-thumb">
      <img src="/project-assets/${currentSlug}/assets/${m.filename}" alt="${m.label}" style="height: 140px;">
      <div class="asset-label">${esc(m.label)}</div>
      <button class="remove-btn" onclick="removeAsset('${m.filename}')" title="Remove">&times;</button>
    </div>
  `).join('');
}

const mockupInput = document.getElementById('mockup-file-input');
const mockupZone = document.getElementById('mockup-upload-zone');

mockupInput.addEventListener('change', () => {
  if (mockupInput.files.length) uploadMockup(mockupInput.files[0]);
});

mockupZone.addEventListener('dragover', (e) => { e.preventDefault(); mockupZone.classList.add('dragover'); });
mockupZone.addEventListener('dragleave', () => mockupZone.classList.remove('dragover'));
mockupZone.addEventListener('drop', (e) => {
  e.preventDefault();
  mockupZone.classList.remove('dragover');
  if (e.dataTransfer.files.length) uploadMockup(e.dataTransfer.files[0]);
});

async function uploadMockup(file) {
  const label = document.getElementById('mockup-label-select').value;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('label', label);
  try {
    const res = await fetch(`/api/projects/${currentSlug}/mockups`, { method: 'POST', body: fd });
    if (!res.ok) throw new Error((await res.json()).error);
    const updated = await (await api(`/api/projects/${currentSlug}`)).json();
    project = updated;
    renderMockupGrid();
    toast(`${label} mockup uploaded`);
    schedulePreview();
  } catch (err) {
    toast(err.message, 'error');
  }
  mockupInput.value = '';
}

// ---------------------------------------------------------------------------
// Remove asset
// ---------------------------------------------------------------------------

async function removeAsset(filename) {
  if (!confirm('Remove this asset?')) return;
  try {
    await api(`/api/projects/${currentSlug}/assets/${filename}`, { method: 'DELETE' });
    const updated = await (await api(`/api/projects/${currentSlug}`)).json();
    project = updated;
    populateEditor();
    toast('Removed');
    schedulePreview();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

function renderColorList() {
  const container = document.getElementById('color-list');
  const colors = project.colors || [];
  if (colors.length === 0) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = colors.map((c, i) => `
    <div class="color-row" data-color-index="${i}">
      <input type="color" class="color-swatch-input" value="${c.hex}" onchange="updateColorHex(${i}, this.value)">
      <div class="swatch" style="background: ${c.hex}; border-radius: 4px;"></div>
      <input class="color-role-input" value="${esc(c.role)}" placeholder="Role" onchange="updateColorRole(${i}, this.value)">
      <span class="color-hex">${c.hex}</span>
      <button class="btn btn-ghost btn-sm" onclick="removeColor(${i})" title="Remove">&times;</button>
    </div>
  `).join('');
}

async function addColor() {
  if (!project.colors) project.colors = [];
  const roles = ['Primary', 'Secondary', 'Accent', 'Neutral', 'Background', 'Surface'];
  const nextRole = roles[project.colors.length] || 'Color';
  const hex = '#2563eb';

  try {
    const res = await api('/api/color-defaults', { method: 'POST', body: JSON.stringify({ hex }) });
    const defaults = await res.json();
    project.colors.push({ role: nextRole, ...defaults });
    renderColorList();
    scheduleSave();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function updateColorHex(index, hex) {
  try {
    const res = await api('/api/color-defaults', { method: 'POST', body: JSON.stringify({ hex }) });
    const defaults = await res.json();
    const role = project.colors[index].role;
    project.colors[index] = { role, ...defaults };
    renderColorList();
    scheduleSave();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function updateColorRole(index, role) {
  project.colors[index].role = role;
  scheduleSave();
}

function removeColor(index) {
  project.colors.splice(index, 1);
  renderColorList();
  scheduleSave();
}

// ---------------------------------------------------------------------------
// Type scale
// ---------------------------------------------------------------------------

function renderTypeScale() {
  const tbody = document.getElementById('type-scale-body');
  const scale = (project.typography || {}).typeScale || [];
  tbody.innerHTML = scale.map((t, i) => `
    <tr style="border-bottom: 1px solid var(--bk-border);">
      <td class="py-2 px-2"><input class="scale-input" style="width:70px;background:none;border:none;color:var(--bk-text);font-size:13px;font-weight:600;" value="${esc(t.role)}" data-scale="${i}" data-key="role"></td>
      <td class="py-2 px-2"><input class="scale-input" style="width:60px;background:none;border:none;color:var(--bk-text-mid);font-size:13px;" value="${esc(t.size)}" data-scale="${i}" data-key="size"></td>
      <td class="py-2 px-2"><input class="scale-input" style="width:50px;background:none;border:none;color:var(--bk-text-mid);font-size:13px;" value="${esc(t.weight)}" data-scale="${i}" data-key="weight"></td>
      <td class="py-2 px-2"><input class="scale-input" style="width:40px;background:none;border:none;color:var(--bk-text-mid);font-size:13px;" value="${esc(t.lineHeight)}" data-scale="${i}" data-key="lineHeight"></td>
      <td class="py-2 px-2"><input class="scale-input" style="width:100%;background:none;border:none;color:var(--bk-text-dim);font-size:12px;" value="${esc(t.usage)}" data-scale="${i}" data-key="usage"></td>
    </tr>
  `).join('');
}

function collectTypeScale() {
  if (!project.typography) project.typography = {};
  const rows = document.querySelectorAll('.scale-input');
  const scale = [...(project.typography.typeScale || [])];
  rows.forEach(input => {
    const i = parseInt(input.dataset.scale);
    const key = input.dataset.key;
    if (scale[i]) scale[i][key] = input.value;
  });
  project.typography.typeScale = scale;
}

// ---------------------------------------------------------------------------
// Editable lists
// ---------------------------------------------------------------------------

function renderEditableList(field, items) {
  const ul = document.getElementById(`list-${field}`);
  if (!ul) return;
  ul.innerHTML = items.map((item, i) => `
    <li>
      <input class="item-text" value="${esc(item)}" data-list="${field}" data-index="${i}">
      <button class="item-remove" onclick="removeListItem('${field}', ${i})">&times;</button>
    </li>
  `).join('');
}

function collectList(field) {
  const inputs = document.querySelectorAll(`[data-list="${field}"]`);
  return Array.from(inputs).map(el => el.value).filter(v => v.trim());
}

function addListItem(field) {
  // Determine where this data lives
  if (field === 'typeRules') {
    if (!project.typography) project.typography = {};
    if (!project.typography.typeRules) project.typography.typeRules = [];
    project.typography.typeRules.push('');
    renderEditableList(field, project.typography.typeRules);
  } else {
    if (!project[field]) project[field] = [];
    project[field].push('');
    renderEditableList(field, project[field]);
  }
  // Focus the new input
  const inputs = document.querySelectorAll(`[data-list="${field}"]`);
  if (inputs.length) inputs[inputs.length - 1].focus();
}

function removeListItem(field, index) {
  if (field === 'typeRules') {
    project.typography.typeRules.splice(index, 1);
    renderEditableList(field, project.typography.typeRules);
  } else {
    project[field].splice(index, 1);
    renderEditableList(field, project[field]);
  }
  scheduleSave();
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

function refreshPreview() {
  const iframe = document.getElementById('preview-iframe');
  if (currentSlug) {
    iframe.src = `/api/projects/${currentSlug}/preview?t=${Date.now()}`;
  }
}

function openPreview() {
  collectFields();
  saveProject().then(() => {
    window.open(`/api/projects/${currentSlug}/preview`, '_blank');
  });
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

async function downloadPDF() {
  collectFields();
  await saveProject();
  toast('Generating PDF...');
  window.location.href = `/api/projects/${currentSlug}/pdf`;
}

async function downloadZIP() {
  collectFields();
  await saveProject();
  toast('Generating ZIP...');
  window.location.href = `/api/projects/${currentSlug}/zip`;
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function esc(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

loadProjectList();
