import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';
import { convertPdfToGrayscaleNative, printPdfWithSettings, PrintExecutionError } from '../src/printEngine.js';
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

test('B&W sends grayscale PDF in both normal and interactive modes while Color keeps original RGB PDF', { skip: skipWindowsNative }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printme-modes-bw-'));
  const inPdf = path.join(tmpDir, 'rgb_input.pdf');
  const fakeSumatra = path.join(tmpDir, 'SumatraPDF.exe');
  fs.writeFileSync(fakeSumatra, '');
  const capPrinter = { name: 'EPSON L3150 Series', is_online: true, supports_color: true, can_duplex: true, is_virtual: false };

  try {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    page.drawRectangle({ x: 50, y: 50, width: 200, height: 200, color: rgb(0.9, 0.15, 0.15) });
    fs.writeFileSync(inPdf, await doc.save());

    // 1) Normal mode B&W -> spawned Sumatra receives _gray.pdf containing /DeviceGray
    const normalSpawns = [];
    const resNormalBw = await printPdfWithSettings(
      inPdf,
      { printer_name: capPrinter.name, print_type: 'printer', color_mode: 'bw', sides: 'single', paper_size: 'A4', copies: 1 },
      {
        sumatraPath: fakeSumatra,
        nativePrinterPath: nativeExe,
        pathExists: () => true,
        printers: [capPrinter],
        printerCapabilities: capPrinter,
        engine: 'sumatra',
        interactiveUi: false,
        forceNativeGrayscale: true,
        tempDirectory: tmpDir,
        spawnProcess: (bin, spawnArgs) => {
          const sentPdf = spawnArgs[spawnArgs.length - 1];
          const bytesLatin1 = fs.readFileSync(sentPdf, 'latin1');
          normalSpawns.push({ bin, spawnArgs, sentPdf, hasDeviceGray: bytesLatin1.includes('/DeviceGray'), hasDeviceRgb: bytesLatin1.includes('/DeviceRGB') });
          const child = new EventEmitter();
          process.nextTick(() => { child.emit('spawn'); child.emit('close', 0, null); });
          return child;
        }
      }
    );
    assert.equal(resNormalBw.success, true);
    assert.equal(normalSpawns.length, 1);
    assert.notEqual(normalSpawns[0].sentPdf, inPdf);
    assert.ok(normalSpawns[0].sentPdf.endsWith('_gray.pdf'));
    assert.equal(normalSpawns[0].hasDeviceGray, true);
    assert.equal(normalSpawns[0].hasDeviceRgb, false);

    // 2) Normal mode Color -> keeps original RGB PDF without grayscale conversion
    const colorSpawns = [];
    const resNormalColor = await printPdfWithSettings(
      inPdf,
      { printer_name: capPrinter.name, print_type: 'printer', color_mode: 'color', sides: 'single', paper_size: 'A4', copies: 1 },
      {
        sumatraPath: fakeSumatra,
        nativePrinterPath: nativeExe,
        pathExists: () => true,
        printers: [capPrinter],
        printerCapabilities: capPrinter,
        engine: 'sumatra',
        interactiveUi: false,
        forceNativeGrayscale: true,
        tempDirectory: tmpDir,
        spawnProcess: (bin, spawnArgs) => {
          const sentPdf = spawnArgs[spawnArgs.length - 1];
          const rawBuf = fs.readFileSync(sentPdf);
          const bytesLatin1 = rawBuf.toString('latin1');
          colorSpawns.push({
            sentPdf,
            hasDeviceGray: bytesLatin1.includes('/DeviceGray'),
            identicalToInput: Buffer.compare(rawBuf, fs.readFileSync(inPdf)) === 0
          });
          const child = new EventEmitter();
          process.nextTick(() => { child.emit('spawn'); child.emit('close', 0, null); });
          return child;
        }
      }
    );
    assert.equal(resNormalColor.success, true);
    assert.equal(colorSpawns.length, 1);
    assert.equal(colorSpawns[0].sentPdf, inPdf);
    assert.equal(colorSpawns[0].hasDeviceGray, false);
    assert.equal(colorSpawns[0].identicalToInput, true);

    // 3) Interactive mode B&W -> receives converted _gray.pdf containing /DeviceGray
    const interactiveSeen = [];
    const resInteractiveBw = await printPdfWithSettings(
      inPdf,
      { printer_name: capPrinter.name, print_type: 'printer', color_mode: 'bw', sides: 'single', paper_size: 'A4', copies: 1 },
      {
        sumatraPath: fakeSumatra,
        nativePrinterPath: nativeExe,
        pathExists: () => true,
        printers: [capPrinter],
        printerCapabilities: capPrinter,
        interactiveUi: true,
        forceNativeGrayscale: true,
        tempDirectory: tmpDir,
        mockSpooler: (sentPdf) => {
          const bytesLatin1 = fs.readFileSync(sentPdf, 'latin1');
          interactiveSeen.push({ sentPdf, hasDeviceGray: bytesLatin1.includes('/DeviceGray'), hasDeviceRgb: bytesLatin1.includes('/DeviceRGB') });
          return { executionMode: 'interactive' };
        }
      }
    );
    assert.equal(resInteractiveBw.success, true);
    assert.equal(interactiveSeen.length, 1);
    assert.notEqual(interactiveSeen[0].sentPdf, inPdf);
    assert.ok(interactiveSeen[0].sentPdf.endsWith('_gray.pdf'));
    assert.equal(interactiveSeen[0].hasDeviceGray, true);
    assert.equal(interactiveSeen[0].hasDeviceRgb, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('B&W throws GRAYSCALE_FAILED with submitted=false on win32 colour printer when converters fail', { skip: skipWindowsNative }, async () => {
  const gsPresent = ['gswin64c.exe', 'gswin32c.exe', 'gs.exe'].some((bin) =>
    String(process.env.PATH || '').split(path.delimiter).some((dir) => dir && fs.existsSync(path.join(dir, bin)))
  ) || Boolean(process.env.GHOSTSCRIPT_PATH && fs.existsSync(process.env.GHOSTSCRIPT_PATH));
  if (gsPresent) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printme-bw-fail-'));
  const inPdf = path.join(tmpDir, 'rgb_fail.pdf');
  const brokenNative = path.join(tmpDir, 'broken_PrintNestPrinter.exe');
  const fakeSumatra = path.join(tmpDir, 'SumatraPDF.exe');
  fs.writeFileSync(brokenNative, '');
  fs.writeFileSync(fakeSumatra, '');

  try {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    page.drawRectangle({ x: 40, y: 40, width: 120, height: 120, color: rgb(0.2, 0.4, 0.9) });
    fs.writeFileSync(inPdf, await doc.save());

    let spawnedCount = 0;
    const colorPrinter = { name: 'EPSON L3150 Series', is_online: true, supports_color: true, is_virtual: false };
    await assert.rejects(
      () => printPdfWithSettings(
        inPdf,
        { printer_name: colorPrinter.name, print_type: 'printer', color_mode: 'bw', sides: 'single', paper_size: 'A4' },
        {
          sumatraPath: fakeSumatra,
          nativePrinterPath: brokenNative,
          pathExists: () => true,
          printers: [colorPrinter],
          printerCapabilities: colorPrinter,
          forceNativeGrayscale: true,
          tempDirectory: tmpDir,
          spawnProcess: () => {
            spawnedCount += 1;
            const child = new EventEmitter();
            process.nextTick(() => { child.emit('spawn'); child.emit('close', 0, null); });
            return child;
          }
        }
      ),
      (err) => err instanceof PrintExecutionError && err.code === 'GRAYSCALE_FAILED' && err.submitted === false
    );
    assert.equal(spawnedCount, 0);

    // Mono-only printer (supports_color: false) should NOT abort with GRAYSCALE_FAILED
    const monoPrinter = { name: 'Mono Xerox', is_online: true, supports_color: false, is_virtual: false };
    const monoRes = await printPdfWithSettings(
      inPdf,
      { printer_name: monoPrinter.name, print_type: 'xerox', color_mode: 'bw', sides: 'single', paper_size: 'A4' },
      {
        sumatraPath: fakeSumatra,
        nativePrinterPath: brokenNative,
        pathExists: () => true,
        printers: [monoPrinter],
        printerCapabilities: monoPrinter,
        engine: 'sumatra',
        forceNativeGrayscale: true,
        tempDirectory: tmpDir,
        spawnProcess: () => {
          const child = new EventEmitter();
          process.nextTick(() => { child.emit('spawn'); child.emit('close', 0, null); });
          return child;
        }
      }
    );
    assert.equal(monoRes.success, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
