// server.js
// Express server for BrandKit: project management, file uploads, preview, PDF, ZIP.

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const archiver = require('archiver');
const { generateColorDefaults, generateLogoDefaults, generateTypeScale } = require('./auto-defaults');
const { generatePDF } = require('./pdf');

const app = express();
const PORT = 3000;
const PROJECTS_DIR = path.join(__dirname, 'projects');
const TEMPLATES_DIR = path.join(__dirname, 'templates');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Serve uploaded project assets
app.use('/project-assets', express.static(PROJECTS_DIR));

// Ensure projects directory exists
if (!fs.existsSync(PROJECTS_DIR)) fs.mkdirSync(PROJECTS_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';
}

function projectPath(slug) { return path.join(PROJECTS_DIR, slug); }
function projectJsonPath(slug) { return path.join(projectPath(slug), 'project.json'); }
function assetsPath(slug) { return path.join(projectPath(slug), 'assets'); }

function loadProject(slug) {
  const p = projectJsonPath(slug);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function saveProject(slug, data) {
  const dir = projectPath(slug);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const assets = assetsPath(slug);
  if (!fs.existsSync(assets)) fs.mkdirSync(assets, { recursive: true });
  fs.writeFileSync(projectJsonPath(slug), JSON.stringify(data, null, 2));
}

function defaultProjectData(name) {
  return {
    brandName: name || 'Untitled Brand',
    tagline: '',
    description: '',
    logos: [],
    colors: [],
    typography: {
      headingFont: '',
      bodyFont: '',
      typeScale: generateTypeScale(),
      typeRules: []
    },
    mockups: [],
    logoDos: [],
    logoDonts: [],
    clearSpace: '',
    minimumSize: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

// ---------------------------------------------------------------------------
// Multer setup
// ---------------------------------------------------------------------------

function makeUpload(slug) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = assetsPath(slug);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname);
      const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      const ts = Date.now();
      cb(null, `${base}-${ts}${ext}`);
    }
  });
  return multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } });
}

// ---------------------------------------------------------------------------
// Project CRUD
// ---------------------------------------------------------------------------

// List all projects
app.get('/api/projects', (req, res) => {
  try {
    if (!fs.existsSync(PROJECTS_DIR)) return res.json([]);
    const dirs = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);
    const projects = [];
    for (const slug of dirs) {
      const data = loadProject(slug);
      if (data) {
        const primaryLogo = (data.logos || []).find(l => l.variant === 'horizontal' || l.variant === 'primary');
        projects.push({
          slug,
          brandName: data.brandName,
          updatedAt: data.updatedAt,
          thumbnail: primaryLogo ? `/project-assets/${slug}/assets/${primaryLogo.filename}` : null
        });
      }
    }
    projects.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    res.json(projects);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create project
app.post('/api/projects', (req, res) => {
  try {
    const { name } = req.body;
    let slug = slugify(name || 'Untitled Brand');
    // Ensure unique slug
    let counter = 1;
    let finalSlug = slug;
    while (fs.existsSync(projectPath(finalSlug))) {
      finalSlug = `${slug}-${counter++}`;
    }
    const data = defaultProjectData(name);
    saveProject(finalSlug, data);
    res.json({ slug: finalSlug, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Load project
app.get('/api/projects/:slug', (req, res) => {
  const data = loadProject(req.params.slug);
  if (!data) return res.status(404).json({ error: 'Project not found' });
  res.json({ slug: req.params.slug, ...data });
});

// Save project
app.put('/api/projects/:slug', (req, res) => {
  const existing = loadProject(req.params.slug);
  if (!existing) return res.status(404).json({ error: 'Project not found' });
  const updated = { ...existing, ...req.body, updatedAt: new Date().toISOString() };
  saveProject(req.params.slug, updated);
  res.json({ slug: req.params.slug, ...updated });
});

// Delete project
app.delete('/api/projects/:slug', (req, res) => {
  const dir = projectPath(req.params.slug);
  if (!fs.existsSync(dir)) return res.status(404).json({ error: 'Project not found' });
  fs.rmSync(dir, { recursive: true, force: true });
  res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// File uploads
// ---------------------------------------------------------------------------

// Upload logo
app.post('/api/projects/:slug/logos', (req, res) => {
  const slug = req.params.slug;
  const data = loadProject(slug);
  if (!data) return res.status(404).json({ error: 'Project not found' });

  const upload = makeUpload(slug);
  upload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const variant = req.body.variant || 'primary';
    const filename = req.file.filename;
    const filePath = path.join(assetsPath(slug), filename);

    // Auto-generate logo defaults from first upload
    const logoMeta = await generateLogoDefaults(filePath);

    // Add to logos array (replace if same variant exists)
    data.logos = (data.logos || []).filter(l => l.variant !== variant);
    data.logos.push({ variant, filename, ...logoMeta });

    // Set defaults from first logo uploaded
    if (!data.clearSpace || data.clearSpace === '') {
      data.clearSpace = logoMeta.clearSpace;
      data.minimumSize = logoMeta.minimumSize;
    }
    if (!data.logoDos || data.logoDos.length === 0) {
      data.logoDos = logoMeta.dos;
      data.logoDonts = logoMeta.donts;
    }

    data.updatedAt = new Date().toISOString();
    saveProject(slug, data);
    res.json({ filename, variant, meta: logoMeta });
  });
});

// Upload mockup
app.post('/api/projects/:slug/mockups', (req, res) => {
  const slug = req.params.slug;
  const data = loadProject(slug);
  if (!data) return res.status(404).json({ error: 'Project not found' });

  const upload = makeUpload(slug);
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const label = req.body.label || 'Application';
    const filename = req.file.filename;
    data.mockups = data.mockups || [];
    data.mockups.push({ label, filename });
    data.updatedAt = new Date().toISOString();
    saveProject(slug, data);
    res.json({ filename, label });
  });
});

// Delete asset
app.delete('/api/projects/:slug/assets/:filename', (req, res) => {
  const slug = req.params.slug;
  const data = loadProject(slug);
  if (!data) return res.status(404).json({ error: 'Project not found' });

  const filename = req.params.filename;
  const filePath = path.join(assetsPath(slug), filename);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

  // Remove from logos
  data.logos = (data.logos || []).filter(l => l.filename !== filename);
  // Remove from mockups
  data.mockups = (data.mockups || []).filter(m => m.filename !== filename);
  data.updatedAt = new Date().toISOString();
  saveProject(slug, data);
  res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Auto-defaults endpoint
// ---------------------------------------------------------------------------

app.post('/api/color-defaults', (req, res) => {
  const { hex } = req.body;
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return res.status(400).json({ error: 'Invalid hex color' });
  }
  res.json(generateColorDefaults(hex));
});

// ---------------------------------------------------------------------------
// Template rendering
// ---------------------------------------------------------------------------

function renderTemplate(data, slug) {
  let html = fs.readFileSync(path.join(TEMPLATES_DIR, 'guideline.html'), 'utf8');

  // Resolve colors
  const primary = (data.colors || []).find(c => c.role === 'Primary');
  const secondary = (data.colors || []).find(c => c.role === 'Secondary');
  const accent = (data.colors || []).find(c => c.role === 'Accent');

  const primaryColor = primary ? primary.hex : '#2563eb';
  const secondaryColor = secondary ? secondary.hex : '#64748b';
  const accentColor = accent ? accent.hex : '#f59e0b';

  // Simple replacements
  html = html.replace(/\{\{brandName\}\}/g, data.brandName || 'Brand');
  html = html.replace(/\{\{primaryColor\}\}/g, primaryColor);
  html = html.replace(/\{\{secondaryColor\}\}/g, secondaryColor);
  html = html.replace(/\{\{accentColor\}\}/g, accentColor);
  html = html.replace(/\{\{tagline\}\}/g, data.tagline || '');
  html = html.replace(/\{\{clearSpace\}\}/g, data.clearSpace || 'Not specified');
  html = html.replace(/\{\{minimumSize\}\}/g, data.minimumSize || 'Not specified');
  html = html.replace(/\{\{headingFont\}\}/g, (data.typography || {}).headingFont || '');
  html = html.replace(/\{\{bodyFont\}\}/g, (data.typography || {}).bodyFont || '');

  // Build the full HTML by replacing block sections with rendered content
  // We'll do this with a simple approach: build each section and assemble

  const assetBase = `/project-assets/${slug}/assets`;

  // Primary logo for cover
  const primaryLogo = (data.logos || []).find(l => l.variant === 'horizontal' || l.variant === 'primary');
  if (primaryLogo) {
    html = html.replace(/\{\{#primaryLogo\}\}([\s\S]*?)\{\{\/primaryLogo\}\}/g, (_, inner) => {
      return inner.replace(/\{\{primaryLogo\}\}/g, `${assetBase}/${primaryLogo.filename}`);
    });
  } else {
    html = html.replace(/\{\{#primaryLogo\}\}[\s\S]*?\{\{\/primaryLogo\}\}/g, '');
  }

  // Tagline conditional
  if (data.tagline) {
    html = html.replace(/\{\{#tagline\}\}([\s\S]*?)\{\{\/tagline\}\}/g, '$1');
  } else {
    html = html.replace(/\{\{#tagline\}\}[\s\S]*?\{\{\/tagline\}\}/g, '');
  }

  // Heading/body font conditionals
  for (const field of ['headingFont', 'bodyFont']) {
    const val = (data.typography || {})[field];
    if (val) {
      html = html.replace(new RegExp(`\\{\\{#${field}\\}\\}([\\s\\S]*?)\\{\\{\\/${field}\\}\\}`, 'g'), '$1');
    } else {
      html = html.replace(new RegExp(`\\{\\{#${field}\\}\\}[\\s\\S]*?\\{\\{\\/${field}\\}\\}`, 'g'), '');
    }
  }

  // Logos section
  const logos = data.logos || [];
  if (logos.length > 0) {
    html = html.replace(/\{\{#hasLogos\}\}([\s\S]*?)\{\{\/hasLogos\}\}/g, (_, inner) => {
      // Replace logos loop
      const logoTemplate = inner.match(/\{\{#logos\}\}([\s\S]*?)\{\{\/logos\}\}/);
      if (logoTemplate) {
        const itemHtml = logoTemplate[1];
        const rendered = logos.map(l => {
          const isBW = l.variant === 'black-white' || l.variant === 'white';
          return itemHtml
            .replace(/\{\{src\}\}/g, `${assetBase}/${l.filename}`)
            .replace(/\{\{label\}\}/g, l.variant.replace(/-/g, ' '))
            .replace(/\{\{cardClass\}\}/g, isBW ? 'dark-bg' : '');
        }).join('');
        inner = inner.replace(/\{\{#logos\}\}[\s\S]*?\{\{\/logos\}\}/g, rendered);
      }

      // Replace dos loop
      const dosTemplate = inner.match(/\{\{#dos\}\}([\s\S]*?)\{\{\/dos\}\}/);
      if (dosTemplate) {
        const dosHtml = (data.logoDos || []).map(d =>
          dosTemplate[1].replace(/\{\{\.\}\}/g, d)
        ).join('');
        inner = inner.replace(/\{\{#dos\}\}[\s\S]*?\{\{\/dos\}\}/g, dosHtml);
      }

      // Replace donts loop
      const dontsTemplate = inner.match(/\{\{#donts\}\}([\s\S]*?)\{\{\/donts\}\}/);
      if (dontsTemplate) {
        const dontsHtml = (data.logoDonts || []).map(d =>
          dontsTemplate[1].replace(/\{\{\.\}\}/g, d)
        ).join('');
        inner = inner.replace(/\{\{#donts\}\}[\s\S]*?\{\{\/donts\}\}/g, dontsHtml);
      }

      return inner;
    });
  } else {
    html = html.replace(/\{\{#hasLogos\}\}[\s\S]*?\{\{\/hasLogos\}\}/g, '');
  }

  // Colors section
  const colors = data.colors || [];
  if (colors.length > 0) {
    html = html.replace(/\{\{#hasColors\}\}([\s\S]*?)\{\{\/hasColors\}\}/g, (_, inner) => {
      // Color grid
      const colorGridTemplate = inner.match(/\{\{#colors\}\}([\s\S]*?)\{\{\/colors\}\}/);
      if (colorGridTemplate) {
        // There are multiple {{#colors}} blocks. We need to handle both.
        // First one is the color cards grid, second is the tint rows.
        const allColorBlocks = [];
        let remaining = inner;
        let match;
        const regex = /\{\{#colors\}\}([\s\S]*?)\{\{\/colors\}\}/g;
        while ((match = regex.exec(inner)) !== null) {
          allColorBlocks.push({ full: match[0], inner: match[1], index: match.index });
        }

        for (const block of allColorBlocks) {
          const rendered = colors.map(c => {
            let item = block.inner;
            item = item.replace(/\{\{hex\}\}/g, c.hex);
            item = item.replace(/\{\{role\}\}/g, c.role);
            item = item.replace(/\{\{baseHex\}\}/g, c.hex);
            item = item.replace(/\{\{rgb\.r\}\}/g, c.rgb ? c.rgb.r : '');
            item = item.replace(/\{\{rgb\.g\}\}/g, c.rgb ? c.rgb.g : '');
            item = item.replace(/\{\{rgb\.b\}\}/g, c.rgb ? c.rgb.b : '');
            item = item.replace(/\{\{hsl\.h\}\}/g, c.hsl ? c.hsl.h : '');
            item = item.replace(/\{\{hsl\.s\}\}/g, c.hsl ? c.hsl.s : '');
            item = item.replace(/\{\{hsl\.l\}\}/g, c.hsl ? c.hsl.l : '');
            item = item.replace(/\{\{cmyk\.c\}\}/g, c.cmyk ? c.cmyk.c : '');
            item = item.replace(/\{\{cmyk\.m\}\}/g, c.cmyk ? c.cmyk.m : '');
            item = item.replace(/\{\{cmyk\.y\}\}/g, c.cmyk ? c.cmyk.y : '');
            item = item.replace(/\{\{cmyk\.k\}\}/g, c.cmyk ? c.cmyk.k : '');
            item = item.replace(/\{\{contrastOnWhite\}\}/g, c.contrastOnWhite || '');
            item = item.replace(/\{\{contrastOnBlack\}\}/g, c.contrastOnBlack || '');
            item = item.replace(/\{\{wcagOnWhite\}\}/g, c.wcagOnWhite || '');
            item = item.replace(/\{\{wcagOnBlack\}\}/g, c.wcagOnBlack || '');

            // Tints loop
            const tintsMatch = item.match(/\{\{#tints\}\}([\s\S]*?)\{\{\/tints\}\}/);
            if (tintsMatch && c.tints) {
              const tintsHtml = c.tints.map(t => tintsMatch[1].replace(/\{\{hex\}\}/g, t.hex)).join('');
              item = item.replace(/\{\{#tints\}\}[\s\S]*?\{\{\/tints\}\}/g, tintsHtml);
            } else {
              item = item.replace(/\{\{#tints\}\}[\s\S]*?\{\{\/tints\}\}/g, '');
            }

            // Shades loop
            const shadesMatch = item.match(/\{\{#shades\}\}([\s\S]*?)\{\{\/shades\}\}/);
            if (shadesMatch && c.shades) {
              const shadesHtml = c.shades.reverse().map(s => shadesMatch[1].replace(/\{\{hex\}\}/g, s.hex)).join('');
              item = item.replace(/\{\{#shades\}\}[\s\S]*?\{\{\/shades\}\}/g, shadesHtml);
            } else {
              item = item.replace(/\{\{#shades\}\}[\s\S]*?\{\{\/shades\}\}/g, '');
            }

            return item;
          }).join('');
          remaining = remaining.replace(block.full, rendered);
        }
        inner = remaining;
      }
      return inner;
    });
  } else {
    html = html.replace(/\{\{#hasColors\}\}[\s\S]*?\{\{\/hasColors\}\}/g, '');
  }

  // Typography section
  const typo = data.typography || {};
  const typeScale = typo.typeScale || [];
  if (typeScale.length > 0 || typo.headingFont || typo.bodyFont) {
    html = html.replace(/\{\{#hasTypography\}\}([\s\S]*?)\{\{\/hasTypography\}\}/g, (_, inner) => {
      // Type scale rows
      const scaleTemplate = inner.match(/\{\{#typeScale\}\}([\s\S]*?)\{\{\/typeScale\}\}/);
      if (scaleTemplate) {
        const scaleHtml = typeScale.map(t => {
          return scaleTemplate[1]
            .replace(/\{\{role\}\}/g, t.role)
            .replace(/\{\{size\}\}/g, t.size)
            .replace(/\{\{weight\}\}/g, t.weight)
            .replace(/\{\{lineHeight\}\}/g, t.lineHeight);
        }).join('');
        inner = inner.replace(/\{\{#typeScale\}\}[\s\S]*?\{\{\/typeScale\}\}/g, scaleHtml);
      }

      // Type rules
      const typeRules = typo.typeRules || [];
      if (typeRules.length > 0) {
        inner = inner.replace(/\{\{#typeRules\.length\}\}([\s\S]*?)\{\{\/typeRules\.length\}\}/g, '$1');
        const rulesTemplate = inner.match(/\{\{#typeRules\}\}([\s\S]*?)\{\{\/typeRules\}\}/);
        if (rulesTemplate) {
          const rulesHtml = typeRules.map(r => rulesTemplate[1].replace(/\{\{\.\}\}/g, r)).join('');
          inner = inner.replace(/\{\{#typeRules\}\}[\s\S]*?\{\{\/typeRules\}\}/g, rulesHtml);
        }
      } else {
        inner = inner.replace(/\{\{#typeRules\.length\}\}[\s\S]*?\{\{\/typeRules\.length\}\}/g, '');
      }

      return inner;
    });
  } else {
    html = html.replace(/\{\{#hasTypography\}\}[\s\S]*?\{\{\/hasTypography\}\}/g, '');
  }

  // Mockups section
  const mockups = data.mockups || [];
  if (mockups.length > 0) {
    html = html.replace(/\{\{#hasMockups\}\}([\s\S]*?)\{\{\/hasMockups\}\}/g, (_, inner) => {
      const mockupTemplate = inner.match(/\{\{#mockups\}\}([\s\S]*?)\{\{\/mockups\}\}/);
      if (mockupTemplate) {
        const rendered = mockups.map(m => {
          return mockupTemplate[1]
            .replace(/\{\{src\}\}/g, `${assetBase}/${m.filename}`)
            .replace(/\{\{label\}\}/g, m.label);
        }).join('');
        inner = inner.replace(/\{\{#mockups\}\}[\s\S]*?\{\{\/mockups\}\}/g, rendered);
      }
      return inner;
    });
  } else {
    html = html.replace(/\{\{#hasMockups\}\}[\s\S]*?\{\{\/hasMockups\}\}/g, '');
  }

  return html;
}

// ---------------------------------------------------------------------------
// Preview, PDF, ZIP
// ---------------------------------------------------------------------------

// HTML preview
app.get('/api/projects/:slug/preview', (req, res) => {
  const data = loadProject(req.params.slug);
  if (!data) return res.status(404).json({ error: 'Project not found' });
  const html = renderTemplate(data, req.params.slug);
  res.setHeader('Content-Type', 'text/html');
  res.send(html);
});

// PDF export
app.get('/api/projects/:slug/pdf', async (req, res) => {
  try {
    const data = loadProject(req.params.slug);
    if (!data) return res.status(404).json({ error: 'Project not found' });

    // For PDF, we need absolute URLs for images
    let html = renderTemplate(data, req.params.slug);
    const base = `http://localhost:${PORT}`;
    html = html.replace(/src="\/project-assets/g, `src="${base}/project-assets`);

    const pdfBuffer = await generatePDF(html);
    const filename = `${data.brandName.replace(/[^a-zA-Z0-9]/g, '-')}-Brand-Guidelines.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error('PDF generation error:', err);
    res.status(500).json({ error: 'PDF generation failed: ' + err.message });
  }
});

// ZIP export
app.get('/api/projects/:slug/zip', async (req, res) => {
  try {
    const data = loadProject(req.params.slug);
    if (!data) return res.status(404).json({ error: 'Project not found' });

    // Generate PDF first
    let html = renderTemplate(data, req.params.slug);
    const base = `http://localhost:${PORT}`;
    html = html.replace(/src="\/project-assets/g, `src="${base}/project-assets`);
    const pdfBuffer = await generatePDF(html);

    const filename = `${data.brandName.replace(/[^a-zA-Z0-9]/g, '-')}-Brand-Kit.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.pipe(res);

    // Add PDF
    archive.append(pdfBuffer, { name: `${data.brandName}-Brand-Guidelines.pdf` });

    // Add all assets
    const assetsDir = assetsPath(req.params.slug);
    if (fs.existsSync(assetsDir)) {
      archive.directory(assetsDir, 'assets');
    }

    // Add project data
    archive.append(JSON.stringify(data, null, 2), { name: 'project.json' });

    archive.finalize();
  } catch (err) {
    console.error('ZIP generation error:', err);
    res.status(500).json({ error: 'ZIP generation failed: ' + err.message });
  }
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

app.listen(PORT, () => {
  console.log(`BrandKit running at http://localhost:${PORT}`);
});
