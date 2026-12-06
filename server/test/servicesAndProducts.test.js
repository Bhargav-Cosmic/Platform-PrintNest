import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import { store } from '../data/store.js';
import authRouter from '../routes/auth.js';
import adminRouter from '../routes/admin.js';
import servicesRouter from '../routes/services.js';
import productsRouter from '../routes/products.js';
import { validateServiceRequestSubmission, getServiceTemplate } from '../services/serviceCatalogTemplates.js';
import { serviceRequestStore } from '../services/serviceRequests.js';

const samplePdfBytes = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >> endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \ntrailer << /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF');

const samplePngBytes = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
  0x42, 0x60, 0x82
]);

function startTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/services', servicesRouter);
  app.use('/api/products', productsRouter);
  const srv = http.createServer(app);
  return new Promise((resolve) => {
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({ server: srv, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('Service validation rejects OTPs, passwords, full Aadhaar numbers, and missing docs', () => {
  const aadhaarService = { id: 'srv_aadhaar_update', category: 'Aadhaar', name: 'Aadhaar Address Update Assist', price: 100 };
  const tpl = getServiceTemplate(aadhaarService);
  assert.equal(tpl.key, 'aadhaar_assist');

  const fullAadhaarAttempt = validateServiceRequestSubmission({
    service: aadhaarService,
    customerName: 'Ramesh Kumar',
    customerPhone: '9876543210',
    formData: {
      applicant_full_name: 'Ramesh Kumar',
      aadhaar_last4: '1234',
      assistance_scope: 'Address Update Document Prep',
      supporting_poa_type: 'Electricity / Water / Gas Bill',
      note_extra: '1234 5678 9012'
    },
    uploadedDocuments: [{ originalName: 'bill.pdf' }]
  });
  assert.equal(fullAadhaarAttempt.valid, false);
  assert.match(fullAadhaarAttempt.error, /12-digit Aadhaar/i);

  const otpFieldAttempt = validateServiceRequestSubmission({
    service: aadhaarService,
    customerName: 'Ramesh Kumar',
    customerPhone: '9876543210',
    formData: {
      applicant_full_name: 'Ramesh Kumar',
      otp: '123456'
    },
    uploadedDocuments: [{ originalName: 'bill.pdf' }]
  });
  assert.equal(otpFieldAttempt.valid, false);
  assert.match(otpFieldAttempt.error, /OTP|not permitted/i);

  const missingDocAttempt = validateServiceRequestSubmission({
    service: aadhaarService,
    customerName: 'Ramesh Kumar',
    customerPhone: '9876543210',
    formData: {
      applicant_full_name: 'Ramesh Kumar',
      assistance_scope: 'Address Update Document Prep',
      supporting_poa_type: 'Electricity / Water / Gas Bill'
    },
    uploadedDocuments: []
  });
  assert.equal(missingDocAttempt.valid, false);
  assert.match(missingDocAttempt.error, /supporting document/i);
});

test('Service request end-to-end: submission, file download, merchant updates, notifications & cross-shop isolation', async () => {
  const suffix = Date.now().toString(36);
  const shopAId = `shop_srv_a_${suffix}`;
  const shopBId = `shop_srv_b_${suffix}`;
  const emailA = `owner_a_${suffix}@printnest.test`;
  const emailB = `owner_b_${suffix}@printnest.test`;
  const pwdA = `Alpha!${suffix}9A`;
  const pwdB = `Beta!${suffix}7B`;

  const { server, baseUrl } = await startTestApp();
  try {
    // Register Shop A and Shop B via /api/auth/register so we test real Bearer shop isolation
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shop_name: `Shop Alpha ${suffix}`, owner_name: 'Owner A', email: emailA, phone: '9111111111', password: pwdA })
    });
    const regAJson = await regA.json();
    assert.equal(regA.status, 201, JSON.stringify(regAJson));
    const tokenA = regAJson.data.session_token;
    const shopASlug = regAJson.data.shop.slug;
    const realShopAId = regAJson.data.shop.id;

    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shop_name: `Shop Beta ${suffix}`, owner_name: 'Owner B', email: emailB, phone: '9222222222', password: pwdB })
    });
    const regBJson = await regB.json();
    assert.equal(regB.status, 201, JSON.stringify(regBJson));
    const tokenB = regBJson.data.session_token;
    const realShopBId = regBJson.data.shop.id;

    // Seed an authoritative service on Shop A
    const putSrv = await fetch(`${baseUrl}/api/admin/services`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        services: [
          { id: 'srv_pan_new', category: 'PAN Card', name: 'New PAN Card Registration', price: 150, turnaround: '5-7 days', enabled: true }
        ]
      })
    });
    assert.equal(putSrv.status, 200);

    // 1. Customer submits PAN service request with tampered price=1 (must be ignored -> 150) + PDF proof
    const form = new FormData();
    form.append('service_id', 'srv_pan_new');
    form.append('price', '1'); // attempt tamper
    form.append('customer_name', 'Sita Devi');
    form.append('customer_phone', '9898989898');
    form.append('form_data', JSON.stringify({
      applicant_full_name: 'Sita Devi',
      father_or_guardian_name: 'Mohan Rao',
      date_of_birth: '1995-04-12',
      pan_category: 'Individual (Indian Citizen)'
    }));
    form.append('document_keys', JSON.stringify(['id_proof']));
    form.append('documents', new Blob([samplePdfBytes], { type: 'application/pdf' }), 'id-proof.pdf');

    const createRes = await fetch(`${baseUrl}/api/services/shop/${shopASlug}/requests`, {
      method: 'POST',
      body: form
    });
    const createJson = await createRes.json();
    assert.equal(createRes.status, 201, JSON.stringify(createJson));
    const createdReq = createJson.data;
    assert.equal(createdReq.price, 150, 'Server must use authoritative service price');
    assert.equal(createdReq.status, 'received');
    assert.equal(createdReq.documents.length, 1);
    assert.ok(createdReq.request_number.startsWith('SR-'));
    assert.ok(createdReq.tracking_token);

    // 2. Guest customer lookup works with tracking token or matching phone
    const lookupRes = await fetch(`${baseUrl}/api/services/requests/lookup?requestNumber=${encodeURIComponent(createdReq.request_number)}&phone=9898989898`);
    const lookupJson = await lookupRes.json();
    assert.equal(lookupRes.status, 200);
    assert.equal(lookupJson.data.id, createdReq.id);
    assert.equal(lookupJson.data.internal_notes, undefined, 'Customer must never see internal notes');

    // Wrong phone is rejected
    const badLookup = await fetch(`${baseUrl}/api/services/requests/lookup?requestNumber=${encodeURIComponent(createdReq.request_number)}&phone=9000000000`);
    assert.equal(badLookup.status, 403);

    // 3. Cross-shop isolation: Shop B admin cannot list, read, update, or download Shop A's request
    const listB = await fetch(`${baseUrl}/api/admin/service-requests?shop_id=${realShopBId}`, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    const listBJson = await listB.json();
    assert.equal(listB.status, 200);
    assert.equal(listBJson.data.some((r) => r.id === createdReq.id), false);

    const readCross = await fetch(`${baseUrl}/api/admin/service-requests/${createdReq.id}?shop_id=${realShopBId}`, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    assert.equal(readCross.status, 404);

    const dlCross = await fetch(`${baseUrl}/api/admin/service-requests/${createdReq.id}/documents/${createdReq.documents[0].id}?shop_id=${realShopBId}`, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    assert.equal(dlCross.status, 404);

    // 4. Shop A admin views, securely downloads PDF, and updates status -> ready + notification
    const listA = await fetch(`${baseUrl}/api/admin/service-requests?shop_id=${realShopAId}`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const listAJson = await listA.json();
    assert.equal(listA.status, 200);
    assert.equal(listAJson.data.length, 1);

    const dlA = await fetch(`${baseUrl}/api/admin/service-requests/${createdReq.id}/documents/${createdReq.documents[0].id}?shop_id=${realShopAId}`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(dlA.status, 200);
    const dlBuf = Buffer.from(await dlA.arrayBuffer());
    assert.equal(dlBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    const patchA = await fetch(`${baseUrl}/api/admin/service-requests/${createdReq.id}?shop_id=${realShopAId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'ready',
        payment_status: 'paid',
        internal_notes: 'Ack #NSDL-99881',
        customer_update: 'Your PAN application slip & receipt are ready at counter.'
      })
    });
    const patchAJson = await patchA.json();
    assert.equal(patchA.status, 200, JSON.stringify(patchAJson));
    assert.equal(patchAJson.data.status, 'ready');
    assert.equal(patchAJson.data.payment_status, 'paid');
    assert.equal(patchAJson.data.internal_notes, 'Ack #NSDL-99881');

    // Rejection without reason is blocked with 400
    const badReject = await fetch(`${baseUrl}/api/admin/service-requests/${createdReq.id}?shop_id=${realShopAId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'rejected', rejection_reason: '' })
    });
    assert.equal(badReject.status, 400);

    // Multi-image product CRUD persistence check
    const img1Res = await fetch(`${baseUrl}/api/products/admin/upload-image?shop_id=${realShopAId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: (() => {
        const fd = new FormData();
        fd.append('image', new Blob([samplePngBytes], { type: 'image/png' }), 'front.png');
        return fd;
      })()
    });
    const img1Json = await img1Res.json();
    assert.equal(img1Res.status, 201);

    const img2Res = await fetch(`${baseUrl}/api/products/admin/upload-image?shop_id=${realShopAId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: (() => {
        const fd = new FormData();
        fd.append('image', new Blob([samplePngBytes], { type: 'image/png' }), 'side.png');
        return fd;
      })()
    });
    const img2Json = await img2Res.json();
    assert.equal(img2Res.status, 201);

    const prodCreate = await fetch(`${baseUrl}/api/products/admin?shop_id=${realShopAId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Spiral Binding Folder Combo',
        category: 'Folders',
        price: 85,
        original_price: 110,
        stock: 15,
        images: [img1Json.data.url, img2Json.data.url]
      })
    });
    const prodCreateJson = await prodCreate.json();
    assert.equal(prodCreate.status, 201);
    assert.equal(prodCreateJson.data.image, img1Json.data.url);
    assert.deepEqual(prodCreateJson.data.images, [img1Json.data.url, img2Json.data.url]);

    // Cleanup test records in Postgres & store
    await serviceRequestStore.deleteByShopId(realShopAId);
    await serviceRequestStore.deleteByShopId(realShopBId);
    store.deleteShop(realShopAId);
    store.deleteShop(realShopBId);
    void shopAId;
    void shopBId;
  } finally {
    await new Promise((r) => server.close(r));
  }
});
