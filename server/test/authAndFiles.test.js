import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { validateEmail, validateStrongPassword } from '../services/validation.js';
import { convertOfficeDocumentToPdf, isOfficeDocument } from '../services/officeConverter.js';
import authRouter from '../routes/auth.js';
import { store } from '../data/store.js';
import { dbClient } from '../database/dbClient.js';

function createMinimalZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.from(content, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    localParts.push(local, compBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + compBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function getRouteHandler(router, method, routePath) {
  const layer = router.stack.find(s => s.route && s.route.path === routePath && s.route.methods[method.toLowerCase()]);
  assert.ok(layer, `Route ${method} ${routePath} should exist`);
  return async (req, res) => {
    for (const fn of layer.route.stack) {
      let nextCalled = false;
      await fn.handle(req, res, () => { nextCalled = true; });
      if (!nextCalled) break;
    }
    return res;
  };
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
}

test('Email validation enforces @domain.tld and catches domain typos', () => {
  assert.equal(validateEmail('user@gmail.com').valid, true);
  assert.equal(validateEmail('shop.owner@domain.in').valid, true);
  assert.equal(validateEmail('').valid, false);
  assert.equal(validateEmail('invalidemail').valid, false);
  assert.equal(validateEmail('user@localhost').valid, false);
  assert.equal(validateEmail('user@gmail.con').valid, false);
});

test('Strong password validation requires 8+ chars, upper, lower, digit, special, and rejects personal info', () => {
  assert.equal(validateStrongPassword('short1!A').valid, true);
  assert.equal(validateStrongPassword('PrintN3st#2026').valid, true);
  assert.equal(validateStrongPassword('Ab1!xyz').valid, false); // too short
  assert.equal(validateStrongPassword('lowercase1!').valid, false); // no uppercase
  assert.equal(validateStrongPassword('UPPERCASE1!').valid, false); // no lowercase
  assert.equal(validateStrongPassword('NoDigitsHere!').valid, false); // no digit
  assert.equal(validateStrongPassword('NoSpecialChar1').valid, false); // no special char
  assert.equal(validateStrongPassword('Rahul@1234', { email: 'rahul@gmail.com' }).valid, false); // contains email local
});

test('Customer register enforces unique email, valid @gmail.com format, strong password, and unique password', async () => {
  const register = getRouteHandler(authRouter, 'POST', '/customer/register');
  const uniqueSuffix = Date.now();
  const strongPwd1 = `Pr!ntAlpha_${String(uniqueSuffix).slice(-4)}#9`;
  const strongPwd2 = `Pr!ntBeta_${String(uniqueSuffix).slice(-4)}$5`;
  const email1 = `uniquecust_${uniqueSuffix}@gmail.com`;
  const email2 = `uniquecust2_${uniqueSuffix}@gmail.com`;
  const createdPhone = `91${String(uniqueSuffix).slice(-8)}`;

  // Weak password rejected
  const resWeak = mockRes();
  await register({
    ip: '127.0.0.1',
    body: { name: 'Test User', phone: '9888000111', email: email1, password: 'weak' }
  }, resWeak);
  assert.equal(resWeak.statusCode, 400);

  // Invalid email rejected
  const resBadEmail = mockRes();
  await register({
    ip: '127.0.0.1',
    body: { name: 'Test User', phone: '9888000111', email: 'notanemail', password: strongPwd1 }
  }, resBadEmail);
  assert.equal(resBadEmail.statusCode, 400);

  // Valid unique customer registration succeeds
  const resOk = mockRes();
  try {
    await register({
      ip: '127.0.0.1',
      body: { name: 'Test User', phone: createdPhone, email: email1, password: strongPwd1 }
    }, resOk);
    assert.equal(resOk.statusCode, 201);
    assert.equal(resOk.body.success, true);

    // Newly registered customer can immediately log in by email and phone
    const login = getRouteHandler(authRouter, 'POST', '/customer/login');
    const resLoginEmail = mockRes();
    await login({ ip: '127.0.0.1', body: { identifier: email1, password: strongPwd1 } }, resLoginEmail);
    assert.equal(resLoginEmail.statusCode, 200);
    assert.equal(resLoginEmail.body.success, true);

    const resLoginPhone = mockRes();
    await login({ ip: '127.0.0.1', body: { identifier: createdPhone, password: strongPwd1 } }, resLoginPhone);
    assert.equal(resLoginPhone.statusCode, 200);
    assert.equal(resLoginPhone.body.success, true);

    // Duplicate email rejected with 409
    const resDupEmail = mockRes();
    await register({
      ip: '127.0.0.1',
      body: { name: 'Another User', phone: `97${String(uniqueSuffix).slice(-8)}`, email: email1, password: strongPwd2 }
    }, resDupEmail);
    assert.equal(resDupEmail.statusCode, 409);

    // Duplicate password across different user rejected with 409
    const resDupPwd = mockRes();
    await register({
      ip: '127.0.0.1',
      body: { name: 'Another User', phone: `96${String(uniqueSuffix).slice(-8)}`, email: email2, password: strongPwd1 }
    }, resDupPwd);
    assert.equal(resDupPwd.statusCode, 409);
  } finally {
    const custId = resOk.body?.data?.customer?.id;
    const idx = store.customers.findIndex(c => c.email === email1 || (custId && c.id === custId));
    if (idx !== -1) {
      store.customers.splice(idx, 1);
      store.persistCustomers();
    }
    if (dbClient.mode === 'postgres' && custId) {
      try { await dbClient.query('DELETE FROM customers WHERE id = $1', [custId]); } catch (_) {}
    }
  }
});

test('Office converter converts TXT, CSV, RTF, DOCX, XLSX, PPTX, and ODT into valid PDFs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printnest-office-'));
  try {
    const samples = [
      { name: 'notes.txt', data: Buffer.from('Line 1\nLine 2\nPrintNest Office Test', 'utf8') },
      { name: 'rates.csv', data: Buffer.from('Item,Price\nB&W,2\nColor,10', 'utf8') },
      { name: 'letter.rtf', data: Buffer.from('{\\rtf1\\ansi Hello PrintNest \\par Second line}', 'utf8') },
      {
        name: 'report.docx',
        data: createMinimalZip([{ name: 'word/document.xml', content: '<w:document><w:body><w:p><w:r><w:t>Hello Word Document</w:t></w:r></w:p></w:body></w:document>' }])
      },
      {
        name: 'sheet.xlsx',
        data: createMinimalZip([{ name: 'xl/worksheets/sheet1.xml', content: '<worksheet><sheetData><row><c t="inlineStr"><is><t>Item</t></is></c><c><v>42</v></c></row></sheetData></worksheet>' }])
      },
      {
        name: 'deck.pptx',
        data: createMinimalZip([
          { name: 'ppt/slides/slide1.xml', content: '<p:sld><a:t>Slide One Title</a:t></p:sld>' },
          { name: 'ppt/slides/slide2.xml', content: '<p:sld><a:t>Slide Two Body</a:t></p:sld>' }
        ])
      },
      {
        name: 'doc.odt',
        data: createMinimalZip([{ name: 'content.xml', content: '<office:document-content><office:body><office:text><text:h>ODT Heading</text:h><text:p>ODT Paragraph</text:p></office:text></office:body></office:document-content>' }])
      }
    ];

    for (const sample of samples) {
      assert.equal(isOfficeDocument(sample.name), true, `${sample.name} must be recognized as an office/document type`);
      const srcPath = path.join(tmpDir, sample.name);
      fs.writeFileSync(srcPath, sample.data);
      const out = await convertOfficeDocumentToPdf(srcPath, sample.name, tmpDir);
      assert.ok(fs.existsSync(out.pdfPath), `${sample.name} must produce a PDF`);
      const header = fs.readFileSync(out.pdfPath).subarray(0, 5).toString('ascii');
      assert.equal(header, '%PDF-', `${sample.name} converted file must start with %PDF-`);
      assert.ok(out.pageCount >= 1, `${sample.name} must have >= 1 page`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
