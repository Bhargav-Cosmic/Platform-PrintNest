import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';
import { convertPdfToGrayscaleNative } from '../src/printEngine.js';
import { mapPrintSettingsToCli } from '../src/capabilityMapper.js';
import { selectPrinterForJob } from '../src/jobScheduler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nativeExe = path.resolve(__dirname, '../bin/PrintNestPrinter.exe');
const skipWindowsNative = process.platform !== 'win32' || !fs.existsSync(nativeExe);

test('Native --pdf-to-gray converts RGB landscape PDF into /DeviceGray without disturbing dimensions', { skip: skipWindowsNative }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printme-gray-'));
  const inPdf = path.join(tmpDir, 'rgb_landscape.pdf');
  const outPdf = path.join(tmpDir, 'gray_landscape.pdf');
  try {
    const doc = await PDFDocument.create();
    const page = doc.addPage([841.89, 595.28]);
    page.drawRectangle({ x: 40, y: 40, width: 300, height: 150, color: rgb(0.95, 0.1, 0.1) });
    fs.writeFileSync(inPdf, await doc.save());

    const res = await convertPdfToGrayscaleNative(inPdf, outPdf, nativeExe);
    assert.equal(res.converted, true);
    assert.equal(res.path, outPdf);

    const rawLatin1 = fs.readFileSync(outPdf, 'latin1');
    assert.equal(rawLatin1.includes('/DeviceGray'), true);
    assert.equal(rawLatin1.includes('/DeviceRGB'), false);

    const loaded = await PDFDocument.load(fs.readFileSync(outPdf));
    const size = loaded.getPage(0).getSize();
    assert.ok(size.width > size.height, `Expected landscape dimensions, got ${size.width}x${size.height}`);
    assert.ok(Math.abs(size.width - 841.89) < 1);
    assert.ok(Math.abs(size.height - 595.28) < 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('General Printer role supports both B&W and Color while High-Speed Xerox handles Xerox B&W', () => {
  const printers = [
    {
      name: 'EPSON L3150 Series',
      device_type: 'printer',
      is_online: true,
      supports_color: true,
      can_duplex: true,
      paper_sizes: ['A4', 'Letter'],
      capabilities: {
        color: { state: 'detected', values: ['color', 'bw'] },
        duplex: { state: 'detected', values: ['single', 'double_long', 'double_short'] },
        paper_sizes: { state: 'detected', values: ['A4', 'Letter'] }
      }
    },
    {
      name: 'Canon High-Speed Xerox',
      device_type: 'xerox',
      is_online: true,
      supports_color: false,
      can_duplex: true,
      paper_sizes: ['A4', 'A3'],
      capabilities: {
        color: { state: 'detected', values: ['bw'] },
        duplex: { state: 'detected', values: ['single', 'double_long', 'double_short'] },
        paper_sizes: { state: 'detected', values: ['A4', 'A3'] }
      }
    }
  ];
  const selected = printers.map(p => p.name);

  const printerBw = selectPrinterForJob({ print_config: { print_type: 'printer', color_mode: 'bw', sides: 'single', paper_size: 'A4' } }, printers, selected);
  assert.equal(printerBw.printer?.name, 'EPSON L3150 Series');

  const printerColor = selectPrinterForJob({ print_config: { print_type: 'printer', color_mode: 'color', sides: 'single', paper_size: 'A4' } }, printers, selected);
  assert.equal(printerColor.printer?.name, 'EPSON L3150 Series');

  const xeroxBw = selectPrinterForJob({ print_config: { print_type: 'xerox', color_mode: 'bw', sides: 'double_short', paper_size: 'A4' } }, printers, selected);
  assert.equal(xeroxBw.printer?.name, 'Canon High-Speed Xerox');

  const bwCli = mapPrintSettingsToCli({ printer_name: 'EPSON L3150 Series', color_mode: 'bw', sides: 'single', paper_size: 'A4' }, printers[0]);
  const colorCli = mapPrintSettingsToCli({ printer_name: 'EPSON L3150 Series', color_mode: 'color', sides: 'single', paper_size: 'A4' }, printers[0]);
  assert.ok(bwCli.settingsTokens.includes('monochrome'));
  assert.ok(colorCli.settingsTokens.includes('color'));
});

test('Native --apply-driver-config switches B&W/Color explicitly without warnings and --restore-driver-config succeeds', { skip: skipWindowsNative }, () => {
  const bwRes = JSON.parse(execFileSync(nativeExe, ['--apply-driver-config', '--printer', 'Microsoft Print to PDF', '--color', 'bw'], { encoding: 'utf8' }));
  assert.equal(bwRes.ok, true);
  assert.equal(bwRes.color_applied, true);
  assert.deepEqual(bwRes.warnings, []);

  const colorRes = JSON.parse(execFileSync(nativeExe, ['--apply-driver-config', '--printer', 'Microsoft Print to PDF', '--color', 'color'], { encoding: 'utf8' }));
  assert.equal(colorRes.ok, true);
  assert.equal(colorRes.color_applied, true);
  assert.deepEqual(colorRes.warnings, []);

  const restoreArgs = ['--restore-driver-config', '--printer', 'Microsoft Print to PDF'];
  if (bwRes.origXmlB64) restoreArgs.push('--orig-xml-b64', bwRes.origXmlB64);
  if (bwRes.orig_dm_color > 0) restoreArgs.push('--orig-dm-color', String(bwRes.orig_dm_color));
  const restoreRes = JSON.parse(execFileSync(nativeExe, restoreArgs, { encoding: 'utf8' }));
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restored, true);
});
