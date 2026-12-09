import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import { fileURLToPath } from 'url';
import { PDFDocument } from 'pdf-lib';
import { mapPrintSettingsToCli } from '../src/capabilityMapper.js';
import { preparePrintPdf, parseNumericPageRange } from '../src/pdfLayout.js';
import { normalizePrinterRecord, findCompatiblePrinter } from '../src/printerDiscovery.js';
import { selectPrinterForJob } from '../src/jobScheduler.js';
import { DurableJobQueue } from '../src/jobQueue.js';
import { executeSumatraPrint } from '../src/printEngine.js';
import { pairAgent } from '../src/security.js';

const tmp = fs.mkdtempSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const capPrinter = {
  name: 'Office Printer', is_online: true,
  capabilities: {
    color: { state: 'detected', values: ['Color', 'Monochrome'] },
    duplex: { state: 'detected', values: ['OneSided', 'TwoSidedLongEdge', 'TwoSidedShortEdge'] },
    paper_sizes: { state: 'detected', values: ['A4', 'Letter'] },
    trays: { state: 'detected', values: ['Tray 1', 'Manual'] }
  }
};
const config = { printer_name: 'Office Printer' };

test('Pairing validates code and keeps the server assigned shop identity', async () => {
  const response = { ok: true, json: async () => ({ success: true, data: { shop_id: 'shop-A', shop_name: 'A', agent_token: 'secret' } }) };
  const paired = await pairAgent('http://local', '123456', 'test-device', async () => response, async () => {});
  assert.equal(paired.shop_id, 'shop-A');
  assert.equal(paired.server_url, 'http://local');
  await assert.rejects(() => pairAgent('http://local', 'bad', 'device', async () => response, async () => {}), /exactly 6 digits/);
  await assert.rejects(() => pairAgent('ftp://local', '123456', 'device', async () => response, async () => {}), /http:\/\/ or https:\/\//);
  const htmlErrorResponse = { ok: false, status: 502, text: async () => '<html>Bad Gateway</html>' };
  await assert.rejects(() => pairAgent('http://local', '123456', 'device', async () => htmlErrorResponse, async () => {}), /unexpected response \(HTTP 502\)/);
});

test('Sumatra mappings use documented copies, color, sides, paper, orientation, range and scaling tokens', () => {
  const mapped = mapPrintSettingsToCli({
    ...config, copies: 5, color_mode: 'bw', sides: 'double_short', paper_size: 'A4',
    orientation: 'landscape', page_range: '1-3, 5', scaling: 'actual'
  }, capPrinter);
  assert.deepEqual(mapped.cliArgs.slice(0, 2), ['-print-to', 'Office Printer']);
  for (const token of ['5x', 'monochrome', 'duplexshort', 'paper=A4', 'landscape', '1-3,5', 'noscale']) assert.ok(mapped.settingsTokens.includes(token), token);
  assert.ok(!mapped.settingsTokens.some(token => /copies=|nup=/.test(token)));
  assert.ok(mapPrintSettingsToCli({ ...config, sides: 'single', color_mode: 'color' }, capPrinter).settingsTokens.includes('simplex'));
  assert.ok(mapPrintSettingsToCli({ ...config, sides: 'double_long' }, capPrinter).settingsTokens.includes('duplexlong'));
  assert.ok(mapPrintSettingsToCli({ ...config, scaling: 'fit' }, capPrinter).settingsTokens.includes('fit'));
  const preLaidOutLandscape = mapPrintSettingsToCli({ ...config, pages_per_sheet: 8, orientation: 'landscape' }, capPrinter, { layoutApplied: true });
  assert.equal(preLaidOutLandscape.settingsTokens.includes('landscape'), true, 'Pre-formatted landscape PDF must pass landscape token so printer driver switches paper orientation');
});

test('Rejects unknown, unsupported and invalid driver settings instead of silently ignoring', () => {
  assert.throws(() => mapPrintSettingsToCli({ copies: 1 }, capPrinter), /explicitly selected printer/);
  assert.throws(() => mapPrintSettingsToCli({ ...config, paper_size: 'A3' }, capPrinter), /not supported/);
  assert.throws(() => mapPrintSettingsToCli({ ...config, paper_tray: 'Tray 9' }, capPrinter), /not supported/);
  assert.throws(() => mapPrintSettingsToCli({ ...config, paper_tray: 'Tray 1' }, { name: config.printer_name }), /capabilities are unknown/);
  assert.throws(() => mapPrintSettingsToCli({ ...config, pages_per_sheet: 5 }, capPrinter), /one of 1, 2, 4, 6, 8, 9, 16/);
  assert.throws(() => mapPrintSettingsToCli({ ...config, page_range: 'all' }, capPrinter), /numeric pages/);
  assert.throws(() => mapPrintSettingsToCli({ ...config, sides: 'double' }, { ...capPrinter, capabilities: { ...capPrinter.capabilities, duplex: { state: 'unsupported', values: [] } } }), /does not support duplex/);
  assert.throws(() => mapPrintSettingsToCli({ ...config, paperType: 'Glossy Photo' }, capPrinter), /cannot be selected per job/);
  assert.throws(() => mapPrintSettingsToCli({ ...config, quality: 'High' }, capPrinter), /cannot be selected per job/);
});

test('PDF page imposition supports each requested N-up layout and numeric ranges', async () => {
  const sourcePath = path.join(tmp, 'source.pdf');
  const source = await PDFDocument.create();
  for (let i = 0; i < 17; i++) source.addPage([400, 600]);
  fs.writeFileSync(sourcePath, await source.save());
  assert.deepEqual(parseNumericPageRange('1-3,5', 17), [0, 1, 2, 4]);
  for (const nup of [1, 2, 4, 6, 8, 9, 16]) {
    const outputPath = path.join(tmp, `nup-${nup}.pdf`);
    const prepared = await preparePrintPdf(sourcePath, outputPath, { ...config, pages_per_sheet: nup, page_range: '1-17', paper_size: 'A4' });
    const rawBytes = fs.readFileSync(prepared.path);
    const result = await PDFDocument.load(rawBytes);
    assert.equal(result.getPageCount(), Math.ceil(17 / nup), `N-up ${nup}`);
    assert.equal(prepared.pageRangeApplied, true);
    if (nup > 1) {
      assert.ok(rawBytes.toString('latin1').includes('/Subtype /Form'), `N-up ${nup} output must embed visible Form XObject content`);
    }
  }
  const oneUpLandscape = await preparePrintPdf(sourcePath, path.join(tmp, 'oneup-landscape.pdf'), { ...config, pages_per_sheet: 1, orientation: 'landscape', paper_size: 'A4' });
  assert.equal(oneUpLandscape.layoutApplied, true);
  const oneUpPageSize = (await PDFDocument.load(fs.readFileSync(oneUpLandscape.path))).getPage(0).getSize();
  assert.ok(oneUpPageSize.width > oneUpPageSize.height, '1-up landscape sheet must be wider than tall');

  const margins = await preparePrintPdf(sourcePath, path.join(tmp, 'margins.pdf'), { ...config, margins: { mode: 'custom', left: 10, right: 10, top: 12, bottom: 12 }, scaling: { mode: 'custom', percent: 80 } });
  assert.equal(margins.generated, true);
  assert.equal((await PDFDocument.load(fs.readFileSync(margins.path))).getPageCount(), 17);
  await assert.rejects(() => preparePrintPdf(sourcePath, path.join(tmp, 'bad.pdf'), { margins: 'unsupported' }), /Unsupported margins/);
});

test('Printer inventory represents discovered capabilities and status without generic capability assumptions', () => {
  const printer = normalizePrinterRecord({ Name: 'Network MFP', PortName: 'IP_10.0.0.9', PrinterHostAddress: '10.0.0.9', Default: true, PrinterStatus: 3, QueueCount: 2, PaperSizes: ['A4'], ColorValues: ['Monochrome'], DuplexValues: ['OneSided'], Trays: ['Upper'] });
  assert.equal(printer.connection, 'network');
  assert.equal(printer.status.state, 'idle');
  assert.equal(printer.queue_count, 2);
  assert.deepEqual(printer.capabilities.paper_sizes.values, ['A4']);
  assert.equal(normalizePrinterRecord({ Name: 'Unknown' }).capabilities.duplex.state, 'unknown');
  assert.equal(findCompatiblePrinter([{ ...printer, is_online: false }], {}), null);
});

test('Scheduler only assigns selected shop queues, avoids busy queues, and supports multiple printers', () => {
  const printers = [
    { ...capPrinter, name: 'Shop A 1', is_busy: true, device_type: 'printer' },
    { ...capPrinter, name: 'Shop A 2', is_busy: false, device_type: 'printer' },
    { ...capPrinter, name: 'Shop B', is_busy: false, device_type: 'printer' }
  ];
  const job = { print_config: { color_mode: 'bw', sides: 'single', paper_size: 'A4' } };
  assert.equal(selectPrinterForJob(job, printers, ['Shop A 1', 'Shop A 2']).printer.name, 'Shop A 2');
  assert.equal(selectPrinterForJob(job, printers, ['Shop A 1'], new Set(['Shop A 1'])).waiting, true);
  assert.equal(selectPrinterForJob(job, printers, ['Shop A 1']).printer, null);
});

test('Xerox jobs wait instead of silently using a selected general printer', () => {
  const generalPrinter = { ...capPrinter, name: 'Epson L3150', device_type: 'printer' };
  const result = selectPrinterForJob(
    { print_config: { print_type: 'xerox', color_mode: 'bw', sides: 'single', paper_size: 'A4' } },
    [generalPrinter],
    ['Epson L3150']
  );
  assert.equal(result.printer, null);
  assert.equal(result.waiting, true);
  assert.match(result.reason, /No selected Xerox machine configured/);
});

test('Durable queue recovers interrupted submission as uncertain, blocks duplicate and requires explicit retry confirmation', () => {
  const queuePath = path.join(tmp, 'queue.json');
  const queue = new DurableJobQueue({ storagePath: queuePath });
  queue.enqueue({ job_id: 'order-1' });
  queue.claim('order-1');
  queue.updateStatus('order-1', 'submitted');
  assert.equal(queue.enqueue({ job_id: 'order-1' }), false);
  const recovered = new DurableJobQueue({ storagePath: queuePath });
  assert.equal(recovered.jobs.get('order-1').status, 'uncertain');
  assert.equal(recovered.retry('order-1').success, false);
  assert.equal(recovered.retry('order-1', { confirmUncertainOutput: true }).success, true);
  assert.equal(recovered.jobs.get('order-1').status, 'pending');
});

test('Print engine reports missing/offline printer and missing Sumatra explicitly', async () => {
  const pdf = await PDFDocument.create(); pdf.addPage();
  const pdfPath = path.join(tmp, 'valid.pdf'); fs.writeFileSync(pdfPath, await pdf.save());
  assert.throws(() => executeSumatraPrint(pdfPath, { ...config }, { printers: [] }), /not installed/);
  assert.throws(() => executeSumatraPrint(pdfPath, { ...config }, { printers: [{ ...capPrinter, is_online: false }] }), /offline/);
  assert.throws(() => executeSumatraPrint(pdfPath, { ...config }, { sumatraPath: 'missing.exe', pathExists: () => false }), /not found on PATH/);
});

test('Print engine resolves the installer-bundled Sumatra path from the agent home', async () => {
  const pdf = await PDFDocument.create(); pdf.addPage();
  const pdfPath = path.join(tmp, 'bundled-sumatra.pdf'); fs.writeFileSync(pdfPath, await pdf.save());
  const previousHome = process.env.PRINTNEST_AGENT_HOME;
  process.env.PRINTNEST_AGENT_HOME = tmp;
  const expectedPath = path.join(tmp, 'tools', 'SumatraPDF', 'SumatraPDF.exe');
  const seen = [];
  try {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = () => {};
    process.nextTick(() => { child.emit('spawn'); child.emit('close', 0, null); });
    await executeSumatraPrint(pdfPath, config, {
      sumatraPath: 'tools/SumatraPDF/SumatraPDF.exe',
      pathExists: value => { seen.push(value); return value === expectedPath; },
      printers: [capPrinter],
      spawnProcess: executable => { assert.equal(executable, expectedPath); return child; },
      timeout: 300
    });
    assert.deepEqual(seen, [expectedPath]);
  } finally {
    if (previousHome === undefined) delete process.env.PRINTNEST_AGENT_HOME;
    else process.env.PRINTNEST_AGENT_HOME = previousHome;
  }
});

test('Print engine handles process failure and only reports successful CLI submission', async () => {
  const pdf = await PDFDocument.create(); pdf.addPage();
  const pdfPath = path.join(tmp, 'process.pdf'); fs.writeFileSync(pdfPath, await pdf.save());
  const mockChild = exitCode => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => {};
    process.nextTick(() => { child.emit('spawn'); child.emit('close', exitCode, null); });
    return child;
  };
  const common = { sumatraPath: path.join(tmp, 'SumatraPDF.exe'), pathExists: () => true, printers: [capPrinter], timeout: 300 };
  await assert.rejects(() => executeSumatraPrint(pdfPath, config, { ...common, spawnProcess: () => mockChild(5) }), /driver or device reported a failure/);
  const result = await executeSumatraPrint(pdfPath, config, { ...common, spawnProcess: () => mockChild(0) });
  assert.equal(result.status, 'submitted');
  assert.equal(result.spoolerCompletion, 'not_observable');
});
