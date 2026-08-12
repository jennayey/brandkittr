// pdf.js
// Renders guideline HTML to a styled PDF via Puppeteer.

const { chromium } = require('playwright');

/**
 * Generate a PDF buffer from an HTML string.
 * @param {string} html  Full HTML document to render.
 * @returns {Promise<Buffer>}
 */
async function generatePDF(html) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'networkidle' });

  const pdf = await page.pdf({
    format: 'A4',
    printBackground: true,
    margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
    displayHeaderFooter: false
  });

  await browser.close();
  return pdf;
}

module.exports = { generatePDF };
