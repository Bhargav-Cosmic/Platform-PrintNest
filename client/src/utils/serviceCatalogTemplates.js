/**
 * Client-side Service Assistance Templates
 * Mirrors server/services/serviceCatalogTemplates.js so forms render tailored fields,
 * instructions, official government links (without government impersonation), and safe
 * validation rules (never collecting OTPs, passwords, or full Aadhaar numbers).
 */

export const CLIENT_SERVICE_TEMPLATES = {
  pan_new: {
    key: 'pan_new',
    badge: 'Shop-Assisted PAN Prep',
    disclaimer:
      'This shop prepares and assists with your PAN Form 49A request using your submitted details and documents. PrintNest & this shop are not a government portal.',
    officialLinks: [
      { label: 'Official Protean (NSDL) PAN Portal', url: 'https://www.onlineservices.nsdl.com/' },
      { label: 'Income Tax e-Filing Portal', url: 'https://www.incometax.gov.in/' }
    ],
    instructions: [
      'Provide applicant full name and date of birth matching your Aadhaar or Identity Proof.',
      'Upload Proof of Identity / Date of Birth (PDF or clear photo).',
      'The shop will review your documents and notify you when ready for counter review or e-Sign/OTP step.'
    ],
    fields: [
      { name: 'applicant_full_name', label: 'Applicant Full Name (as on ID)', type: 'text', required: true, maxLength: 100, placeholder: 'Full name matching Aadhaar/ID' },
      { name: 'father_or_guardian_name', label: "Father's / Parent Name", type: 'text', required: true, maxLength: 100, placeholder: 'Full name as on ID proof' },
      { name: 'date_of_birth', label: 'Date of Birth', type: 'date', required: true },
      { name: 'pan_category', label: 'Application Category', type: 'select', required: true, options: ['Individual (Indian Citizen)', 'Minor', 'Correction / Update Prep'] },
      { name: 'city_state', label: 'City & State', type: 'text', required: false, maxLength: 100, placeholder: 'e.g. Bengaluru, Karnataka' }
    ],
    documentRequirements: [
      { key: 'id_proof', label: 'Identity & Address Proof (Aadhaar / Voter ID / Passport PDF or Photo)', required: true },
      { key: 'applicant_photo', label: 'Passport Photo / Signature Scan (Optional)', required: false }
    ]
  },

  pan_reprint: {
    key: 'pan_reprint',
    badge: 'Shop-Assisted Reprint',
    disclaimer:
      'Your shop assists with PAN reprint request preparation or counter printing of your e-PAN. Official government verification happens only on Protean / Income Tax portals.',
    officialLinks: [
      { label: 'Official Protean PAN Reprint Portal', url: 'https://www.onlineservices.nsdl.com/' },
      { label: 'Income Tax e-Filing Portal', url: 'https://www.incometax.gov.in/' }
    ],
    instructions: [
      'Enter your 10-character PAN number and date of birth.',
      'Attach your existing PAN copy, acknowledgement slip, or ID proof.',
      'Never share OTPs or passwords here.'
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
    badge: 'Permitted Document & Form Assist',
    disclaimer:
      'Shops do not access UIDAI systems or collect Aadhaar OTPs. We prepare and format supporting address proofs, forms, and myAadhaar printouts for you.',
    officialLinks: [
      { label: 'Official UIDAI myAadhaar Portal', url: 'https://myaadhaar.uidai.gov.in/' }
    ],
    instructions: [
      'Privacy rule: Do NOT enter a full 12-digit Aadhaar number or OTP — provide only the last 4 digits if needed.',
      'Upload the supporting Address / POA document you want verified or formatted.',
      'You will complete any UIDAI OTP step yourself on the official myAadhaar portal or Seva Kendra.'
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
    badge: 'Shop-Assisted Form 6 Prep',
    disclaimer:
      'Your shop prepares Form 6 details and uploads formatted proofs on your behalf when requested. Approval is handled solely by ECI.',
    officialLinks: [
      { label: 'Official ECI Voters Portal', url: 'https://voters.eci.gov.in/' }
    ],
    instructions: [
      'Fill in applicant and parent/spouse details matching your supporting proofs.',
      'Attach Age Proof and Address Proof.'
    ],
    fields: [
      { name: 'applicant_full_name', label: 'Applicant Full Name', type: 'text', required: true, maxLength: 100, placeholder: 'Full name as on documents' },
      { name: 'relative_name', label: 'Parent / Spouse Name', type: 'text', required: true, maxLength: 100, placeholder: 'Name of parent or spouse' },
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
    badge: 'High-Gloss PVC Print',
    disclaimer:
      'Shop prints durable PVC cards directly from your uploaded official PDF or front/back image scan.',
    officialLinks: [],
    instructions: [
      'Upload the downloaded PDF or crisp front/back photos of the card.',
      'Never submit portal passwords online — handle locked PDFs directly at the counter if needed.'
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
    badge: 'Beneficiary Card Print',
    disclaimer:
      'Shop assists with checking beneficiary print readiness and high-gloss PVC / laminated printing from NHA portal PDFs.',
    officialLinks: [
      { label: 'Official NHA Beneficiary Portal', url: 'https://beneficiary.nha.gov.in/' }
    ],
    instructions: [
      'Provide beneficiary name and District / State.',
      'Upload Family / Ration Card or downloaded Golden Card PDF.'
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
    badge: 'Shop Counter Service',
    disclaimer:
      'Submit your service details and supporting files directly to this shop so the counter team can review and complete your request.',
    officialLinks: [],
    instructions: [
      'Provide specifications for this service and attach any files or photos needed.',
      'Track request progress under My Orders & Services.'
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

export function resolveClientServiceTemplate(service = {}) {
  const id = String(service.id || '').toLowerCase();
  const cat = String(service.category || '').toLowerCase();
  const name = String(service.name || '').toLowerCase();
  const combined = `${id} ${cat} ${name}`;

  if (service.template_key && CLIENT_SERVICE_TEMPLATES[service.template_key]) {
    return CLIENT_SERVICE_TEMPLATES[service.template_key];
  }
  if (/pvc/.test(combined)) return CLIENT_SERVICE_TEMPLATES.pvc_card;
  if (/reprint|e-pan|epan|duplicate pan/.test(combined)) return CLIENT_SERVICE_TEMPLATES.pan_reprint;
  if (/pan/.test(combined)) return CLIENT_SERVICE_TEMPLATES.pan_new;
  if (/aadhaar|aadhar/.test(combined)) return CLIENT_SERVICE_TEMPLATES.aadhaar_assist;
  if (/voter|epic|form\s*6/.test(combined)) return CLIENT_SERVICE_TEMPLATES.voter_id;
  if (/ayushman|golden|health|welfare/.test(combined)) return CLIENT_SERVICE_TEMPLATES.ayushman;
  return CLIENT_SERVICE_TEMPLATES.general_service;
}
