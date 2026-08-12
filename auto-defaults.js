// auto-defaults.js
// Generates sensible starting values from uploaded assets and user input.

const sharp = require('sharp');
const path = require('path');

// ---------------------------------------------------------------------------
// Color utilities
// ---------------------------------------------------------------------------

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16)
  };
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h, s, l = (max + min) / 2;
  if (max === min) {
    h = s = 0;
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100)
  };
}

function rgbToCmyk(r, g, b) {
  if (r === 0 && g === 0 && b === 0) return { c: 0, m: 0, y: 0, k: 100 };
  const c1 = 1 - r / 255, m1 = 1 - g / 255, y1 = 1 - b / 255;
  const k = Math.min(c1, m1, y1);
  return {
    c: Math.round(((c1 - k) / (1 - k)) * 100),
    m: Math.round(((m1 - k) / (1 - k)) * 100),
    y: Math.round(((y1 - k) / (1 - k)) * 100),
    k: Math.round(k * 100)
  };
}

function relativeLuminance(r, g, b) {
  const [rs, gs, bs] = [r, g, b].map(c => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(hex1, hex2) {
  const a = hexToRgb(hex1), b = hexToRgb(hex2);
  const l1 = relativeLuminance(a.r, a.g, a.b);
  const l2 = relativeLuminance(b.r, b.g, b.b);
  const lighter = Math.max(l1, l2), darker = Math.min(l1, l2);
  return ((lighter + 0.05) / (darker + 0.05)).toFixed(2);
}

function generateTints(hex, steps) {
  const { r, g, b } = hexToRgb(hex);
  return steps.map(pct => {
    const mix = p => Math.round(p + (255 - p) * (pct / 100));
    const rr = mix(r).toString(16).padStart(2, '0');
    const gg = mix(g).toString(16).padStart(2, '0');
    const bb = mix(b).toString(16).padStart(2, '0');
    return { percent: pct, hex: `#${rr}${gg}${bb}` };
  });
}

function generateShades(hex, steps) {
  const { r, g, b } = hexToRgb(hex);
  return steps.map(pct => {
    const mix = p => Math.round(p * (1 - pct / 100));
    const rr = mix(r).toString(16).padStart(2, '0');
    const gg = mix(g).toString(16).padStart(2, '0');
    const bb = mix(b).toString(16).padStart(2, '0');
    return { percent: pct, hex: `#${rr}${gg}${bb}` };
  });
}

/**
 * Build full color metadata from a hex value.
 */
function generateColorDefaults(hex) {
  const rgb = hexToRgb(hex);
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const cmyk = rgbToCmyk(rgb.r, rgb.g, rgb.b);
  const steps = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  return {
    hex,
    rgb,
    hsl,
    cmyk,
    contrastOnWhite: contrastRatio(hex, '#FFFFFF'),
    contrastOnBlack: contrastRatio(hex, '#000000'),
    wcagOnWhite: parseFloat(contrastRatio(hex, '#FFFFFF')) >= 4.5 ? 'AA' : parseFloat(contrastRatio(hex, '#FFFFFF')) >= 3 ? 'AA Large' : 'Fail',
    wcagOnBlack: parseFloat(contrastRatio(hex, '#000000')) >= 4.5 ? 'AA' : parseFloat(contrastRatio(hex, '#000000')) >= 3 ? 'AA Large' : 'Fail',
    tints: generateTints(hex, steps),
    shades: generateShades(hex, steps)
  };
}

// ---------------------------------------------------------------------------
// Logo utilities
// ---------------------------------------------------------------------------

/**
 * Read an image's dimensions and compute default logo guidelines.
 */
async function generateLogoDefaults(filePath) {
  try {
    const meta = await sharp(filePath).metadata();
    const w = meta.width;
    const h = meta.height;
    const aspect = (w / h).toFixed(2);
    const clearSpaceUnit = Math.round(Math.min(w, h) * 0.15);

    return {
      width: w,
      height: h,
      aspectRatio: aspect,
      clearSpace: `${clearSpaceUnit}px (15% of the logo's shorter dimension)`,
      minimumSize: `${Math.round(Math.min(w, h) * 0.25)}px on the shorter side`,
      dos: [
        'Use the logo at the correct aspect ratio.',
        'Maintain the minimum clear space around the logo.',
        'Place the logo on backgrounds with sufficient contrast.',
        'Use approved color variants (full color, black, white) as appropriate.'
      ],
      donts: [
        'Do not stretch, compress, or distort the logo.',
        'Do not rotate the logo.',
        'Do not change the logo colors outside of approved variants.',
        'Do not place the logo on busy or low-contrast backgrounds.',
        'Do not add drop shadows, outlines, or other effects.',
        'Do not rearrange or separate logo elements.'
      ]
    };
  } catch (err) {
    return {
      width: null,
      height: null,
      aspectRatio: null,
      clearSpace: 'Could not determine from file.',
      minimumSize: 'Could not determine from file.',
      dos: ['Use the logo at the correct aspect ratio.', 'Maintain clear space around the logo.'],
      donts: ['Do not stretch or distort the logo.', 'Do not change the logo colors.']
    };
  }
}

// ---------------------------------------------------------------------------
// Typography defaults (basic, no font-file parsing yet)
// ---------------------------------------------------------------------------

function generateTypeScale() {
  return [
    { role: 'Display',  size: '64px', weight: '700', lineHeight: '1.1',  usage: 'Hero headlines, cover titles' },
    { role: 'H1',       size: '48px', weight: '700', lineHeight: '1.15', usage: 'Page titles, major section headers' },
    { role: 'H2',       size: '36px', weight: '600', lineHeight: '1.2',  usage: 'Section headers' },
    { role: 'H3',       size: '28px', weight: '600', lineHeight: '1.25', usage: 'Subsection headers' },
    { role: 'H4',       size: '22px', weight: '600', lineHeight: '1.3',  usage: 'Card titles, callouts' },
    { role: 'Body',     size: '16px', weight: '400', lineHeight: '1.6',  usage: 'Paragraph text, descriptions' },
    { role: 'Small',    size: '14px', weight: '400', lineHeight: '1.5',  usage: 'Captions, metadata, footnotes' },
    { role: 'Caption',  size: '12px', weight: '400', lineHeight: '1.4',  usage: 'Labels, legal text' }
  ];
}

module.exports = {
  hexToRgb,
  generateColorDefaults,
  generateLogoDefaults,
  generateTypeScale,
  contrastRatio
};
