import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const execFileAsync = promisify(execFile);

export const LOCAL_OFFICE_EXTENSIONS = new Set([
  '.doc', '.docx', '.dot', '.dotx', '.docm',
  '.xls', '.xlsx', '.xlsm', '.xlsb', '.xlt', '.xltx',
  '.ppt', '.pptx', '.pptm', '.pot', '.potx', '.pps', '.ppsx',
  '.odt', '.ods', '.odp', '.rtf',
  '.html', '.htm', '.txt', '.csv'
]);

export function isLocalOfficeExtension(filePath = '') {
  return LOCAL_OFFICE_EXTENSIONS.has(path.extname(String(filePath)).toLowerCase());
}

function findLocalLibreOffice() {
  const custom = process.env.LIBREOFFICE_PATH || process.env.SOFFICE_PATH;
  if (custom && fs.existsSync(custom)) return custom;
  const candidates = [
    'C:\\Program Files\\LibreOffice\\program\\soffice.com',
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.com',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    '/usr/bin/soffice',
    '/usr/bin/libreoffice'
  ];
  return candidates.find(c => fs.existsSync(c)) || null;
}

function resolveWindowsPowerShell() {
  if (process.env.WINDIR) {
    const abs = path.join(process.env.WINDIR, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    if (fs.existsSync(abs)) return abs;
  }
  return 'powershell.exe';
}

/**
 * Convert Word / Excel / PowerPoint files locally into a validated PDF.
 * Prefers LibreOffice headless; falls back to Microsoft Office COM automation on Windows PCs.
 */
export async function convertOfficeFileLocally(filePath, { outDir = null, timeoutMs = 45000 } = {}) {
  const ext = path.extname(filePath).toLowerCase();
  if (!LOCAL_OFFICE_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported office document extension: ${ext}`);
  }
  const targetDir = outDir || path.dirname(filePath);
  const baseName = path.basename(filePath, ext);
  const outputPdf = path.join(targetDir, `${baseName}.pdf`);

  // 1. Prefer LibreOffice headless if installed
  const soffice = findLocalLibreOffice();
  if (soffice) {
    const profileDir = path.join(os.tmpdir(), `pn_lo_agent_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    try {
      await execFileAsync(soffice, [
        '--headless', '--invisible', '--nologo', '--norestore', '--nodefault', '--nolockcheck',
        `-env:UserInstallation=file:///${profileDir.replace(/\\/g, '/')}`,
        '--convert-to', 'pdf',
        filePath,
        '--outdir', targetDir
      ], { timeout: timeoutMs, windowsHide: true });

      if (fs.existsSync(outputPdf) && fs.statSync(outputPdf).size > 0) {
        await PDFDocument.load(fs.readFileSync(outputPdf), { ignoreEncryption: true });
        return outputPdf;
      }
    } catch (_) {
      // Fall through to MS Office COM fallback on Windows
    } finally {
      try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (_) {}
    }
  }

  // 2. Windows Microsoft Office COM automation fallback (Word, Excel, PowerPoint)
  if (process.platform === 'win32') {
    const escapedSrc = path.resolve(filePath).replace(/'/g, "''");
    const escapedDst = path.resolve(outputPdf).replace(/'/g, "''");
    let comScript = '';
    if (['.doc', '.docx', '.dot', '.dotx', '.docm', '.rtf', '.odt'].includes(ext)) {
      comScript = `
$ErrorActionPreference = 'Stop'
$word = $null; $doc = $null
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open('${escapedSrc}', $false, $true)
  $doc.ExportAsFixedFormat('${escapedDst}', 17)
} finally {
  if ($doc) { $doc.Close($false) | Out-Null; [System.Runtime.InteropServices.Marshal]::ReleaseComObject($doc) | Out-Null }
  if ($word) { $word.Quit() | Out-Null; [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null }
}`;
    } else if (['.xls', '.xlsx', '.xlsm', '.xlsb', '.xlt', '.xltx', '.ods'].includes(ext)) {
      comScript = `
$ErrorActionPreference = 'Stop'
$excel = $null; $wb = $null
try {
  $excel = New-Object -ComObject Excel.Application
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $wb = $excel.Workbooks.Open('${escapedSrc}', 0, $true)
  foreach ($ws in $wb.Worksheets) {
    try {
      if ($ws.UsedRange.Columns.Count -gt 5) {
        $ws.PageSetup.Orientation = 2
        $ws.PageSetup.Zoom = $false
        $ws.PageSetup.FitToPagesWide = 1
        $ws.PageSetup.FitToPagesTall = $false
      }
    } catch {}
  }
  $wb.ExportAsFixedFormat(0, '${escapedDst}')
} finally {
  if ($wb) { $wb.Close($false) | Out-Null; [System.Runtime.InteropServices.Marshal]::ReleaseComObject($wb) | Out-Null }
  if ($excel) { $excel.Quit() | Out-Null; [System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null }
}`;
    } else if (['.ppt', '.pptx', '.pptm', '.pot', '.potx', '.pps', '.ppsx', '.odp'].includes(ext)) {
      comScript = `
$ErrorActionPreference = 'Stop'
$ppt = $null; $pres = $null
try {
  $ppt = New-Object -ComObject PowerPoint.Application
  $pres = $ppt.Presentations.Open('${escapedSrc}', -1, 0, 0)
  $pres.ExportAsFixedFormat('${escapedDst}', 2)
} finally {
  if ($pres) { $pres.Close() | Out-Null; [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pres) | Out-Null }
  if ($ppt) { $ppt.Quit() | Out-Null; [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null }
}`;
    }

    if (comScript) {
      await execFileAsync(resolveWindowsPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', comScript], {
        timeout: timeoutMs,
        windowsHide: true
      });
      if (fs.existsSync(outputPdf) && fs.statSync(outputPdf).size > 0) {
        await PDFDocument.load(fs.readFileSync(outputPdf), { ignoreEncryption: true });
        return outputPdf;
      }
    }
    if (['.html', '.htm', '.txt', '.csv'].includes(ext)) {
      const rawText = fs.readFileSync(filePath, 'utf8');
      const plainText = ['.html', '.htm'].includes(ext)
        ? rawText
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<(br|p|div|li|tr|h[1-6])[^>]*>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
        : rawText;
      const pdfDoc = await PDFDocument.create();
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const fontSize = 10;
      const lineHeight = 14;
      const margin = 40;
      const pageW = 595.28;
      const pageH = 841.89;
      const maxChars = 90;
      const wrappedLines = [];
      for (const rawLine of plainText.replace(/\r\n?/g, '\n').split('\n')) {
        const clean = rawLine.replace(/[^\x20-\x7E\t]/g, ' ').replace(/\t/g, '  ');
        if (!clean.length) { wrappedLines.push(''); continue; }
        for (let i = 0; i < clean.length; i += maxChars) wrappedLines.push(clean.slice(i, i + maxChars));
      }
      if (!wrappedLines.length) wrappedLines.push(path.basename(filePath));
      let page = pdfDoc.addPage([pageW, pageH]);
      let y = pageH - margin;
      for (const line of wrappedLines) {
        if (y < margin) {
          page = pdfDoc.addPage([pageW, pageH]);
          y = pageH - margin;
        }
        if (line) page.drawText(line, { x: margin, y, size: fontSize, font, color: rgb(0.1, 0.1, 0.1) });
        y -= lineHeight;
      }
      fs.writeFileSync(outputPdf, await pdfDoc.save());
      return outputPdf;
    }
  }

  throw new Error(`Could not convert Office document "${path.basename(filePath)}" locally: install LibreOffice or Microsoft Office on this print station.`);
}
