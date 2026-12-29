import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';

import { printPdfWithSettings } from '../src/printEngine.js';
import { normalizePrinterRecord } from '../src/printerDiscovery.js';

test('v1.3.22 preserves exact B&W and Color print settings in mockSpooler execution without regressions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-v22-speed-'));
  const pdfPath = path.join(dir, 'sample.pdf');
  try {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    fs.writeFileSync(pdfPath, await doc.save());

    const calls = [];
    const bwRes = await printPdfWithSettings(pdfPath, {
      printer_name: 'Office Printer',
      color_mode: 'bw',
      sides: 'double_long',
      paper_size: 'A4',
      orientation: 'portrait',
      copies: 2
    }, {
      tempDirectory: dir,
      mockSpooler: async (_file, _cfg, mapping) => {
        calls.push(mapping);
        return { exitCode: 0 };
      }
    });

    const colorRes = await printPdfWithSettings(pdfPath, {
      printer_name: 'Office Printer',
      color_mode: 'color',
      sides: 'single',
      paper_size: 'A4',
      orientation: 'landscape',
      copies: 1
    }, {
      tempDirectory: dir,
      mockSpooler: async (_file, _cfg, mapping) => {
        calls.push(mapping);
        return { exitCode: 0 };
      }
    });

    assert.equal(bwRes.success, true);
    assert.equal(colorRes.success, true);
    assert.equal(calls.length, 2);
    assert.ok(calls[0].cliArgs.join(' ').includes('monochrome'));
    assert.ok(calls[0].cliArgs.join(' ').includes('duplexlong'));
    assert.ok(calls[1].cliArgs.join(' ').includes('color'));
    assert.ok(calls[1].cliArgs.join(' ').includes('landscape'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('normalizePrinterRecord does not leave zero-queue PrinterStatus=4 printers stuck busy', () => {
  const zeroQueue = normalizePrinterRecord({
    Name: 'Epson L3150 Series',
    PortName: 'USB001',
    PrinterStatus: 4,
    IsBusy: false,
    QueueCount: 0,
    Status: 'Printing'
  });
  assert.equal(zeroQueue.is_busy, false);
  assert.equal(zeroQueue.status.state, 'idle');

  const activeQueue = normalizePrinterRecord({
    Name: 'Epson L3150 Series',
    PortName: 'USB001',
    PrinterStatus: 4,
    IsBusy: true,
    QueueCount: 1,
    Status: 'Printing'
  });
  assert.equal(activeQueue.is_busy, true);
  assert.equal(activeQueue.status.state, 'busy');
});
