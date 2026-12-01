/**
 * Service Request Catalog Templates & Validation
 * Maps shop-offered assisted services (PAN assist, PAN reprint, Aadhaar assist,
 * Voter ID, PVC Card, Welfare Card, or custom shop services) to structured,
 * safe shop-assistance forms without impersonating government portals or
 * collecting forbidden credentials (OTPs, passwords, full Aadhaar numbers).
 */

export const ALLOWED_SERVICE_STATUSES = [
  'received',
  'under_review',
  'processing',
  'ready',
  'completed',
  'rejected',
  'cancelled'
];

export const FORBIDDEN_SENSITIVE_FIELD_RE = /\b(otp|one[\s_-]?time[\s_-]?password|password|passcode|pin|mpin|cvv|aadhaar[\s_-]?(?:full|number|no)|secret)\b/i;
const TWELVE_DIGIT_AADHAAR_RE = /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/;

export const SERVICE_TEMPLATES = {
  pan_new: {
    key: 'pan_new',
    badge: 'Shop-Assisted Application Prep',
    disclaimer:
      'Your shop prepares and guides your PAN Card Form 49A / NSDL/UTIITSL application with your consent. This is shop-counter assistance, not direct government filing.',
    officialLinks: [
      { label: 'Official Protean (NSDL) PAN Portal', url: 'https://www.onlineservices.nsdl.com/' },
      { label: 'Official Income Tax e-Filing Portal', url: 'https://www.incometax.gov.in/' }
    ],
    instructions: [
      'Provide applicant full name and date of birth matching your Aadhaar / Identity proof.',
      'Upload clear photo or PDF of Proof of Identity / Date of Birth and a passport-size photo.',
      'Visit the counter or confirm via phone if biometric/OTP verification is required on the official portal.'
    ],
    fields: [
      { name: 'applicant_full_name', label: 'Applicant Full Name (as on ID)', type: 'text', required: true, maxLength: 100, placeholder: 'Full name matching Aadhaar/ID' },
      { name: 'father_or_guardian_name', label: "Father's / Parent Name", type: 'text', required: true, maxLength: 100, placeholder: 'Full name as on ID proof' },
      { name: 'date_of_birth', label: 'Date of Birth', type: 'date', required: true },
      { name: 'pan_category', label: 'Application Category', type: 'select', required: true, options: ['Individual (Indian Citizen)', 'Minor', 'Correction / Update Prep'] },
      { name: 'city_state', label: 'City & State (for Address Line)', type: 'text', required: false, maxLength: 100, placeholder: 'e.g. Bengaluru, Karnataka' }
    ],
    documentRequirements: [
      { key: 'id_proof', label: 'Identity & Address Proof (Aadhaar / Voter ID / Passport PDF or Photo)', required: true },
      { key: 'applicant_photo', label: 'Passport Photo / Signature Scan (Optional)', required: false }
    ]
  },

  pan_reprint: {
    key: 'pan_reprint',
    badge: 'Shop-Assisted Reprint Request',
    disclaimer:
      'Your shop assists with PAN reprint request preparation or downloading e-PAN when authorized by you. Official government verification happens only on Protean / Income Tax portals.',
    officialLinks: [
      { label: 'Official Protean PAN Reprint Portal', url: 'https://www.onlineservices.nsdl.com/' },
      { label: 'Income Tax e-Filing Portal', url: 'https://www.incometax.gov.in/' }
    ],
    instructions: [
      'Enter your 10-character PAN number and date of birth accurately.',
      'Attach supporting PAN copy, acknowledgement, or ID proof for reprint verification.',
      'Never enter OTPs or passwords here — if OTP is required, you will verify directly at the shop/official portal.'
    ],
    fields: [
      { name: 'pan_number', label: '10-Character PAN Number', type: 'text', required: true, pattern: '^[A-Za-z]{5}[0-9]{4}[A-Za-z]$', maxLength: 10, placeholder: 'e.g. ABCDE1234F', transform: 'upper' },
      { name: 'cardholder_name', label: 'Name Printed on PAN Card', type: 'text', required: true, maxLength: 100, placeholder: 'Name as per PAN record' },
      { name: 'date_of_birth', label: 'Date of Birth', type: 'date', required: true },
      { name: 'reprint_format', label: 'Preferred Output', type: 'select', required: true, options: ['Digital e-PAN PDF + Print', 'Laminated Reprint', 'PVC Card Print'] }
    ],
    documentRequirements: [
      { key: 'pan_or_id_proof', label: 'Existing PAN Copy / Acknowledgement / ID Proof', required: true }
    ]
  },

  aadhaar_assist: {
    key: 'aadhaar_assist',
    badge: 'Permitted Document & Appointment Prep',
    disclaimer:
      'Shops cannot access UIDAI backend or submit Aadhaar OTPs. This service prepares your supporting address documents, prints forms, and assists with myAadhaar appointment booking.',
    officialLinks: [
      { label: 'Official UIDAI myAadhaar Portal', url: 'https://myaadhaar.uidai.gov.in/' }
    ],
    instructions: [
      'Do NOT enter your 12-digit Aadhaar number or OTP here — enter only the last 4 digits or reference ID.',
      'Upload the supporting Address/POA document (Utility Bill, Bank Passbook, Ration Card, etc.) you want formatted or verified for submission.',
      'Actual OTP authentication is done by you directly on myAadhaar or at an authorized Aadhaar Seva Kendra.'
    ],
    fields: [
      { name: 'applicant_full_name', label: 'Resident Full Name', type: 'text', required: true, maxLength: 100, placeholder: 'Name on supporting document' },
      { name: 'aadhaar_last4', label: 'Last 4 Digits of Aadhaar (Optional)', type: 'text', required: false, pattern: '^[0-9]{4}$', maxLength: 4, placeholder: 'Only last 4 digits (e.g. 4321)' },
      { name: 'assistance_scope', label: 'Assistance Needed', type: 'select', required: true, options: ['Address Update Document Prep', 'Appointment / Form Printout', 'Status Check & Reprint Printout'] },
      { name: 'supporting_poa_type', label: 'Supporting Address Document Type', type: 'select', required: true, options: ['Electricity / Water / Gas Bill', 'Bank Passbook / Statement', 'Passport / Voter ID', 'Rent Agreement / Gazetted Cert'] }
    ],
    documentRequirements: [
      { key: 'address_proof', label: 'Supporting Address / Proof Document (PDF or Image)', required: true }
    ]
  },

  voter_id: {
    key: 'voter_id',
    badge: 'Shop-Assisted Form 6 / EPIC Prep',
    disclaimer:
      'Your shop assists with Form 6 preparation, photo formatting, and portal submission guidance. Official approval is handled solely by ECI.',
    officialLinks: [
      { label: 'Official ECI Voters Portal', url: 'https://voters.eci.gov.in/' }
    ],
    instructions: [
      'Provide applicant details matching your Age Proof and Address Proof.',
      'Upload Age/Birth Proof and Address Proof.'
    ],
    fields: [
      { name: 'applicant_full_name', label: 'Applicant Full Name', type: 'text', required: true, maxLength: 100, placeholder: 'Full name as on documents' },
      { name: 'relative_name', label: "Parent / Spouse Name", type: 'text', required: true, maxLength: 100, placeholder: 'Name of parent or spouse' },
      { name: 'date_of_birth', label: 'Date of Birth', type: 'date', required: true },
      { name: 'constituency_or_area', label: 'Assembly Constituency / Locality', type: 'text', required: true, maxLength: 120, placeholder: 'Locality / Pin code' }
    ],
    documentRequirements: [
      { key: 'age_and_address_proof', label: 'Age & Address Proof (PDF or Image)', required: true },
      { key: 'passport_photo', label: 'Passport Size Photograph', required: false }
    ]
  },

  pvc_card: {
    key: 'pvc_card',
    badge: 'High-Gloss PVC Card Print',
    disclaimer:
      'Shop prints high-gloss waterproof PVC cards strictly from customer-provided authorized PDFs or card scans.',
    officialLinks: [],
    instructions: [
      'Upload the official downloaded PDF or clear front + back image of the card you want printed on PVC.',
      'If your PDF is password-protected when downloaded from a portal, specify any print-only note at the counter — never enter portal passwords here.'
    ],
    fields: [
      { name: 'card_holder_name', label: 'Name on Card', type: 'text', required: true, maxLength: 100, placeholder: 'Cardholder name' },
      { name: 'card_type', label: 'Card Type', type: 'select', required: true, options: ['Aadhaar PVC Print', 'PAN PVC Print', 'Voter / Driving / ID PVC Print', 'Custom Employee / Student ID'] },
      { name: 'card_copies', label: 'Number of Cards', type: 'number', required: true, min: 1, max: 20, defaultValue: 1 },
      { name: 'finish_preference', label: 'Finish', type: 'select', required: false, options: ['Glossy PVC', 'Matte PVC'] }
    ],
    documentRequirements: [
      { key: 'card_file', label: 'Card PDF or Front/Back Scan', required: true }
    ]
  },

  ayushman: {
    key: 'ayushman',
    badge: 'Shop-Assisted Beneficiary Print',
    disclaimer:
      'Shop helps check PM-JAY/Ayushman beneficiary print formatting and PVC/lamination printing using official NHA portal downloads.',
    officialLinks: [
      { label: 'Official NHA Beneficiary Portal', url: 'https://beneficiary.nha.gov.in/' }
    ],
    instructions: [
      'Provide Beneficiary Name and District/State.',
      'Upload Ration Card / Family ID / Downloaded Golden Card PDF.'
    ],
    fields: [
      { name: 'beneficiary_name', label: 'Beneficiary Full Name', type: 'text', required: true, maxLength: 100, placeholder: 'Full name as on ration/family ID' },
      { name: 'district_state', label: 'District & State', type: 'text', required: true, maxLength: 120, placeholder: 'e.g. Bengaluru Urban, Karnataka' },
      { name: 'print_format', label: 'Output Format', type: 'select', required: true, options: ['PVC Card', 'Laminated A4 Print', 'PDF Only'] }
    ],
    documentRequirements: [
      { key: 'family_or_card_doc', label: 'Family / Ration Card / Beneficiary Document', required: true }
    ]
  },

  general_service: {
    key: 'general_service',
    badge: 'Counter Service Request',
    disclaimer:
      'Submit your details and files directly to this shop so the counter team can prepare and complete your request.',
    officialLinks: [],
    instructions: [
      'Describe what you need and upload any documents/files for this service.',
      'The shop will review your files and update your request status.'
    ],
    fields: [
      { name: 'applicant_full_name', label: 'Name for Document / Service', type: 'text', required: true, maxLength: 100, placeholder: 'Full name' },
      { name: 'service_details', label: 'Service Specifications / Requirements', type: 'textarea', required: true, maxLength: 600, placeholder: 'Describe size, finishing, binding, or details needed' },
      { name: 'preferred_pickup', label: 'Preferred Collection Time', type: 'select', required: false, options: ['As soon as ready', 'Today evening', 'Tomorrow morning'] }
    ],
    documentRequirements: [
      { key: 'supporting_file', label: 'Supporting File / Photo (Optional)', required: false }
    ]
  }
};

export function resolveTemplateKeyForService(service = {}) {
  const id = String(service.id || '').toLowerCase();
  const cat = String(service.category || '').toLowerCase();
  const name = String(service.name || '').toLowerCase();
  const combined = `${id} ${cat} ${name}`;

  if (service.template_key && SERVICE_TEMPLATES[service.template_key]) {
    return service.template_key;
  }
  if (/pvc/.test(combined)) return 'pvc_card';
  if (/reprint|e-pan|epan|duplicate pan/.test(combined)) return 'pan_reprint';
  if (/pan/.test(combined)) return 'pan_new';
  if (/aadhaar|aadhar/.test(combined)) return 'aadhaar_assist';
  if (/voter|epic|form\s*6/.test(combined)) return 'voter_id';
  if (/ayushman|golden|health|welfare/.test(combined)) return 'ayushman';
  return 'general_service';
}

export function getServiceTemplate(service = {}) {
  const key = resolveTemplateKeyForService(service);
  const template = SERVICE_TEMPLATES[key] || SERVICE_TEMPLATES.general_service;
  return {
    ...template,
    fields: Array.isArray(service.custom_fields) && service.custom_fields.length > 0
      ? service.custom_fields
      : template.fields
  };
}

export function validateServiceRequestSubmission({
  service,
  customerName,
  customerPhone,
  customerEmail = '',
  formData = {},
  uploadedDocuments = []
}) {
  const cleanName = String(customerName || '').trim();
  if (cleanName.length < 2 || cleanName.length > 100) {
    return { valid: false, error: 'Customer full name must be between 2 and 100 characters.' };
  }

  const digits = String(customerPhone || '').replace(/[^0-9]/g, '');
  if (digits.length < 10 || digits.length > 13) {
    return { valid: false, error: 'Please provide a valid 10-digit mobile contact number.' };
  }

  const cleanEmail = String(customerEmail || '').trim();
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { valid: false, error: 'Please provide a valid email address.' };
  }

  if (!formData || typeof formData !== 'object' || Array.isArray(formData)) {
    return { valid: false, error: 'Service form details are required.' };
  }

  // Block sensitive fields (OTP, password, full Aadhaar number) at server boundary
  for (const [k, rawVal] of Object.entries(formData)) {
    if (FORBIDDEN_SENSITIVE_FIELD_RE.test(k)) {
      return { valid: false, error: `Field "${k}" is not permitted. Never submit OTPs, passwords, or full Aadhaar numbers.` };
    }
    const strVal = String(rawVal ?? '').trim();
    if (TWELVE_DIGIT_AADHAAR_RE.test(strVal)) {
      return { valid: false, error: 'For your privacy, do not enter a full 12-digit Aadhaar number in text fields (use only the last 4 digits if needed).' };
    }
  }

  const template = getServiceTemplate(service);
  const normalizedFormData = {};

  for (const field of template.fields) {
    let val = formData[field.name];
    if (field.type === 'number') {
      const n = Number(val ?? field.defaultValue ?? 1);
      if (field.required && (!Number.isFinite(n) || n < (field.min ?? 1) || n > (field.max ?? 100))) {
        return { valid: false, error: `${field.label} must be between ${field.min ?? 1} and ${field.max ?? 100}.` };
      }
      normalizedFormData[field.name] = n;
      continue;
    }

    let strVal = String(val ?? '').trim();
    if (field.transform === 'upper') strVal = strVal.toUpperCase();

    if (field.required && !strVal) {
      return { valid: false, error: `${field.label} is required.` };
    }
    if (strVal && field.maxLength && strVal.length > field.maxLength) {
      return { valid: false, error: `${field.label} cannot exceed ${field.maxLength} characters.` };
    }
    if (strVal && field.pattern && !(new RegExp(field.pattern)).test(strVal)) {
      return { valid: false, error: `${field.label} format is invalid.` };
    }
    if (strVal && field.type === 'select' && Array.isArray(field.options) && !field.options.includes(strVal)) {
      return { valid: false, error: `Selected option for ${field.label} is invalid.` };
    }
    if (strVal) {
      normalizedFormData[field.name] = strVal;
    }
  }

  const docs = Array.isArray(uploadedDocuments) ? uploadedDocuments : [];
  const requiredDocs = (template.documentRequirements || []).filter((d) => d.required);
  if (requiredDocs.length > 0 && docs.length === 0) {
    return { valid: false, error: `Please upload required supporting document (${requiredDocs[0].label}).` };
  }

  return {
    valid: true,
    templateKey: template.key,
    customerName: cleanName,
    customerPhone: digits.slice(-10),
    customerEmail: cleanEmail,
    formData: normalizedFormData
  };
}
