import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePrinterRecord,
  detectManufacturer,
  detectClassification,
  normalizeTrayRecord,
  findCompatiblePrinter
} from '../src/printerDiscovery.js';
import { mapPrintSettingsToCli } from '../src/capabilityMapper.js';
import { selectPrinterForJob, mergeFilePrintSettings } from '../src/jobScheduler.js';

describe('Phase D: Smart Printer Discovery & Capabilities', () => {

  test('Detects physical Xerox, Canon, HP, Brother, Epson and virtual printers correctly', () => {
    assert.equal(detectManufacturer('Canon iR3035/iR3045', 'Canon iR3035 Class Driver'), 'Canon');
    assert.equal(detectManufacturer('Brother DCP-T420W', 'Brother DCP-T420W Printer'), 'Brother');
    assert.equal(detectManufacturer('Xerox AltaLink C8035', 'Xerox GPD PCL6 V5.5'), 'Xerox');
    assert.equal(detectManufacturer('HP LaserJet Pro M404n', 'HP LaserJet Driver'), 'HP');
    assert.equal(detectManufacturer('Epson EcoTank L3250', 'Epson ESC/P-R'), 'Epson');

    assert.equal(detectClassification('Canon iR3035', 'Canon Driver', 'USB001'), 'physical');
    assert.equal(detectClassification('Brother DCP-T420W', 'Brother Driver', '192.168.1.50'), 'physical');
    assert.equal(detectClassification('Microsoft Print to PDF', 'Microsoft PDF', 'PORTPROMPT:'), 'virtual');
    assert.equal(detectClassification('OneNote (Desktop)', 'OneNote Driver', 'nul:'), 'virtual');

    // Regression: OneSided + TwoSided* must set supports_duplex=true (never negated by OneSided)
    const epson = normalizePrinterRecord({
      Name: 'EPSON L3150 Series',
      DriverName: 'Epson ESC/P-R V4 Class Driver',
      PortName: 'USB005',
      PrinterStatus: 3,
      ColorValues: ['Color'],
      DuplexValues: ['OneSided', 'TwoSidedLongEdge', 'TwoSidedShortEdge'],
      CapDesc: ['Copies', 'Color', 'Duplex', 'Collate']
    });
    assert.equal(epson.supports_duplex, true);
    assert.equal(epson.supported_settings.sides.supported, true);
    assert.deepEqual(epson.supported_settings.sides.modes, ['single', 'double_long', 'double_short']);

    // Copier / imageRUNNER auto-classifies as xerox with duplex support
    const canonCopier = normalizePrinterRecord({
      Name: 'Canon iR3035/iR3045',
      DriverName: 'Canon UFR II',
      PortName: 'IP_192.168.1.80',
      PrinterStatus: 3,
      ColorValues: ['Monochrome'],
      DuplexValues: ['OneSided', 'TwoSidedLongEdge', 'TwoSidedShortEdge']
    });
    assert.equal(canonCopier.device_type, 'xerox');
    assert.equal(canonCopier.supports_duplex, true);
  });

  test('Normalizes 2-tray and 4-tray Xerox/Canon configurations with Bypass Tray independent of duplex', () => {
    // 2-tray Brother / Canon desktop setup
    const tray1 = normalizeTrayRecord('Tray 1', 0);
    const bypass = normalizeTrayRecord('Manual Feed / Multi-Purpose', 1);
    assert.equal(tray1.id, 'tray_1');
    assert.equal(tray1.type, 'cassette');
    assert.equal(bypass.id, 'bypass');
    assert.equal(bypass.is_bypass, true);

    // 4-tray Xerox high-speed machine setup
    const xTrays = ['Auto Select', 'Tray 1', 'Tray 2', 'Tray 3', 'Tray 4', 'Bypass Tray'].map((t, idx) => normalizeTrayRecord(t, idx));
    assert.equal(xTrays[0].id, 'auto');
    assert.equal(xTrays[1].id, 'tray_1');
    assert.equal(xTrays[2].id, 'tray_2');
    assert.equal(xTrays[3].id, 'tray_3');
    assert.equal(xTrays[4].id, 'tray_4');
    assert.equal(xTrays[5].id, 'bypass');

    // Confirm Tray selection is independent of simplex/duplex
    const xeroxPrinter = normalizePrinterRecord({
      Name: 'Xerox WorkCentre 5855',
      PortName: 'IP_192.168.1.100',
      PrinterStatus: 3,
      DuplexValues: ['OneSided', 'TwoSidedLongEdge'],
      Trays: ['Tray 1', 'Tray 2', 'Tray 3', 'Tray 4', 'Bypass Tray'],
      PaperSizes: ['A4', 'A3', 'Legal', 'Letter']
    });

    // Tray 2 with single-sided (simplex)
    const simplexTray2 = mapPrintSettingsToCli({
      printer_name: 'Xerox WorkCentre 5855',
      paper_tray: 'Tray 2',
      sides: 'single'
    }, xeroxPrinter);
    assert.ok(simplexTray2.settingsTokens.includes('bin=Tray 2'));
    assert.ok(simplexTray2.settingsTokens.includes('simplex'));

    // Tray 2 with two-sided (duplex)
    const duplexTray2 = mapPrintSettingsToCli({
      printer_name: 'Xerox WorkCentre 5855',
      paper_tray: 'Tray 2',
      sides: 'double_long'
    }, xeroxPrinter);
    assert.ok(duplexTray2.settingsTokens.includes('bin=Tray 2'));
    assert.ok(duplexTray2.settingsTokens.includes('duplexlong'));
  });

  test('Identifies real-time sensor alerts: paper jam, paper empty, cover open, error', () => {
    // Paper Jam Alert
    const jammed = normalizePrinterRecord({
      Name: 'Canon iR3035',
      PortName: 'USB001',
      PrinterStatus: 3,
      IsPaperJammed: true
    });
    assert.equal(jammed.has_blocking_alert, true);
    assert.ok(jammed.alerts.includes('Paper Jam Detected'));
    assert.equal(jammed.status.state, 'error');

    // Paper Empty Alert
    const outOfPaper = normalizePrinterRecord({
      Name: 'Brother DCP-T420W',
      PortName: 'USB002',
      PrinterStatus: 3,
      IsOutOfPaper: true
    });
    assert.equal(outOfPaper.has_blocking_alert, true);
    assert.ok(outOfPaper.alerts.includes('Paper Empty in Input Bin'));
    assert.equal(outOfPaper.status.state, 'error');

    // Cover Open Alert
    const doorOpen = normalizePrinterRecord({
      Name: 'Xerox AltaLink',
      PortName: 'IP_192.168.1.50',
      PrinterStatus: 3,
      IsDoorOpened: true
    });
    assert.equal(doorOpen.has_blocking_alert, true);
    assert.ok(doorOpen.alerts.includes('Cover or Door Open'));
    assert.equal(doorOpen.status.state, 'error');
  });

  test('Blocks job dispatch to printers with active blocking alerts', () => {
    const jammedPrinter = normalizePrinterRecord({
      Name: 'Canon Jammed',
      PortName: 'USB001',
      PrinterStatus: 3,
      IsPaperJammed: true,
      PaperSizes: ['A4']
    });

    const readyPrinter = normalizePrinterRecord({
      Name: 'Brother Ready',
      PortName: 'USB002',
      PrinterStatus: 3,
      PaperSizes: ['A4']
    });

    // 1. findCompatiblePrinter skips jammed device
    assert.equal(findCompatiblePrinter([jammedPrinter], { paperSize: 'A4' }), null);
    assert.equal(findCompatiblePrinter([readyPrinter], { paperSize: 'A4' })?.name, 'Brother Ready');

    // 2. selectPrinterForJob reports alert reason and does not dispatch
    const job = { print_config: { color_mode: 'bw', sides: 'single', paper_size: 'A4' } };
    const result = selectPrinterForJob(job, [jammedPrinter], ['Canon Jammed']);
    assert.equal(result.printer, null);
    assert.equal(result.waiting, true);
    assert.ok(result.reason.includes('Paper Jam Detected'));

    // 3. Sumatra CLI mapper throws explicit error on jammed queue
    assert.throws(() => {
      mapPrintSettingsToCli({ printer_name: 'Canon Jammed', sides: 'single' }, jammedPrinter);
    }, /blocked by alert.*Paper Jam Detected/);
  });

  test('Enforces all customer print settings: copies, color, duplex, paper sizes, trays', () => {
    const monoPrinter = normalizePrinterRecord({
      Name: 'Mono Laser',
      PortName: 'USB001',
      PrinterStatus: 3,
      ColorValues: ['Monochrome'],
      DuplexValues: ['OneSided'],
      PaperSizes: ['A4', 'Letter'],
      Trays: ['Tray 1']
    });

    // Valid mono single A4
    const valid = mapPrintSettingsToCli({
      printer_name: 'Mono Laser',
      copies: 3,
      color_mode: 'bw',
      sides: 'single',
      paper_size: 'A4',
      orientation: 'portrait'
    }, monoPrinter);
    assert.ok(valid.settingsTokens.includes('3x'));
    assert.ok(valid.settingsTokens.includes('monochrome'));
    assert.ok(valid.settingsTokens.includes('simplex'));
    assert.ok(valid.settingsTokens.includes('paper=A4'));

    // Reject Color on Mono printer with clear explanation
    assert.throws(() => {
      mapPrintSettingsToCli({ printer_name: 'Mono Laser', color_mode: 'color' }, monoPrinter);
    }, /does not support colour/);

    // Reject Duplex on Single-Sided printer with clear explanation
    assert.throws(() => {
      mapPrintSettingsToCli({ printer_name: 'Mono Laser', sides: 'double_long' }, monoPrinter);
    }, /does not support duplex/);

    // Reject unsupported Tray with clear explanation
    assert.throws(() => {
      mapPrintSettingsToCli({ printer_name: 'Mono Laser', paper_tray: 'Tray 4' }, monoPrinter);
    }, /Input tray "Tray 4" is not supported/);

    // Reject unsupported Paper Size
    assert.throws(() => {
      mapPrintSettingsToCli({ printer_name: 'Mono Laser', paper_size: 'A3' }, monoPrinter);
    }, /Paper size "A3" is not supported/);
  });

  test('Test prints target exclusively the specified printer without fallback', () => {
    const printers = [
      normalizePrinterRecord({ Name: 'Printer A', PortName: 'USB001', PrinterStatus: 3, PaperSizes: ['A4'] }),
      normalizePrinterRecord({ Name: 'Printer B', PortName: 'USB002', PrinterStatus: 3, PaperSizes: ['A4'] })
    ];

    // Targeted test print to Printer B
    const testJobB = {
      is_test: true,
      print_config: { printer_name: 'Printer B', sides: 'single', paper_size: 'A4' }
    };
    const choiceB = selectPrinterForJob(testJobB, printers, ['Printer A']);
    assert.equal(choiceB.printer?.name, 'Printer B');

    // Test print to offline printer rejects and never falls back to Printer A
    const offlinePrinters = [
      normalizePrinterRecord({ Name: 'Printer A (Ready)', PortName: 'USB001', PrinterStatus: 3, PaperSizes: ['A4'] }),
      normalizePrinterRecord({ Name: 'Printer B (Offline)', PortName: 'USB002', PrinterStatus: 7, WorkOffline: true, PaperSizes: ['A4'] })
    ];
    const testJobOffline = {
      is_test: true,
      print_config: { printer_name: 'Printer B (Offline)', sides: 'single', paper_size: 'A4' }
    };
    const choiceOffline = selectPrinterForJob(testJobOffline, offlinePrinters, ['Printer A (Ready)']);
    assert.equal(choiceOffline.printer, null);
    assert.equal(choiceOffline.waiting, true);
    assert.ok(choiceOffline.reason.includes('offline'));
  });

});
