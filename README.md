# BrandKit

A local tool for generating polished brand guideline documents. Upload logos, define colors, set typography rules, add mockups, and export a professional PDF or HTML deck.

## Features

- **Project management**: create, save, load, and delete brand projects
- **Logo variants**: upload horizontal, vertical, icon, and B&W versions with auto-generated usage rules (clear space, minimum size, do's and don'ts)
- **Color palette**: add colors with hex input; RGB, HSL, CMYK, WCAG contrast ratios, and tint/shade ramps generated automatically
- **Typography**: set heading and body typefaces, customize a full type scale, add usage rules
- **Mockups**: upload application images (business cards, signage, website, etc.)
- **Live preview**: side panel shows the rendered guideline in real time
- **PDF export**: Playwright renders a paginated, print-ready PDF with page breaks
- **ZIP export**: bundles the PDF with all uploaded assets and project data

## Setup

```bash
npm install
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

The `postinstall` script installs Chromium for PDF generation via Playwright.

## How it works

Each project is stored as a folder under `projects/` (gitignored) containing a `project.json` file and an `assets/` subfolder for uploaded images. The guideline is rendered from a single HTML template (`templates/guideline.html`) that uses the brand's own colors as accent colors throughout. Playwright converts the rendered HTML to a paginated A4 PDF.

## File structure

```
brandkit/
  server.js            # Express: project CRUD, uploads, preview, PDF, ZIP
  auto-defaults.js     # Color math, logo analysis, type scale generation
  pdf.js               # Playwright PDF rendering
  package.json
  .gitignore
  README.md
  public/
    index.html         # App shell: project list + tabbed editor + preview
    styles.css         # Palette + component styles
    app.js             # Client logic: tabs, uploads, auto-save, preview
  templates/
    guideline.html     # Output template (populated with project data)
  projects/            # Gitignored, one folder per saved project
```

## Dependencies

- **express**: web server
- **multer**: file uploads
- **playwright**: PDF generation via headless Chromium
- **sharp**: image dimension analysis for logo defaults
- **archiver**: ZIP bundling

## Local only

This tool runs locally. It has no authentication, no external API calls, and no telemetry. Project data stays on your machine.
