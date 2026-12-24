import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeFilePrintSettings,
  selectPrinterForJob,
  resolveFileTargetPlan
} from '../src/jobScheduler.js';

function makeShopDevices() {
  return [
    {
      name: 'EPSON L3150 Series',
      device_type: 'printer',
      is_online: true,
      is_default: true,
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
      is_default: false,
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
}

test('mergeFilePrintSettings preserves per-file printType=print even when order print_config is xerox', () => {
  const orderPrintConfig = {
    print_type: 'xerox',
    color_mode: 'bw',
    sides: 'double_long',
    paper_size: 'A4',
    copies: 1
  };
  const printerFileSettings = {
    printType: 'print',
    color: 'color',
    sides: 'single',
    copies: 2
  };

  const merged = mergeFilePrintSettings(orderPrintConfig, printerFileSettings);
  assert.equal(merged.print_type, 'printer');
  assert.equal(merged.color_mode, 'color');
  assert.equal(merged.sides, 'single');
  assert.equal(merged.copies, 2);
});

test('Mixed job (Doc 1 = Xerox, Doc 2 = Printer) routes Doc 1 to Xerox and Doc 2 to Printer independently', () => {
  const devices = makeShopDevices();
  const selected = devices.map(d => d.name);

  const mixedJob = {
    job_id: 'ORD-MIX-1',
    print_config: {
      print_type: 'xerox', // Order-level primary comes from File 1
      color_mode: 'bw',
      sides: 'double_long',
      paper_size: 'A4',
      copies: 1
    },
    files: [
      {
        original_name: 'xerox_doc.pdf',
        settings: { printType: 'xerox', color: 'bw', sides: 'double_long', paperSize: 'A4', copies: 1 }
      },
      {
        original_name: 'color_printer_doc.pdf',
        settings: { printType: 'print', color: 'color', sides: 'single', paperSize: 'A4', copies: 1 }
      }
    ]
  };

  const plan = resolveFileTargetPlan(mixedJob, devices, selected);
  assert.equal(plan.ready, true);
  assert.equal(plan.assignments.length, 2);
  assert.equal(plan.assignments[0].printer.name, 'Canon High-Speed Xerox');
  assert.equal(plan.assignments[0].printConfig.print_type, 'xerox');
  assert.equal(plan.assignments[0].printConfig.color_mode, 'bw');
  assert.equal(plan.assignments[1].printer.name, 'EPSON L3150 Series');
  assert.equal(plan.assignments[1].printConfig.print_type, 'printer');
  assert.equal(plan.assignments[1].printConfig.color_mode, 'color');
  assert.equal(plan.printers.length, 2);
});

test('Mixed job (Doc 1 = Printer Color, Doc 2 = Xerox Duplex) routes Doc 1 to Printer and Doc 2 to Xerox', () => {
  const devices = makeShopDevices();
  const selected = devices.map(d => d.name);

  const mixedJob = {
    job_id: 'ORD-MIX-2',
    print_config: {
      print_type: 'printer',
      color_mode: 'color',
      sides: 'single',
      paper_size: 'A4',
      copies: 1
    },
    files: [
      {
        original_name: 'printer_doc.pdf',
        settings: { printType: 'print', color: 'color', sides: 'single', paperSize: 'A4', copies: 1 }
      },
      {
        original_name: 'xerox_doc.pdf',
        settings: { printType: 'xerox', color: 'bw', sides: 'double_long', paperSize: 'A4', copies: 3 }
      }
    ]
  };

  const plan = resolveFileTargetPlan(mixedJob, devices, selected);
  assert.equal(plan.ready, true);
  assert.equal(plan.assignments[0].printer.name, 'EPSON L3150 Series');
  assert.equal(plan.assignments[0].printConfig.color_mode, 'color');
  assert.equal(plan.assignments[1].printer.name, 'Canon High-Speed Xerox');
  assert.equal(plan.assignments[1].printConfig.print_type, 'xerox');
  assert.equal(plan.assignments[1].printConfig.color_mode, 'bw');
  assert.equal(plan.assignments[1].printConfig.copies, 3);
});

test('Mixed job waits safely when either required device is offline or unselected instead of printing on the wrong machine', () => {
  const devices = makeShopDevices();

  const mixedJob = {
    job_id: 'ORD-MIX-3',
    print_config: { print_type: 'xerox', color_mode: 'bw', sides: 'single', paper_size: 'A4' },
    files: [
      { original_name: 'xerox.pdf', settings: { printType: 'xerox', color: 'bw', sides: 'single' } },
      { original_name: 'printer.pdf', settings: { printType: 'print', color: 'bw', sides: 'single' } }
    ]
  };

  // Only Xerox selected -> cannot send Printer file to Xerox
  const missingPrinterPlan = resolveFileTargetPlan(mixedJob, devices, ['Canon High-Speed Xerox']);
  assert.equal(missingPrinterPlan.ready, false);
  assert.equal(missingPrinterPlan.waiting, true);
  assert.equal(missingPrinterPlan.requestedDevice, 'printer');

  // General printer jammed -> waits cleanly
  const jammedDevices = [
    { ...devices[0], has_blocking_alert: true, alerts: ['Paper Jam'] },
    devices[1]
  ];
  const jammedPlan = resolveFileTargetPlan(mixedJob, jammedDevices, devices.map(d => d.name));
  assert.equal(jammedPlan.ready, false);
  assert.equal(jammedPlan.waiting, true);
  assert.match(jammedPlan.reason, /Paper Jam/i);

  // Single-role job continues to work via both selectPrinterForJob and resolveFileTargetPlan
  const singleRoleJob = {
    job_id: 'ORD-SINGLE-1',
    print_config: { print_type: 'printer', color_mode: 'color', sides: 'single', paper_size: 'A4' },
    files: [{ original_name: 'one.pdf', settings: { printType: 'print', color: 'color', sides: 'single' } }]
  };
  assert.equal(selectPrinterForJob(singleRoleJob, devices, devices.map(d => d.name)).printer.name, 'EPSON L3150 Series');
  const singlePlan = resolveFileTargetPlan(singleRoleJob, devices, devices.map(d => d.name));
  assert.equal(singlePlan.ready, true);
  assert.equal(singlePlan.assignments[0].printer.name, 'EPSON L3150 Series');
});
