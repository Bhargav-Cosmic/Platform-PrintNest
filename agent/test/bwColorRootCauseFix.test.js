import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';
import { printPdfWithSettings } from '../src/printEngine.js';
import { mergeFilePrintSettings, resolveFileTargetPlan } from '../src/jobScheduler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const nativeExe = path.resolve(__dirname, '../bin/PrintNestPrinter.exe');
const skipWindowsNative = process.platform !== 'win32' || !fs.existsSync(nativeExe);

async function makeColoredRgbPdf(outputPath) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  page.drawRectangle({ x: 30, y: 30, width: 200, height: 150, color: rgb(0.95, 0.12, 0.18) });
  page.drawText('Color & B&W Regression Test', { x: 40, y: 210, size: 16, color: rgb(0.05, 0.35, 0.9) });
  fs.writeFileSync(outputPath, await doc.save());
}

test('RunApplyDriverConfig reports dm_color_matches alongside color_applied on Windows drivers', { skip: skipWindowsNative }, () => {
  const bwRaw = execFileSync(nativeExe, [
    '--apply-driver-config',
    '--printer', 'Microsoft Print to PDF',
    '--color', 'bw',
    '--orientation', 'portrait',
    '--sides', 'single',
    '--paper-size', 'A4',
    '--copies', '1'
  ], { encoding: 'utf8', timeout: 15000 });
  const bwJson = JSON.parse(String(bwRaw).trim().split(/\r?\n/).pop());
  assert.equal(bwJson.ok, true);
  assert.equal(bwJson.dm_color_known, true);
  assert.equal(typeof bwJson.dm_actual_color, 'boolean');
  assert.equal(bwJson.dm_color_matches, false);

  const colorRaw = execFileSync(nativeExe, [
    '--apply-driver-config',
    '--printer', 'Microsoft Print to PDF',
    '--color', 'color',
    '--orientation', 'portrait',
    '--sides', 'single',
    '--paper-size', 'A4',
    '--copies', '1'
  ], { encoding: 'utf8', timeout: 15000 });
  const colorJson = JSON.parse(String(colorRaw).trim().split(/\r?\n/).pop());
  assert.equal(colorJson.ok, true);
  assert.equal(colorJson.dm_color_known, true);
  assert.equal(colorJson.dm_actual_color, true);
  assert.equal(colorJson.dm_color_matches, true);
});

test('Native RunPrint (--print --color bw) handles Windows paths with spaces via LoadFromStreamAsync', { skip: skipWindowsNative }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pn print spaces '));
  try {
    const inPdf = path.join(root, 'input color doc.pdf');
    const outPdf = path.join(root, 'native bw output.pdf');
    await makeColoredRgbPdf(inPdf);

    const raw = execFileSync(nativeExe, [
      '--print',
      '--printer', 'Microsoft Print to PDF',
      '--file', inPdf,
      '--color', 'bw',
      '--orientation', 'portrait',
      '--sides', 'single',
      '--paper-size', 'A4',
      '--copies', '1',
      '--output-file', outPdf
    ], { encoding: 'utf8', timeout: 25000 });
    const parsed = JSON.parse(String(raw).trim().split(/\r?\n/).pop());
    assert.equal(parsed.ok, true);
    assert.equal(parsed.color, 'bw');
    assert.equal(fs.existsSync(outPdf), true);
    assert.ok(fs.statSync(outPdf).size > 5000);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Mixed Xerox + Printer routing and B&W normal print always strip color even if raw file carried color', { skip: skipWindowsNative }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pn xerox mix '));
  try {
    const inPdf = path.join(root, 'source.pdf');
    await makeColoredRgbPdf(inPdf);

    const devices = [
      {
        name: 'Color Printer',
        device_type: 'printer',
        is_online: true,
        supports_color: true,
        capabilities: { color: { state: 'detected', values: ['Color', 'Monochrome'] } }
      },
      {
        name: 'Xerox WorkCentre',
        device_type: 'xerox',
        is_online: true,
        supports_color: false,
        capabilities: { color: { state: 'detected', values: ['Monochrome'] } }
      }
    ];

    const plan = resolveFileTargetPlan({
      print_config: { print_type: 'xerox', color_mode: 'bw', sides: 'single', paper_size: 'A4' },
      files: [
        { original_name: 'xerox_stale_color.pdf', settings: { printType: 'xerox', color: 'color', sides: 'double_long', copies: 1 } },
        { original_name: 'printer_color.pdf', settings: { printType: 'print', color: 'color', sides: 'single', copies: 1 } }
      ]
    }, devices, ['Color Printer', 'Xerox WorkCentre']);

    assert.equal(plan.assignments[0].printer.name, 'Xerox WorkCentre');
    assert.equal(plan.assignments[0].printConfig.color_mode, 'bw');
    assert.equal(plan.assignments[1].printer.name, 'Color Printer');
    assert.equal(plan.assignments[1].printConfig.color_mode, 'color');

    const mergedXerox = mergeFilePrintSettings(
      { print_type: 'printer', color_mode: 'color' },
      { printType: 'xerox', color: 'color', sides: 'single', copies: 1 }
    );
    assert.equal(mergedXerox.color_mode, 'bw');

    const dummySumatra = path.join(root, 'SumatraPDF.exe');
    fs.writeFileSync(dummySumatra, 'MZ');

    const spawned = [];
    const bwResult = await printPdfWithSettings(
      inPdf,
      { ...mergedXerox, printer_name: 'Xerox WorkCentre' },
      {
        sumatraPath: dummySumatra,
        nativePrinterPath: nativeExe,
        tempDirectory: root,
        engine: 'sumatra',
        interactiveUi: false,
        forceNativeGrayscale: true,
        printers: devices,
        printerCapabilities: devices[1],
        spawnProcess: (bin, args) => {
          const settingsIdx = args.indexOf('-print-settings');
          const sentPdf = args[args.length - 1];
          const bytes = fs.readFileSync(sentPdf).toString('latin1');
          spawned.push({
            bin,
            sentPdf,
            settings: settingsIdx >= 0 ? args[settingsIdx + 1] : '',
            hasDeviceGray: bytes.includes('/DeviceGray'),
            hasDeviceRgb: bytes.includes('/DeviceRGB')
          });
          const ev = new EventEmitter();
          setImmediate(() => ev.emit('close', 0));
          return ev;
        }
      }
    );

    assert.equal(bwResult.success, true);
    assert.equal(spawned.length, 1);
    assert.ok(spawned[0].settings.includes('monochrome'));
    assert.ok(spawned[0].sentPdf.endsWith('_gray.pdf'));
    assert.equal(spawned[0].hasDeviceGray, true);
    assert.equal(spawned[0].hasDeviceRgb, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Agent package, lockfile, entrypoint, and changelog agree on version 1.3.22', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package-lock.json'), 'utf8'));
  const agentEntry = fs.readFileSync(path.resolve(__dirname, '../agent.js'), 'utf8');
  const changelog = fs.readFileSync(path.resolve(__dirname, '../CHANGELOG.md'), 'utf8');

  assert.equal(pkg.version, '1.3.22');
  assert.equal(lock.version, '1.3.22');
  assert.equal(lock.packages?.['']?.version, '1.3.22');
  assert.match(agentEntry, /:\s*'1\.3\.22'/);
  assert.match(changelog, /^## 1\.3\.22/m);
});
