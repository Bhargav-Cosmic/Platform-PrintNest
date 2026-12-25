export const FAQ_CATEGORIES = [
  { id: 'all', label: 'All Questions', count: 100 },
  { id: 'general', label: 'Getting Started', count: 10 },
  { id: 'ordering', label: 'Customer Experience', count: 10 },
  { id: 'formats', label: 'Formats & Uploads', count: 10 },
  { id: 'settings', label: 'Print Options & N-Up', count: 10 },
  { id: 'pricing', label: 'Pricing & Surcharges', count: 10 },
  { id: 'payments', label: 'Cash & UPI Payments', count: 10 },
  { id: 'agent', label: 'Desktop Print Agent', count: 10 },
  { id: 'hardware', label: 'Printers & Hardware', count: 10 },
  { id: 'security', label: 'Privacy & File Cleanup', count: 10 },
  { id: 'merchant', label: 'Shop Owner Dashboard', count: 10 },
];

export const ALL_FAQS = [
  // ── CATEGORY 1: GETTING STARTED (1-10) ──
  {
    category: 'general',
    q: 'What is PrinttMe and how does it replace traditional xerox counter queues?',
    a: 'PrinttMe is a modern cloud printing SaaS built for campus photocopy centers, internet cafes, and commercial print shops. Customers scan a shop counter QR code on their smartphone, upload their documents directly in mobile Safari or Chrome, customize print settings with live page previews, and receive an instant itemized bill. The shop’s connected Windows printer spools the job automatically with zero WhatsApp sharing or USB pendrive handling.'
  },
  {
    category: 'general',
    q: 'Do customers need to download any Android or iOS app from app stores?',
    a: 'No app download is needed. PrinttMe runs entirely inside the smartphone’s native web browser. Customers simply point their phone camera at the counter QR poster, which opens the shop portal immediately.'
  },
  {
    category: 'general',
    q: 'How does PrinttMe keep files private and also support WhatsApp document uploads?',
    a: 'PrinttMe never requires sharing files with a shopkeeper\u2019s personal phone. Customers can either upload directly in their mobile browser OR use PrinttMe\u2019s centralized WhatsApp Document Upload tab (on Growth and Professional plans): tapping Open WhatsApp sends a shop tag, you attach your PDF, Office, or image files, and our bot replies with a private link that redirects straight back to that exact shop\u2019s Print Settings. All uploaded files are encrypted and automatically deleted 30 minutes after printing.'
  },
  {
    category: 'general',
    q: 'Can customers place print orders from home or their hostel room before arriving?',
    a: 'Yes. Customers can visit the shop’s unique URL (e.g., printtme.in/shop/smart-printing) on their phone or laptop, upload documents, select options, and submit the order. When they walk up to the counter, their printed sheets are ready for pickup.'
  },
  {
    category: 'general',
    q: 'What is the 6-digit order collection number given to customers?',
    a: 'Every submitted order generates a unique short alphanumeric identifier and an order number (e.g., ORD-7821). The customer simply quotes this code or shows their digital receipt screen at the counter to claim their order.'
  },
  {
    category: 'general',
    q: 'How long does a customer typically spend at the shop counter with PrinttMe?',
    a: 'Under 15 seconds. Instead of waiting 10 minutes for an operator to download files from WhatsApp, locate fonts, and adjust margins, the customer just pays cash or verifies their UPI transaction, takes their printed pages, and leaves.'
  },
  {
    category: 'general',
    q: 'Can multiple customers submit print jobs to the same shop simultaneously?',
    a: 'Yes. PrinttMe utilizes high-concurrency Node.js event architecture and Supabase PostgreSQL. Dozens of students can upload documents and configure print jobs at the exact same moment without causing system bottlenecks.'
  },
  {
    category: 'general',
    q: 'Is PrinttMe available in all cities and local campus photocopy centers?',
    a: 'PrinttMe is a self-serve platform. Any photocopy or digital printing shop anywhere in India or globally can sign up in 30 seconds and activate their shop portal immediately.'
  },
  {
    category: 'general',
    q: 'Can customers track the live status of their printing order?',
    a: 'Yes. The digital order status page updates in real-time over WebSockets as the document moves from "Uploaded" to "Spooling", "Printing", and "Ready for Pickup".'
  },
  {
    category: 'general',
    q: 'Do customers need to create an account to print, or can they print as a guest?',
    a: 'Guest checkout is fully supported. Customers can upload and print immediately with just their name and mobile number. Creating a free customer account allows them to track past order receipts and save preferences.'
  },

  // ── CATEGORY 2: CUSTOMER EXPERIENCE (11-20) ──
  {
    category: 'ordering',
    q: 'How does the document upload progress indicator work on mobile networks?',
    a: 'PrinttMe provides a real-time progress bar with chunked streaming. If you are uploading a 50 MB textbook chapter over mobile data (4G/5G), you get live percentage feedback and instant verification once the server receives the payload.'
  },
  {
    category: 'ordering',
    q: 'Can I upload multiple files with different print specifications in a single order?',
    a: 'Yes. You can upload up to 20 files per order. For example, you can set File 1 to Color Double-Sided, File 2 to B&W Single-Sided with 2-Up imposition, and File 3 to Spiral Binding in the same checkout cart.'
  },
  {
    category: 'ordering',
    q: 'What happens if my phone battery dies or my browser tab closes after submitting?',
    a: 'Your order is securely stored on the server and linked to your phone number. You can reopen the shop portal and tap "Track Order" or enter your phone number to restore your live receipt and pickup code immediately.'
  },
  {
    category: 'ordering',
    q: 'Can I reorder past prints from my customer account without re-uploading?',
    a: 'For security and data privacy, print files are automatically deleted after 30 minutes. If you reorder within that retention window, you can print instantly; after expiry, you simply re-select the file from your phone storage.'
  },
  {
    category: 'ordering',
    q: 'How do I download an official GST tax invoice or transaction receipt?',
    a: 'After completing an order, tap "View Detailed Receipt". You will find a full itemized tax breakdown including paper cost, finishing surcharges, discounts, and timestamp, with a 1-click "Download PDF Receipt" button.'
  },
  {
    category: 'ordering',
    q: 'What if I made a mistake in my print settings before the operator prints the job?',
    a: 'If your order is set to "Pay Cash at Counter", you can notify the shop merchant or edit your settings before the print spooler completes the job. Merchants can cancel or reprint jobs directly from their console.'
  },
  {
    category: 'ordering',
    q: 'Can I see an exact page-by-page visual preview before paying?',
    a: 'Yes. PrinttMe includes an interactive sheet preview that displays the actual layout, orientation, color mode, and N-up multi-page grid as it will physically appear on paper.'
  },
  {
    category: 'ordering',
    q: 'Can college faculty or corporate offices place bulk departmental print orders?',
    a: 'Yes. Faculty and corporate users can upload large batches of examination papers, syllabi, or employee handbooks with volume discounts applied automatically based on the shop’s pricing matrix.'
  },
  {
    category: 'ordering',
    q: 'Does PrinttMe notify customers via SMS or browser alerts when prints are ready?',
    a: 'The order status screen plays an audio chime and displays a vibrant green "Ready for Pickup" badge the second the Windows print agent signals job completion.'
  },
  {
    category: 'ordering',
    q: 'Is there a limit on the number of pages I can print in a single submission?',
    a: 'Shops can configure their own copy and page limits, but standard configurations accommodate documents from 1 page to over 1,500 pages with automated split processing.'
  },

  // ── CATEGORY 3: FORMATS & UPLOADS (21-30) ──
  {
    category: 'formats',
    q: 'Which document file extensions are supported by PrinttMe?',
    a: 'PrinttMe natively supports Adobe PDF (.pdf), Microsoft Word (.doc, .docx, .dot, .dotx, .docm), Microsoft PowerPoint (.ppt, .pptx, .pot, .pps), Microsoft Excel (.xls, .xlsx, .xlsm, .csv), OpenOffice (.odt, .ods, .odp), Rich Text (.rtf), Plain Text (.txt), and High-Res Images (.jpg, .jpeg, .png, .webp).'
  },
  {
    category: 'formats',
    q: 'How does PrinttMe convert Word, PowerPoint, and Excel files into printable format?',
    a: 'The PrinttMe server incorporates an automated headless document conversion engine backed by LibreOffice and pure ECMAScript XML parsing. Uploaded office documents are converted to vector-accurate PDFs while preserving fonts, tables, margins, and page layouts.'
  },
  {
    category: 'formats',
    q: 'What is the maximum upload file size allowed per document?',
    a: 'Up to 500 MB per file, permitting high-resolution architectural blueprints, scanned medical archives, and large multi-chapter dissertations.'
  },
  {
    category: 'formats',
    q: 'How does PrinttMe calculate the exact printable page count of uploaded files?',
    a: 'For PDFs, PrinttMe reads the internal cross-reference dictionary and page tree structure. For converted office formats, it evaluates rendered sheets to guarantee the customer is billed for the exact number of pages.'
  },
  {
    category: 'formats',
    q: 'Are uploaded files scanned for viruses, malware, or malicious macros?',
    a: 'Yes. Every uploaded payload undergoes an integrity inspection and anti-malware verification. Corrupted files or documents with malicious executable payloads are quarantined instantly and safely rejected.'
  },
  {
    category: 'formats',
    q: 'Can I upload photos, ID card scans, and screenshots directly from my mobile gallery?',
    a: 'Yes. Standard image files (.jpg, .jpeg, .png, .webp) are automatically normalized to standard A4 printable sheets with automatic aspect ratio preservation and no stretching.'
  },
  {
    category: 'formats',
    q: 'Can I print password-protected PDF files?',
    a: 'If a PDF has an open password, you will be prompted to unlock it during the preview phase so the print engine can parse and spool the contents.'
  },
  {
    category: 'formats',
    q: 'What happens if a PowerPoint presentation has an unconventional slide dimension?',
    a: 'The conversion engine automatically fits 16:9 widescreen or 4:3 standard slides cleanly onto standard A4 paper with balanced margins to avoid clipping.'
  },
  {
    category: 'formats',
    q: 'Does PrinttMe support CAD drawings or vector graphics (DWG/DXF/SVG)?',
    a: 'We recommend saving CAD drawings as vector PDFs prior to upload. Vector PDFs print with pristine micro-millimeter precision on all laser printers and plotters.'
  },
  {
    category: 'formats',
    q: 'What should I do if a Word document uses non-standard custom downloaded fonts?',
    a: 'To guarantee 100% typographic fidelity across all machines, we recommend saving your Word document as a PDF with embedded fonts before uploading.'
  },

  // ── CATEGORY 4: PRINT OPTIONS & N-UP (31-40) ──
  {
    category: 'settings',
    q: 'What is Duplex printing and how does PrinttMe bill for it?',
    a: 'Duplex printing prints on both sides of a physical sheet of paper. PrinttMe accurately divides total pages by 2 to determine physical sheet count, applying the shop’s discounted back-to-back rate.'
  },
  {
    category: 'settings',
    q: 'What is N-up printing and which multi-page grid options are available?',
    a: 'N-up printing arranges multiple document pages onto a single sheet of paper to save paper and money. PrinttMe supports 1-Up (Standard), 2-Up (Side-by-side), 4-Up (2x2 Grid), 6-Up, 8-Up, 9-Up, and 16-Up configurations.'
  },
  {
    category: 'settings',
    q: 'How does N-up combined with Duplex save money for students?',
    a: 'Printing a 100-page lecture slide deck with 4-Up Duplex fits 4 slides per side, or 8 slides per physical sheet. A 100-page document requires only 13 physical sheets, cutting printing costs by up to 75%!'
  },
  {
    category: 'settings',
    q: 'Can I print only specific pages (e.g., pages 5-12, 18, 25-30)?',
    a: 'Yes. The custom page range selector lets you enter standard page ranges like "1-5, 8, 11-14". PrinttMe validates boundaries against the document’s total page count and bills only for the selected pages.'
  },
  {
    category: 'settings',
    q: 'Can I print in pure Monochrome (Black & White) even if my document has color graphics?',
    a: 'Yes. Selecting "Black & White (Monochrome)" signals the spooler to render pages in high-contrast greyscale, billed at standard xerox rates without color surcharges.'
  },
  {
    category: 'settings',
    q: 'Which standard paper sizes are supported by PrinttMe?',
    a: 'Standard A4 (210 x 297 mm), Legal (8.5 x 14 in), Letter (8.5 x 11 in), and A3 Ledger (297 x 420 mm), depending on the paper trays configured on the shop’s printer.'
  },
  {
    category: 'settings',
    q: 'What finishing and post-press options can I add to my print order?',
    a: 'Customers can add Corner Stapling, Heavy-Duty Center Saddle Stapling, Transparent Spiral Soft Binding, Thermal Tape Binding, Hardcover Project Thesis Binding, and Waterproof Gloss Lamination.'
  },
  {
    category: 'settings',
    q: 'How does page scaling (Fit to Printable Area vs 100% Actual Size) work?',
    a: 'PrinttMe defaults to "Fit to Printable Margin" to ensure headers, footers, and page numbers are never clipped by the printer’s physical mechanical paper rollers.'
  },
  {
    category: 'settings',
    q: 'Can I select Landscape orientation for spreadsheets or certificates?',
    a: 'Yes. You can select "Auto (Portrait)", "Force Landscape", or "Force Portrait". Auto orientation intelligently detects orientation page by page.'
  },
  {
    category: 'settings',
    q: 'How do multiple copies work with finishing options?',
    a: 'If you order 3 copies of a 50-page document with spiral binding, PrinttMe calculates 3 separate bound booklets with collated output and itemized finishing charges.'
  },

  // ── CATEGORY 5: PRICING & SURCHARGES (41-50) ──
  {
    category: 'pricing',
    q: 'How does PrinttMe calculate the total order quote?',
    a: 'Pricing is authoritative and calculated entirely on the server based on the shop’s exact pricing matrix: (Physical Sheets x Rate per Sheet) + Finishing Surcharges + Custom Margin/Scaling Fees - Volume Discounts.'
  },
  {
    category: 'pricing',
    q: 'Can a customer tamper with or alter prices from the browser console?',
    a: 'No. All pricing calculations occur server-side. The server validates paper rates, copy multipliers, and surcharges against PostgreSQL data before generating the bill.'
  },
  {
    category: 'pricing',
    q: 'How do volume tier discounts work for bulk printing?',
    a: 'Shops can configure automatic tiered discounts (e.g., 5% off over 50 pages, 10% off over 200 pages, 15% off over 500 pages). Discounts apply instantly on the customer bill.'
  },
  {
    category: 'pricing',
    q: 'What is the minimum order charge policy in PrinttMe?',
    a: 'Shops can customize their minimum order threshold. By default, PrinttMe sets the minimum order to ₹0.00 so customers are billed fairly even for a single ₹2 xerox sheet.'
  },
  {
    category: 'pricing',
    q: 'Are there separate rates for single-sided vs double-sided printing?',
    a: 'Yes. For example, a shop might charge ₹2.00 per single-sided A4 page and ₹3.00 for a double-sided sheet (₹1.50 per page side).'
  },
  {
    category: 'pricing',
    q: 'How much does color laser printing typically cost on PrinttMe?',
    a: 'Color rates are set by individual shops, typically ranging from ₹8.00 to ₹15.00 per page for standard document color and ₹20.00 to ₹35.00 for glossy photo paper.'
  },
  {
    category: 'pricing',
    q: 'Are binding and lamination charges itemized separately on the customer receipt?',
    a: 'Yes. The digital bill displays individual line items for printing, binding, stapling, and lamination, ensuring 100% transparency.'
  },
  {
    category: 'pricing',
    q: 'Can a shop owner change their rates at any time?',
    a: 'Yes. In the Merchant Admin under "Pricing & Rates", shop owners can modify per-page costs, binding fees, and discounts in real-time with changes applying immediately.'
  },
  {
    category: 'pricing',
    q: 'Does PrinttMe take a commission from the customer’s print charges?',
    a: 'No. PrinttMe operates as a fixed subscription SaaS for print shops. 100% of the customer’s print revenue belongs to the shop owner.'
  },
  {
    category: 'pricing',
    q: 'Can shops offer promotional discount coupon codes to college students?',
    a: 'Yes. Shops can create custom promotional codes with percentage discounts or fixed deductions for student events and exam seasons.'
  },

  // ── CATEGORY 6: CASH & UPI PAYMENTS (51-60) ──
  {
    category: 'payments',
    q: 'How does "Pay Cash at Shop Counter" work?',
    a: 'When a customer selects "Pay Cash at Counter", the order status is set to "pay_at_counter" and the print job is queued. The customer pays cash to the shop attendant upon collecting their physical prints.'
  },
  {
    category: 'payments',
    q: 'How does UPI QR payment work at the shop counter?',
    a: 'The bill page displays the shop owner’s authentic UPI ID and dynamic QR code. Customers scan the QR using GPay, PhonePe, Paytm, or BHIM, complete the payment, and enter their UPI Reference / UTR number.'
  },
  {
    category: 'payments',
    q: 'Can the shop attendant verify UPI payments on their merchant dashboard?',
    a: 'Yes. The merchant dashboard highlights incoming UPI orders with customer name, order ID, exact amount, and UTR number, allowing the operator to confirm receipt with one click.'
  },
  {
    category: 'payments',
    q: 'What happens if a customer chooses "Pay Cash" but fails to collect their prints?',
    a: 'Shops can configure the Desktop Print Agent to "Manual Operator Approval" for cash orders. The job only prints after the operator presses "Approve & Print" at the counter.'
  },
  {
    category: 'payments',
    q: 'Can customers get a digital payment receipt for business expense reimbursement?',
    a: 'Yes. Every completed transaction provides an official digital tax receipt with transaction ID, payment method, date/time, and shop details suitable for corporate expense claims.'
  },
  {
    category: 'payments',
    q: 'Does PrinttMe support online credit card, debit card, or net banking payments?',
    a: 'Yes. Enterprise shops can integrate standard payment gateways (Razorpay, Cashfree, or Stripe) for automated prepaid order settlement.'
  },
  {
    category: 'payments',
    q: 'Is my UPI payment information or bank account number stored on PrinttMe?',
    a: 'No. PrinttMe does not process bank credentials directly. UPI transactions take place securely inside your bank’s official UPI application.'
  },
  {
    category: 'payments',
    q: 'Can a customer cancel an order and get a refund if the printer jams?',
    a: 'If a printer error occurs, the operator can reprint the document at zero extra charge or mark the order cancelled in their console to initiate a refund.'
  },
  {
    category: 'payments',
    q: 'How do daily counter cash collections reconcile with total daily sales?',
    a: 'The Merchant Dashboard maintains separate tally columns for "Settled Digital Revenue" and "Counter Cash Collected", providing a clean day-end reconciliation report.'
  },
  {
    category: 'payments',
    q: 'Can a shop owner display their custom UPI merchant QR code image?',
    a: 'Yes. In Admin Settings > Payment Methods, shop owners can upload their custom PhonePe, Google Pay, or Paytm merchant QR poster.'
  },

  // ── CATEGORY 7: DESKTOP PRINT AGENT (61-70) ──
  {
    category: 'agent',
    q: 'What is the PrinttMe Desktop Agent and why is it needed?',
    a: 'The Desktop Agent is a lightweight native Windows background application running on the shop’s computer. It bridges the cloud server with local USB/network printers via the Windows Print Spooler API (winspool.drv and System.Printing).'
  },
  {
    category: 'agent',
    q: 'How do I pair the Desktop Agent with my PrinttMe shop account?',
    a: 'Generate a 6-digit pairing code in the Merchant Dashboard under "Hardware Setup". Launch the Desktop Agent, enter the code, and tap "Pair Shop". The agent securely exchanges credentials via DPAPI-encrypted token.'
  },
  {
    category: 'agent',
    q: 'How long does a 6-digit agent pairing code remain valid?',
    a: 'Pairing codes expire automatically after 10 minutes and can only be used once. Generating a new pairing code immediately invalidates any prior code.'
  },
  {
    category: 'agent',
    q: 'Does the Desktop Agent need to be kept open in a browser tab?',
    a: 'No. The agent runs silently as a background Windows service and is completely controlled from your PrinttMe Merchant Admin dashboard.'
  },
  {
    category: 'agent',
    q: 'What is the difference between "Automatic Print" and "Manual Approval" mode?',
    a: 'In Automatic Print mode, paid incoming jobs are sent directly to the printer with zero operator clicks. In Manual Approval mode, jobs appear in a local queue and wait for the operator to click "Print".'
  },
  {
    category: 'agent',
    q: 'How often does the Desktop Agent send heartbeat telemetry to the cloud?',
    a: 'Every 30 seconds. The agent reports printer readiness, paper status, queue length, and ink levels. If no heartbeat is received for 45 seconds, the shop status transitions to "Offline".'
  },
  {
    category: 'agent',
    q: 'Can I test my printer connection directly from the agent interface?',
    a: 'Yes. Merchant Admin includes a "Test Print" button next to each detected printer plus a live Diagnostics & Console tab to spool a diagnostic test sheet.'
  },
  {
    category: 'agent',
    q: 'What happens to print jobs if the shop internet connection drops momentarily?',
    a: 'The Desktop Agent features an offline SQLite queue. If the internet disconnects, queued jobs continue printing, and connection logs sync back to the cloud as soon as connectivity resumes.'
  },
  {
    category: 'agent',
    q: 'Is the Desktop Agent CPU and RAM intensive?',
    a: 'No. The agent consumes less than 40 MB of RAM and negligible CPU cycles, ensuring that counter computers running point-of-sale software remain fast and responsive.'
  },
  {
    category: 'agent',
    q: 'Can I install the Desktop Agent on multiple computers in the same shop?',
    a: 'Yes. Multi-counter shops can pair agents on multiple counter PCs, routing monochrome jobs to one printer and color jobs to another.'
  },

  // ── CATEGORY 8: PRINTERS & HARDWARE (71-80) ──
  {
    category: 'hardware',
    q: 'Which printer brands are compatible with PrinttMe?',
    a: 'PrinttMe is compatible with 100% of printers that work with Windows. This includes Canon, HP, Xerox, Epson, Brother, Ricoh, Konica Minolta, Kyocera, Sharp, and Toshiba.'
  },
  {
    category: 'hardware',
    q: 'Does PrinttMe work with commercial heavy-duty Xerox digital copiers?',
    a: 'Yes. The agent interfaces directly with high-volume production machines (e.g., Xerox WorkCentre/VersaLink, Canon imageRUNNER, Konica Minolta bizhub) via their standard Windows drivers.'
  },
  {
    category: 'hardware',
    q: 'Can printers be connected via USB cable or do they require Wi-Fi/LAN?',
    a: 'Both! Any printer connected via USB, Ethernet LAN cable, or Wi-Fi network and recognized by the Windows Devices & Printers control panel is supported.'
  },
  {
    category: 'hardware',
    q: 'How does PrinttMe discover connected printers automatically?',
    a: 'The Desktop Agent queries Windows System.Printing and WMI spooler services to detect all installed printers, identifying device names, driver versions, color capability, and duplex support.'
  },
  {
    category: 'hardware',
    q: 'Can I configure automatic routing (Monochrome to Printer A, Color to Printer B)?',
    a: 'Yes. In the Merchant Dashboard under "Printer Setup", you can assign specific printers for Black & White documents and separate printers for Color jobs.'
  },
  {
    category: 'hardware',
    q: 'What happens if a printer runs out of paper or encounters a paper jam?',
    a: 'The Windows spooler reports the error condition back to the agent, which displays a warning on the dashboard and alerts the operator to clear the jam and resume printing.'
  },
  {
    category: 'hardware',
    q: 'Can PrinttMe print onto different paper sizes (A4, A3, Legal) from multiple trays?',
    a: 'Yes. The agent passes paper tray configuration flags to the Windows driver so the printer feeds from the correct tray automatically.'
  },
  {
    category: 'hardware',
    q: 'Does PrinttMe support thermal receipt printers for printing counter tokens?',
    a: 'Yes. 58mm and 80mm thermal receipt printers (ESC/POS) can be configured to print customer order tokens and counter claim chits.'
  },
  {
    category: 'hardware',
    q: 'What if a printer goes offline or is turned off by mistake?',
    a: 'The agent flags the device as "Offline" and routes subsequent jobs to a secondary backup printer if configured, or holds jobs safely in the queue.'
  },
  {
    category: 'hardware',
    q: 'Do I need special proprietary print drivers to use PrinttMe?',
    a: 'No. PrinttMe uses the official manufacturer drivers (PCL6, PostScript, or XPS) already installed on your Windows PC.'
  },

  // ── CATEGORY 9: PRIVACY & FILE CLEANUP (81-90) ──
  {
    category: 'security',
    q: 'What happens to my uploaded documents after printing is complete?',
    a: 'Documents are permanently deleted 30 minutes after printing. PrinttMe utilizes an automated file cleanup scheduler that removes physical files and clears storage references.'
  },
  {
    category: 'security',
    q: 'Can shop staff, other customers, or search engines view my private files?',
    a: 'No. File URLs are private and never exposed publicly. Documents are stored in secure private vaults accessible only via short-lived, single-use signed authorization tokens.'
  },
  {
    category: 'security',
    q: 'What happens to abandoned uploads where the customer never completed checkout?',
    a: 'Any uploaded document where the order was not finalized is automatically purged from temporary storage after 30 minutes.'
  },
  {
    category: 'security',
    q: 'Is customer data isolated between different print shops?',
    a: 'Yes. PrinttMe enforces multi-tenant row-level security (RLS) in PostgreSQL. Shop A administrators have zero visibility into Shop B’s customers, files, or orders.'
  },
  {
    category: 'security',
    q: 'Are customer passwords and payment secrets stored in plaintext?',
    a: 'Never. Passwords are encrypted using salted bcrypt hashes, and desktop agent tokens are protected via Windows DPAPI hardware-backed encryption.'
  },
  {
    category: 'security',
    q: 'Is data transmitted over encrypted connections (HTTPS / SSL)?',
    a: 'Yes. 100% of data transmission between customer smartphones, cloud servers, and desktop print agents is secured via TLS/SSL 256-bit encryption.'
  },
  {
    category: 'security',
    q: 'Does PrinttMe comply with data protection and privacy standards?',
    a: 'Yes. We strictly adhere to data minimization principles: we retain zero document contents post-printing and collect only the minimum data required to facilitate order fulfillment.'
  },
  {
    category: 'security',
    q: 'Can a customer request immediate deletion of their print file upon collecting prints?',
    a: 'Yes. Customers can tap "Delete File Now" on their digital receipt, or the operator can press "Purge Document" to wipe the file immediately.'
  },
  {
    category: 'security',
    q: 'Are files stored on public cloud storage buckets (like public S3 or Firebase)?',
    a: 'No. Storage buckets are strictly private with public access blocked. Files are downloaded only through authenticated backend streaming.'
  },
  {
    category: 'security',
    q: 'How does PrinttMe protect against malware or rogue PDF payloads?',
    a: 'Incoming files undergo byte-header validation (%PDF- signature checking) and scanner quarantine checks to prevent executable exploits.'
  },

  // ── CATEGORY 10: SHOP OWNER DASHBOARD (91-100) ──
  {
    category: 'merchant',
    q: 'How does a print shop owner get started with PrinttMe?',
    a: 'Click "Register Shop" on the homepage, enter your shop name and phone number, and choose your password. Your shop is created instantly with a 3-Day Free Trial and zero upfront credit card requirement.'
  },
  {
    category: 'merchant',
    q: 'How do I generate my shop’s official QR code poster for the counter?',
    a: 'In the Merchant Dashboard, go to "Counter QR Poster". You can customize your shop branding, download high-resolution printable PDF posters in A4 or A3 size, and paste them on your front desk.'
  },
  {
    category: 'merchant',
    q: 'Can I manage stationery products (pens, files, notebooks) alongside printing?',
    a: 'Yes! The Merchant Dashboard includes a complete Product & Stationery Catalog module where you can sell notebooks, spiral bindings, calculators, and exam pads.'
  },
  {
    category: 'merchant',
    q: 'How do I view daily, weekly, and monthly sales analytics?',
    a: 'The Analytics tab provides real-time graphs of total pages printed, revenue breakdowns (Color vs B&W), peak customer hours, and average order values.'
  },
  {
    category: 'merchant',
    q: 'Can I pause incoming orders if the shop is crowded or closing for lunch?',
    a: 'Yes. With a single tap on the "Accepting Orders" switch on the dashboard header, you can temporarily pause new orders or post a custom reopening message.'
  },
  {
    category: 'merchant',
    q: 'What hardware do I need in my shop to run PrinttMe?',
    a: 'Just your existing Windows computer (Windows 10 or 11) connected to the internet, and whatever printers you already own. No expensive new hardware required!'
  },
  {
    category: 'merchant',
    q: 'How much does PrinttMe cost after the 3-day free trial?',
    a: 'We offer straightforward, affordable monthly and annual subscription plans designed for local photocopy shops with unlimited orders, unlimited pages, and zero commissions.'
  },
  {
    category: 'merchant',
    q: 'Can I operate multiple branches or campus locations under one account?',
    a: 'Yes. Multi-store owners can register separate branches under their merchant account, managing distinct pricing, printers, and staff permissions from one central console.'
  },
  {
    category: 'merchant',
    q: 'How do I download the Windows Desktop Agent installer for my counter PC?',
    a: 'In the Merchant Dashboard, navigate to "Hardware Setup" and click "Download Windows Print Agent (.exe)". The installer sets up the agent in seconds.'
  },
  {
    category: 'merchant',
    q: 'Who can I contact if I need help setting up my printers or training my counter staff?',
    a: 'Our dedicated merchant onboarding team is available 6 days a week via phone (+91 98765 43210) and WhatsApp for free remote setup assistance via AnyDesk.'
  }
];
