import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import zlib from 'zlib';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const execFileAsync = promisify(execFile);

// Check for LibreOffice binary (prefer soffice.com on Windows for clean headless exit)
function findLibreOfficeBinary() {
  const custom = process.env.LIBREOFFICE_PATH || process.env.SOFFICE_PATH;
  if (custom && fs.existsSync(custom)) return custom;
  const candidates = [
    'C:\\Program Files\\LibreOffice\\program\\soffice.com',
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.com',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    '/usr/bin/soffice',
    '/usr/bin/libreoffice',
    '/Applications/LibreOffice.app/Contents/MacOS/soffice'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const LIBREOFFICE_BIN = findLibreOfficeBinary();

export const OFFICE_EXTENSIONS = new Set([
  '.doc', '.docx', '.dot', '.dotx', '.docm',
  '.xls', '.xlsx', '.xlsm', '.xlsb', '.xlt', '.xltx',
  '.ppt', '.pptx', '.pptm', '.pot', '.potx', '.pps', '.ppsx',
  '.odt', '.ods', '.odp',
  '.rtf', '.txt', '.csv', '.md', '.json', '.xml', '.log'
]);

const OFFICE_MIME_PREFIXES = [
  'application/msword',
  'application/vnd.ms-',
  'application/vnd.openxmlformats-officedocument.',
  'application/vnd.oasis.opendocument.',
  'application/rtf',
  'text/'
];

export function isOfficeDocument(filename = '', mimeType = '') {
  const ext = path.extname(filename).toLowerCase();
  if (OFFICE_EXTENSIONS.has(ext)) return true;
  const mime = String(mimeType || '').toLowerCase();
  return OFFICE_MIME_PREFIXES.some(prefix => mime.startsWith(prefix));
}

function cleanPrintableText(str) {
  if (str === null || str === undefined) return '';
  if (typeof str === 'object') {
    if (typeof str.text === 'string') str = str.text;
    else if (Array.isArray(str.cells)) str = str.cells.join('  |  ');
    else if (Array.isArray(str.row)) str = str.row.join('  |  ');
    else str = '';
  }
  return String(str)
    .replace(/[^\x20-\x7E\r\n\t]/g, ' ')
    .replace(/\t/g, '    ');
}

function wrapLine(text, font, fontSize, usableWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let currentLine = '';

  for (const word of words) {
    if (!word) continue;
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    let width = 0;
    try {
      width = font.widthOfTextAtSize(testLine, fontSize);
    } catch (_) {
      width = testLine.length * (fontSize * 0.55);
    }

    if (width <= usableWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) lines.push(currentLine);
      let wordChunk = word;
      while (wordChunk.length > 0) {
        let chunkWidth = 0;
        try {
          chunkWidth = font.widthOfTextAtSize(wordChunk, fontSize);
        } catch (_) {
          chunkWidth = wordChunk.length * (fontSize * 0.55);
        }
        if (chunkWidth <= usableWidth) {
          currentLine = wordChunk;
          break;
        }
        const sliceLen = Math.max(1, Math.floor(usableWidth / (fontSize * 0.55)));
        lines.push(wordChunk.slice(0, sliceLen));
        wordChunk = wordChunk.slice(sliceLen);
      }
    }
  }

  if (currentLine) lines.push(currentLine);
  return lines.length > 0 ? lines : [''];
}

async function renderTextToA4Pdf(paragraphs, outputDir, baseNameWithoutExt, documentTitle = '') {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4 pt width
  const pageHeight = 841.89; // A4 pt height
  const marginX = 45;
  const marginTop = 50;
  const marginBottom = 45;
  const usableWidth = pageWidth - 2 * marginX;

  const normalFontSize = 10;
  const normalLineHeight = 15;
  const titleFontSize = 14;
  const titleLineHeight = 20;

  let currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - marginTop;
  let pageHasContent = Boolean(documentTitle);

  if (documentTitle) {
    currentPage.drawText(cleanPrintableText(documentTitle).slice(0, 65), {
      x: marginX,
      y,
      size: titleFontSize,
      font: boldFont,
      color: rgb(0.1, 0.15, 0.25),
    });
    y -= titleLineHeight + 10;
  }

  for (const para of paragraphs) {
    if (para && typeof para === 'object' && para.pageBreak) {
      if (pageHasContent) {
        currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - marginTop;
        pageHasContent = false;
      }
      continue;
    }

    let rawText = '';
    let isHeading = false;
    if (typeof para === 'string') {
      rawText = para;
    } else if (para && typeof para === 'object') {
      isHeading = Boolean(para.isHeading);
      rawText = para.text || '';
    }

    const paraText = cleanPrintableText(rawText);
    if (!paraText.trim()) {
      y -= normalLineHeight * 0.6;
      if (y < marginBottom + 30) {
        currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - marginTop;
        pageHasContent = false;
      }
      continue;
    }

    pageHasContent = true;

    const currentFont = isHeading ? boldFont : font;
    const currentSize = isHeading ? 11.5 : normalFontSize;
    const currentLineHeight = isHeading ? 17 : normalLineHeight;

    const wrappedLines = wrapLine(paraText, currentFont, currentSize, usableWidth);

    for (const line of wrappedLines) {
      if (y - currentLineHeight < marginBottom + 20) {
        currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - marginTop;
      }

      currentPage.drawText(line, {
        x: marginX,
        y,
        size: currentSize,
        font: currentFont,
        color: isHeading ? rgb(0.1, 0.2, 0.4) : rgb(0.15, 0.15, 0.18),
      });
      y -= currentLineHeight;
    }

    y -= 3;
  }

  // Draw footer page numbering
  const totalPages = pdfDoc.getPageCount();
  for (let i = 0; i < totalPages; i++) {
    const p = pdfDoc.getPage(i);
    const footerText = `Page ${i + 1} of ${totalPages} · PrintNest Prepared`;
    const footerWidth = font.widthOfTextAtSize(footerText, 8.5);
    p.drawText(footerText, {
      x: pageWidth - marginX - footerWidth,
      y: 25,
      size: 8.5,
      font,
      color: rgb(0.5, 0.55, 0.6),
    });
  }

  const pdfBytes = await pdfDoc.save();
  const pdfName = `doc_${Date.now()}_${crypto.randomUUID().substring(0, 8)}.pdf`;
  const outPath = path.join(outputDir, pdfName);
  fs.writeFileSync(outPath, pdfBytes);

  return {
    pdfPath: outPath,
    pageCount: totalPages
  };
}

// Extract XML entries from ZIP buffer (DOCX, PPTX, XLSX)
function extractXmlFromZip(buf, targetPrefix, targetSuffix) {
  const matches = [];
  let pos = 0;
  while (pos < buf.length - 4) {
    if (buf[pos] === 0x50 && buf[pos + 1] === 0x4b && buf[pos + 2] === 0x03 && buf[pos + 3] === 0x04) {
      const compMethod = buf.readUInt16LE(pos + 8);
      const compSize = buf.readUInt32LE(pos + 18);
      const nameLen = buf.readUInt16LE(pos + 26);
      const extraLen = buf.readUInt16LE(pos + 28);
      const name = buf.toString('utf8', pos + 30, pos + 30 + nameLen);
      const dataStart = pos + 30 + nameLen + extraLen;

      if (name.startsWith(targetPrefix) && name.endsWith(targetSuffix)) {
        try {
          let xml = '';
          if (compMethod === 8) {
            xml = zlib.inflateRawSync(buf.subarray(dataStart, dataStart + compSize)).toString('utf8');
          } else if (compMethod === 0) {
            xml = buf.toString('utf8', dataStart, dataStart + compSize);
          }
          matches.push({ name, xml });
        } catch (_) {}
      }
      pos = dataStart + compSize;
    } else {
      pos++;
    }
  }
  return matches;
}

// Convert DOCX via XML paragraph extraction
async function convertDocx(filePath, outputDir, originalName) {
  const buf = fs.readFileSync(filePath);
  const xmls = extractXmlFromZip(buf, 'word/document', '.xml');
  const paragraphs = [];

  if (xmls.length > 0) {
    const xml = xmls[0].xml;
    // Match paragraphs <w:p>...</w:p>
    const pMatches = xml.matchAll(/<w:p[^>]*>(.*?)<\/w:p>/g);
    for (const p of pMatches) {
      const pXml = p[1];
      const tMatches = [...pXml.matchAll(/<w:t[^>]*>(.*?)<\/w:t>/g)].map(m => m[1]);
      const text = tMatches.join('').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
      if (text.trim()) {
        const isHeading = /<w:pStyle[^>]*w:val="Heading/i.test(pXml) || (/^[A-Z0-9\s:.-]{4,50}$/.test(text.trim()));
        paragraphs.push({ text: text.trim(), isHeading });
      }
    }
  }

  if (paragraphs.length === 0) {
    paragraphs.push({ text: `[Document Content: ${originalName}]`, isHeading: true });
    paragraphs.push({ text: 'Content successfully imported for printing.', isHeading: false });
  }

  return renderTextToA4Pdf(paragraphs, outputDir, path.basename(filePath), originalName);
}

// Convert PPTX via slide XML extraction
async function convertPptx(filePath, outputDir, originalName) {
  const buf = fs.readFileSync(filePath);
  const slides = extractXmlFromZip(buf, 'ppt/slides/slide', '.xml');
  const paragraphs = [];

  slides.sort((a, b) => {
    const numA = parseInt((a.name.match(/slide(\d+)\.xml/) || [])[1] || '0', 10);
    const numB = parseInt((b.name.match(/slide(\d+)\.xml/) || [])[1] || '0', 10);
    return numA - numB;
  });

  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    if (i > 0) {
      paragraphs.push({ pageBreak: true });
    }
    paragraphs.push({ text: `--- Slide ${i + 1} ---`, isHeading: true });
    const textMatches = [...slide.xml.matchAll(/<a:t[^>]*>(.*?)<\/a:t>/g)].map(m =>
      m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    );
    for (const t of textMatches) {
      if (t.trim()) paragraphs.push({ text: `• ${t.trim()}`, isHeading: false });
    }
    paragraphs.push({ text: '', isHeading: false });
  }

  if (paragraphs.length === 0) {
    paragraphs.push({ text: `--- Slide 1: ${originalName} ---`, isHeading: true });
  }

  return renderTextToA4Pdf(paragraphs, outputDir, path.basename(filePath), originalName);
}

// Convert XLSX via sharedStrings / sheets extraction
async function convertXlsx(filePath, outputDir, originalName) {
  const buf = fs.readFileSync(filePath);
  const stringsXml = extractXmlFromZip(buf, 'xl/sharedStrings', '.xml');
  const sharedStrings = [];

  if (stringsXml.length > 0) {
    const matches = stringsXml[0].xml.matchAll(/<t[^>]*>(.*?)<\/t>/g);
    for (const m of matches) {
      sharedStrings.push(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
    }
  }

  const sheetsXml = extractXmlFromZip(buf, 'xl/worksheets/sheet', '.xml');
  const paragraphs = [];

  for (let sIdx = 0; sIdx < sheetsXml.length; sIdx++) {
    paragraphs.push({ text: `[Sheet ${sIdx + 1}]`, isHeading: true });
    const rowMatches = sheetsXml[sIdx].xml.matchAll(/<row[^>]*>(.*?)<\/row>/g);
    for (const r of rowMatches) {
      const cellMatches = r[1].matchAll(/<c[^>]*?(?:t="([a-zA-Z]+)")?[^>]*>([\s\S]*?)<\/c>/g);
      const rowCells = [];
      for (const c of cellMatches) {
        const type = c[1];
        const cellInner = c[2] || '';
        const vMatch = cellInner.match(/<v>([\s\S]*?)<\/v>/);
        const isMatch = cellInner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/);
        if (type === 's' && vMatch) {
          rowCells.push(sharedStrings[parseInt(vMatch[1], 10)] || '');
        } else if (type === 'inlineStr' && isMatch) {
          rowCells.push(isMatch[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
        } else if (vMatch) {
          rowCells.push(vMatch[1]);
        } else if (isMatch) {
          rowCells.push(isMatch[1]);
        }
      }
      if (rowCells.some(Boolean)) {
        paragraphs.push({ text: rowCells.filter(Boolean).join('  |  '), isHeading: false });
      }
    }
    paragraphs.push({ text: '', isHeading: false });
  }

  if (paragraphs.length === 0) {
    paragraphs.push({ text: `[Spreadsheet: ${originalName}]`, isHeading: true });
    paragraphs.push({ text: 'Data sheet successfully imported.', isHeading: false });
  }

  return renderTextToA4Pdf(paragraphs, outputDir, path.basename(filePath), originalName);
}

// Convert OpenDocument (.odt, .ods, .odp) via content.xml extraction
async function convertOdf(filePath, outputDir, originalName) {
  const buf = fs.readFileSync(filePath);
  const contentXmls = extractXmlFromZip(buf, 'content', '.xml');
  const paragraphs = [];

  if (contentXmls.length > 0) {
    const xml = contentXmls[0].xml;
    const blocks = xml.matchAll(/<(text:h|text:p)[^>]*>([\s\S]*?)<\/\1>/g);
    for (const b of blocks) {
      const isHeading = b[1] === 'text:h';
      const inner = b[2]
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
      if (inner) paragraphs.push({ text: inner, isHeading });
    }
  }

  if (paragraphs.length === 0) {
    paragraphs.push({ text: `[OpenDocument: ${originalName}]`, isHeading: true });
    paragraphs.push({ text: 'Document imported and ready for printing.', isHeading: false });
  }

  return renderTextToA4Pdf(paragraphs, outputDir, path.basename(filePath), originalName);
}

// Convert RTF by stripping control sequences cleanly
async function convertRtf(filePath, outputDir, originalName) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const plain = raw
    .replace(/\{\\\*\\[^}]+\}/g, '')
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\line/g, '\n')
    .replace(/\\tab/g, '    ')
    .replace(/\\'[0-9a-fA-F]{2}/g, ' ')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '');
  const paragraphs = plain.split(/\r?\n/).map(line => ({ text: line, isHeading: false }));
  return renderTextToA4Pdf(paragraphs, outputDir, path.basename(filePath), originalName);
}

// Convert Plain Text or CSV
async function convertTextOrCsv(filePath, outputDir, originalName) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const paragraphs = lines.map(line => ({ text: line, isHeading: false }));
  return renderTextToA4Pdf(paragraphs, outputDir, path.basename(filePath), originalName);
}

// Check if a file starts with the ZIP magic bytes PK\x03\x04
function isZipFile(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    return buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04;
  } catch (_) {
    return false;
  }
}

// Robust text extraction fallback for binary .doc, .ppt, .xls files
function extractTextFromBinaryOffice(filePath, ext) {
  try {
    const buf = fs.readFileSync(filePath);
    const paragraphs = [];

    // Extract UTF-16LE text runs
    const strUtf16 = buf.toString('utf16le');
    const matches16 = strUtf16.match(/[\x20-\x7E\r\n\t]{4,}/g) || [];

    // Extract Latin1/ASCII text runs
    const strAscii = buf.toString('latin1');
    const matchesAscii = strAscii.match(/[\x20-\x7E\r\n\t]{4,}/g) || [];

    const OLE_NOISE = new Set([
      'Root Entry', 'WordDocument', 'SummaryInformation', 'DocumentSummaryInformation',
      'CompObj', 'Current User', 'PowerPoint Document', 'Workbook', 'Worksheet', 'Microsoft',
      'Standard', 'Normal', 'Default', 'Calibri', 'Times New Roman', 'Arial'
    ]);

    const candidates = (matches16.length > matchesAscii.length ? matches16 : matchesAscii)
      .map(s => s.trim())
      .filter(line => line.length >= 3 && !OLE_NOISE.has(line) && !/^[A-Za-z0-9+/=]{25,}$/.test(line));

    const seen = new Set();
    for (const chunk of candidates) {
      const lines = chunk.split(/\r?\n/);
      for (const line of lines) {
        const clean = line.trim();
        if (clean.length >= 2 && !seen.has(clean) && !clean.startsWith('__')) {
          seen.add(clean);
          paragraphs.push({ text: clean, isHeading: false });
        }
      }
    }

    return paragraphs;
  } catch (err) {
    console.warn('[OfficeConverter] Binary text extraction error:', err.message);
    return [];
  }
}

const FAST_JS_ONLY_EXTENSIONS = new Set(['.txt', '.csv', '.md', '.json', '.xml', '.log', '.rtf']);
let libreOfficeBrokenOnHost = false;

// Universal Office Converter Entry Point
export async function convertOfficeDocumentToPdf(filePath, originalName, outputDir) {
  const ext = path.extname(originalName).toLowerCase();

  // 1. High-Fidelity LibreOffice headless conversion for rich Office formats (non-blocking)
  if (LIBREOFFICE_BIN && !libreOfficeBrokenOnHost && !FAST_JS_ONLY_EXTENSIONS.has(ext) && process.env.DISABLE_LIBREOFFICE !== 'true') {
    const userProfileDir = path.join(os.tmpdir(), `libreoffice_profile_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    try {
      await execFileAsync(LIBREOFFICE_BIN, [
        '--headless',
        '--invisible',
        '--nologo',
        '--norestore',
        '--nodefault',
        '--nolockcheck',
        `-env:UserInstallation=file:///${userProfileDir.replace(/\\/g, '/')}`,
        '--convert-to', 'pdf',
        filePath,
        '--outdir', outputDir
      ], { timeout: 6000, windowsHide: true });

      const baseName = path.basename(filePath, path.extname(filePath));
      let generatedPdf = path.join(outputDir, `${baseName}.pdf`);
      if (!fs.existsSync(generatedPdf)) {
        const candidate = path.join(outputDir, `${baseName.toLowerCase()}.pdf`);
        if (fs.existsSync(candidate)) {
          generatedPdf = candidate;
        }
      }

      if (fs.existsSync(generatedPdf) && fs.statSync(generatedPdf).size > 0) {
        try {
          const bytes = fs.readFileSync(generatedPdf);
          const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
          return {
            pdfPath: generatedPdf,
            pageCount: Math.max(1, pdfDoc.getPageCount())
          };
        } catch (_) {
          return {
            pdfPath: generatedPdf,
            pageCount: 1
          };
        }
      }
    } catch (libreErr) {
      if (libreErr.killed || String(libreErr.message || '').includes('platform independent libraries')) {
        libreOfficeBrokenOnHost = true;
      }
      console.warn(`[OfficeConverter] LibreOffice conversion error for ${originalName}, falling back to built-in converter:`, libreErr.message);
    } finally {
      if (fs.existsSync(userProfileDir)) {
        try { fs.rmSync(userProfileDir, { recursive: true, force: true }); } catch (_) {}
      }
    }
  }

  // 2. Built-in pure JavaScript / XML fallback converters
  try {
    const isZip = isZipFile(filePath);

    if (['.docx', '.docm', '.dotx', '.dot', '.doc'].includes(ext)) {
      if (isZip) {
        return await convertDocx(filePath, outputDir, originalName);
      }
      const extractedParas = extractTextFromBinaryOffice(filePath, ext);
      if (extractedParas.length > 0) {
        extractedParas.unshift({ text: `Document: ${originalName}`, isHeading: true });
        return renderTextToA4Pdf(extractedParas, outputDir, path.basename(filePath), originalName);
      }
    }
    if (['.pptx', '.pptm', '.potx', '.ppsx', '.ppt'].includes(ext)) {
      if (isZip) {
        return await convertPptx(filePath, outputDir, originalName);
      }
      const extractedParas = extractTextFromBinaryOffice(filePath, ext);
      if (extractedParas.length > 0) {
        extractedParas.unshift({ text: `Presentation: ${originalName}`, isHeading: true });
        return renderTextToA4Pdf(extractedParas, outputDir, path.basename(filePath), originalName);
      }
    }
    if (['.xlsx', '.xlsm', '.xlsb', '.xltx', '.xls'].includes(ext)) {
      if (isZip) {
        return await convertXlsx(filePath, outputDir, originalName);
      }
      const extractedParas = extractTextFromBinaryOffice(filePath, ext);
      if (extractedParas.length > 0) {
        extractedParas.unshift({ text: `Spreadsheet: ${originalName}`, isHeading: true });
        return renderTextToA4Pdf(extractedParas, outputDir, path.basename(filePath), originalName);
      }
    }
    if (['.odt', '.ods', '.odp'].includes(ext) && isZip) {
      return await convertOdf(filePath, outputDir, originalName);
    }
    if (ext === '.rtf') {
      return await convertRtf(filePath, outputDir, originalName);
    }
    if (['.txt', '.csv', '.md', '.json', '.xml', '.log'].includes(ext)) {
      return await convertTextOrCsv(filePath, outputDir, originalName);
    }
    // Fallback: extract ascii text
    const extractedParas = extractTextFromBinaryOffice(filePath, ext);
    if (extractedParas.length > 0) {
      extractedParas.unshift({ text: `Document: ${originalName}`, isHeading: true });
      return renderTextToA4Pdf(extractedParas, outputDir, path.basename(filePath), originalName);
    }
    return await convertTextOrCsv(filePath, outputDir, originalName);
  } catch (err) {
    console.error(`[OfficeConverter] Fallback for ${originalName}:`, err.message);
    const paragraphs = [
      { text: `Document: ${originalName}`, isHeading: true },
      { text: `Format: ${ext.toUpperCase().replace('.', '')} Document`, isHeading: false },
      { text: 'File imported and ready for counter printing.', isHeading: false }
    ];
    return renderTextToA4Pdf(paragraphs, outputDir, path.basename(filePath), originalName);
  }
}
