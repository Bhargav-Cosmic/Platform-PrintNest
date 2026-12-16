import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import HorizontalDocumentPreview from '../../components/HorizontalDocumentPreview';
import CustomerOrderSteps from '../../components/CustomerOrderSteps';
import { FileText, Files, Pencil, RectangleHorizontal, RectangleVertical, Settings2, Printer, Palette, Copy as CopyIcon, BookOpen, Ruler, LayoutGrid, Zap, ArrowLeft, ArrowRight } from 'lucide-react';
import {
  calculateFilePrice,
  calculateOrderTotal,
  calculateOrderQuoteDetails,
  formatCurrency,
  getFileName,
  getSelectedPages,
  createDefaultSettings,
  SUPPORTED_PAPER_SIZES,
  PAGES_PER_SHEET,
  SCALING_OPTIONS,
  MARGINS_OPTIONS
} from '../../utils/order';

import {
  getNupGrid,
  getRecommendedDuplexSide,
  resolvePagesPerSheet,
} from '../../utils/printLayoutGeometry';

function NUpSVGIcon({ pages, orientation = 'portrait' }) {
  const isLandscape = orientation === 'landscape';
  const { cols, rows } = getNupGrid(pages, orientation);
  const W = isLandscape ? 24 : 18, H = isLandscape ? 18 : 24;
  const gap = 1.0;
  const cellW = (W - gap * (cols + 1)) / cols;
  const cellH = (H - gap * (rows + 1)) / rows;
  const cells = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({
        x: gap + c * (cellW + gap),
        y: gap + r * (cellH + gap),
        w: cellW,
        h: cellH,
      });
    }
  }

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="nup-svg-icon flex-shrink-0">
      <rect x="0.5" y="0.5" width={W - 1} height={H - 1} rx="2" fill="currentColor" opacity="0.08" stroke="currentColor" strokeWidth="0.8" />
      {cells.map((cell, i) => (
        <rect
          key={i}
          x={cell.x}
          y={cell.y}
          width={cell.w}
          height={cell.h}
          rx="0.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.9"
          opacity="0.85"
        />
      ))}
    </svg>
  );
}

// Compact Section Wrapper
function SettingsSection({ icon, title, rightText, children, id }) {
  return (
    <div className="ps-section is-open" id={id}>
      <div className="ps-section-header">
        <span className="ps-section-icon">{icon}</span>
        <span className="ps-section-title">{title}</span>
        {rightText ? <span className="ps-section-extra">{rightText}</span> : null}
      </div>
      <div className="ps-section-body">{children}</div>
    </div>
  );
}

// Option Button Component with Right Radio / Check Indicator
function OptionBtn({ selected, onClick, disabled, children, id, indicator = 'radio' }) {
  return (
    <button
      type="button"
      id={id}
      className={`ps-option${selected ? ' selected' : ''}${disabled ? ' disabled' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
    >
      {children}
      {indicator && (
        <span
          className={`ps-opt-indicator ps-opt-indicator--${indicator}${selected ? ' is-selected' : ''}`}
          aria-hidden="true"
        >
          {selected && indicator === 'check' ? (
            <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="2.5 6 5 8.5 9.5 3.5" />
            </svg>
          ) : null}
        </span>
      )}
    </button>
  );
}

const OFFICE_DOCUMENT_EXTENSIONS = new Set([
  'doc', 'docx', 'docm', 'dot', 'dotx', 'odt',
  'xls', 'xlsx', 'xlsm', 'xlsb', 'xlt', 'xltx', 'ods',
  'ppt', 'pptx', 'pptm', 'pot', 'potx', 'pps', 'ppsx', 'odp',
]);

const DOCUMENT_PICKER_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.dot', '.dotx', '.docm', '.odt',
  '.ppt', '.pptx', '.pptm', '.pot', '.potx', '.pps', '.ppsx', '.odp',
  '.xls', '.xlsx', '.xlsm', '.xlsb', '.xlt', '.xltx', '.ods',
  '.txt', '.rtf', '.csv', '.md', '.json', '.xml', '.log',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp',
];

function supportsPageRange(file) {
  if (!file) return false;
  const name = String(file.originalName || file.name || '').toLowerCase();
  const extension = name.includes('.') ? name.split('.').pop() : '';
  const mime = String(file.mimeType || file.mimetype || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|bmp|webp|tiff?)$/i.test(name)) return false;
  if (mime === 'application/pdf' || extension === 'pdf') return Number(file.pages || 1) > 1;
  if (OFFICE_DOCUMENT_EXTENSIONS.has(extension)) return true;
  return Number(file.pages || 1) > 1;
}

function normalizePrintDocument(file) {
  const settings = { ...createDefaultSettings(), ...(file?.settings || {}) };
  if (settings.printType !== 'xerox') settings.sides = 'single';
  else if (['double', 'double_long', 'double_short'].includes(settings.sides)) {
    settings.sides = getRecommendedDuplexSide(settings.orientation, settings.pagesPerSheet);
  }
  if (!supportsPageRange(file)) {
    settings.pageRange = 'all';
    settings.pageRangeInput = '';
  }
  return { ...file, settings };
}

export default function PrintSettingsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { shopSlug } = useParams();

  const [shop, setShop] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [activeDocument, setActiveDocument] = useState(0);
  const [serverQuote, setServerQuote] = useState(null);
  const [showMoreSettings, setShowMoreSettings] = useState(false);
  const addDocInputRef = useRef(null);
  const [addingDoc, setAddingDoc] = useState(false);
  const [addDocError, setAddDocError] = useState('');

  // Load uploaded files from router state first, then fallback to sessionStorage
  const [files, setFiles] = useState(() => {
    const normalizeFiles = (items) => items.map(normalizePrintDocument);
    if (location.state?.files && Array.isArray(location.state.files) && location.state.files.length > 0) {
      const normalizedFiles = normalizeFiles(location.state.files);
      try {
        sessionStorage.setItem('printnest_upload_files', JSON.stringify(normalizedFiles));
      } catch (_) {}
      return normalizedFiles;
    }
    try {
      const stored = sessionStorage.getItem('printnest_upload_files');
      return stored ? normalizeFiles(JSON.parse(stored)) : [];
    } catch {
      return [];
    }
  });

  const [jobId] = useState(() => {
    if (location.state?.jobId) {
      try {
        sessionStorage.setItem('printnest_upload_job_id', location.state.jobId);
      } catch (_) {}
      return location.state.jobId;
    }
    try {
      return sessionStorage.getItem('printnest_upload_job_id') || `job_${Date.now()}`;
    } catch {
      return `job_${Date.now()}`;
    }
  });

  // Fetch shop metadata
  useEffect(() => {
    let active = true;
    setShop(null);
    setServerQuote(null);
    setAddDocError('');
    const fetchShop = async () => {
      try {
        const slug = shopSlug || 'smart-printing';
        const res = await fetch(`/api/shops/${slug}`);
        const data = await res.json();
        if (!res.ok || !data.success || !data.data?.id) {
          throw new Error(data.message || `Unable to load shop "${slug}".`);
        }
        if (active) {
          setShop(data.data);
        }
      } catch (error) {
        console.error('Shop lookup error:', error);
        if (active) setAddDocError(error.message || 'Unable to load shop details.');
      }
    };
    fetchShop();
    return () => { active = false; };
  }, [shopSlug]);

  const updateFileSetting = (index, key, value) => {
    setServerQuote(null);
    setFiles((prev) => {
      const next = prev.map((f, i) => {
        if (i !== index) return f;
        const settings = {
          ...f.settings,
          [key]: value
        };
        if (
          settings.printType === 'xerox' &&
          ['double', 'double_long', 'double_short'].includes(settings.sides) &&
          (key === 'orientation' || key === 'pagesPerSheet' || (key === 'sides' && value === 'double'))
        ) {
          settings.sides = getRecommendedDuplexSide(settings.orientation, settings.pagesPerSheet);
        }
        return {
          ...f,
          settings
        };
      });
      try {
        sessionStorage.setItem('printnest_upload_files', JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  const handleServiceChange = (index, value) => {
    setServerQuote(null);
    setFiles((prev) => {
      const next = prev.map((file, fileIndex) => {
        if (fileIndex !== index) return file;
        const settings =
          value === 'xerox'
            ? { ...file.settings, printType: 'xerox', color: 'bw', microXerox: 'normal' }
            : { ...file.settings, printType: 'print', color: file.settings.color || 'bw', sides: 'single' };
        return normalizePrintDocument({ ...file, settings });
      });
      try {
        sessionStorage.setItem('printnest_upload_files', JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  const currentFile = files[activeDocument] || files[0];
  const currentSettings = currentFile?.settings || {};
  const activeShop = shop?.slug === (shopSlug || 'smart-printing') ? shop : null;
  const deviceCapabilities = activeShop?.device_capabilities || { has_printer: true, has_xerox: true };
  const hasXerox = deviceCapabilities.has_xerox !== false;
  const hasPrinter = deviceCapabilities.has_printer !== false;
  const isShopOffline = Boolean(activeShop && activeShop.availability && !activeShop.availability.available && !activeShop.availability.accepting_orders);

  useEffect(() => {
    if (!activeShop) return;
    if ((!hasXerox && hasPrinter) || (!hasXerox && !hasPrinter)) {
      setFiles((prev) => prev.map((f) => (
        f.settings?.printType === 'xerox'
          ? normalizePrintDocument({ ...f, settings: { ...f.settings, printType: 'print', sides: 'single' } })
          : f
      )));
    } else if (!hasPrinter && hasXerox) {
      setFiles((prev) => prev.map((f) => (
        f.settings?.printType !== 'xerox' || f.settings?.color !== 'bw'
          ? normalizePrintDocument({ ...f, settings: { ...f.settings, printType: 'xerox', color: 'bw', microXerox: 'normal' } })
          : f
      )));
    }
  }, [activeShop?.id, hasXerox, hasPrinter]);
  const totalFilePages = Number(currentFile?.pages || 1);
  const isXerox = currentSettings.printType === 'xerox';
  const isColor = currentSettings.color === 'color';
  const isDuplex = isXerox && (currentSettings.sides === 'double' || currentSettings.sides === 'double_long' || currentSettings.sides === 'double_short');
  const canSelectPageRange = supportsPageRange(currentFile);
  const isLandscape = currentSettings.orientation === 'landscape';

  const applySettingsToAll = () => {
    const current = files[activeDocument]?.settings;
    if (!current) return;
    setServerQuote(null);
    setFiles((prev) => {
      const next = prev.map((f) => normalizePrintDocument({
        ...f,
        settings: { ...f.settings, ...current }
      }));
      try {
        sessionStorage.setItem('printnest_upload_files', JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  const uploadSelectedFiles = async (selectedFiles) => {
    if (!selectedFiles.length) return;
    setAddDocError('');
    setAddingDoc(true);
    try {
      if (!activeShop?.id) throw new Error('Shop details are still loading. Please try again shortly.');
      const formData = new FormData();
      formData.append('shopId', activeShop.id);
      selectedFiles.forEach((f) => formData.append('documents', f));

      const res = await fetch('/api/orders/upload', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      if (!res.ok || !data.success || !Array.isArray(data.files)) {
        throw new Error(data.message || `Unable to add documents (${res.status}).`);
      }
      if (data.files.length) {
        const newFiles = data.files.map((sf, i) => normalizePrintDocument({
          id: sf.storedName || `doc_${Date.now()}_${i}`,
          storedName: sf.storedName,
          originalName: sf.originalName || selectedFiles[i]?.name,
          size: sf.size || selectedFiles[i]?.size,
          mimeType: sf.mimeType || 'application/pdf',
          pages: Number(sf.pages) || 1,
          preview: null,
          settings: { ...createDefaultSettings(), ...(files[activeDocument]?.settings || {}) }
        }));
        const combined = [...files, ...newFiles];
        setServerQuote(null);
        setFiles(combined);
        try {
          sessionStorage.setItem('printnest_upload_files', JSON.stringify(combined));
        } catch (_) {}
        setActiveDocument(files.length);
      }
    } catch (err) {
      console.error('Add document error:', err);
      setAddDocError(err.message || 'Unable to add the selected documents. Please try again.');
    } finally {
      setAddingDoc(false);
    }
  };

  const handleAddFiles = (e) => {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = '';
    return uploadSelectedFiles(selectedFiles);
  };

  const handleChooseDocuments = async () => {
    setAddDocError('');
    if (typeof window.showOpenFilePicker !== 'function') {
      addDocInputRef.current?.click();
      return;
    }

    try {
      const handles = await window.showOpenFilePicker({
        multiple: true,
        startIn: 'documents',
        types: [{
          description: 'Print documents and images',
          accept: { 'application/octet-stream': DOCUMENT_PICKER_EXTENSIONS },
        }],
      });
      const selectedFiles = await Promise.all(handles.map((handle) => handle.getFile()));
      await uploadSelectedFiles(selectedFiles);
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error('Document picker error:', err);
        setAddDocError(err.message || 'Unable to open the document picker.');
      }
    }
  };

  const pageSelection = useMemo(() => {
    return getSelectedPages(totalFilePages, currentSettings);
  }, [totalFilePages, currentSettings]);

  const selectedPagesList = useMemo(() => {
    return Array.from(pageSelection.pages).sort((a, b) => a - b);
  }, [pageSelection]);
  const pagesPerSheet = resolvePagesPerSheet(currentSettings);
  const selectedSheetCount = Math.max(
    1,
    Math.ceil(selectedPagesList.length / (pagesPerSheet * (isDuplex ? 2 : 1)))
  );

  // Current settings fingerprint for strict quote cache validation
  const currentFingerprint = useMemo(() => {
    return JSON.stringify(files.map((f) => ({
      storedName: f.storedName,
      pages: f.pages,
      settings: f.settings
    })));
  }, [files]);

  // Calculate pricing breakdown using shop-specific pricing
  const filePrices = useMemo(() => {
    return files.map((file) => calculateFilePrice(file, file.settings, activeShop?.pricing));
  }, [files, activeShop?.pricing]);

  const currentPrice = filePrices[activeDocument] || filePrices[0] || {
    pricePerUnit: 2,
    count: 1,
    billableSheets: 1,
    total: 2,
    errors: []
  };

  const clientQuoteDetails = useMemo(() => {
    return calculateOrderQuoteDetails(filePrices, activeShop?.pricing);
  }, [filePrices, activeShop?.pricing]);

  const docSheets = currentPrice.billableSheets || 1;

  // Authoritative item calculation from serverQuote (validate against current fingerprint and files length)
  const isServerQuoteValid = Boolean(
    serverQuote &&
    serverQuote.fingerprint === currentFingerprint &&
    Array.isArray(serverQuote.items) &&
    serverQuote.items.length === files.length
  );

  const activeQuote = isServerQuoteValid ? serverQuote : clientQuoteDetails;
  const activeQuoteItem = isServerQuoteValid ? (serverQuote.items[activeDocument] || null) : null;
  const thisDocumentTotal = activeQuoteItem ? activeQuoteItem.total : currentPrice.total;
  const thisDocumentUnitPrice = activeQuoteItem ? activeQuoteItem.unitPrice : currentPrice.pricePerUnit;
  const thisDocumentSheets = activeQuoteItem ? activeQuoteItem.billableSheets : docSheets;
  const displayedOrderTotal = activeQuote.total;

  // Debounced server quote
  useEffect(() => {
    if (!files.length || !activeShop?.id) return;
    const currentFilesCount = files.length;
    const expectedFingerprint = currentFingerprint;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/orders/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shopId: activeShop.id,
            shopSlug: shopSlug || 'smart-printing',
            files: files.map((f) => ({
              storedName: f.storedName,
              originalName: f.originalName,
              pages: f.pages,
              settings: f.settings
            }))
          })
        });
        const data = await res.json();
        const quote = data.success ? (data.quote || data.data) : null;
        if (quote && Array.isArray(quote.items) && quote.items.length === currentFilesCount) {
          setServerQuote({ ...quote, fingerprint: expectedFingerprint });
        }
      } catch (_) {}
    }, 250);

    return () => clearTimeout(timer);
  }, [files, activeShop, shopSlug, currentFingerprint]);

  const handleContinue = async () => {
    if (!activeShop?.id) {
      setAddDocError('Shop details are unavailable. Please reload this shop QR page before continuing.');
      return;
    }

    const invalid = filePrices.some((item) => item.errors?.length > 0 || item.count < 1);
    if (invalid) {
      window.alert('Please check page range or settings before continuing.');
      return;
    }

    try {
      const res = await fetch('/api/orders/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopId: activeShop.id,
          shopSlug: shopSlug || 'smart-printing',
          files: files.map((f) => ({
            storedName: f.storedName,
            originalName: f.originalName,
            pages: f.pages,
            settings: f.settings
          }))
        })
      });
      const data = await res.json();
      const quote = data.success ? (data.quote || data.data) : activeQuote;

      navigate(`/shop/${shopSlug || 'smart-printing'}/bill`, {
        state: {
          files,
          jobId,
          quote: quote || activeQuote,
          total: quote?.total ?? activeQuote.total,
          totalPages: quote?.totalPages ?? currentPrice.count
        }
      });
    } catch {
      navigate(`/shop/${shopSlug || 'smart-printing'}/bill`, {
        state: {
          files,
          jobId,
          quote: activeQuote,
          total: activeQuote.total,
          totalPages: currentPrice.count
        }
      });
    }
  };

  const removeFile = (indexToRemove) => {
    if (files.length <= 1) {
      if (window.confirm('Remove this document and upload another?')) {
        navigate(`/shop/${shopSlug || 'smart-printing'}/upload`);
      }
      return;
    }
    setServerQuote(null);
    const updated = files.filter((_, idx) => idx !== indexToRemove);
    setFiles(updated);
    try {
      sessionStorage.setItem('printnest_upload_files', JSON.stringify(updated));
    } catch (_) {}
    if (activeDocument >= updated.length) {
      setActiveDocument(Math.max(0, updated.length - 1));
    }
  };

  if (!files.length) {
    return (
      <div className="min-h-screen pn-canvas flex items-center justify-center p-4">
        <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
        <div className="max-w-md w-full pn-sheet rounded-3xl p-8 text-center">
          <div className="w-14 h-14 bg-blue-50 text-blue-600 border border-blue-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <FileText className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-black text-slate-900 mb-2">No documents to configure</h1>
          <p className="text-xs text-slate-500 mb-6">Upload your documents first to choose print settings and preview pages.</p>
          <button
            type="button"
            onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}/upload`)}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-extrabold transition shadow-sm"
          >
            Upload documents
          </button>
        </div>
      </div>
    );
  }

  // Maximum allowed copies from shop settings
  const maxAllowedCopies = Number(activeShop?.settings?.max_copies) || 100;
  const minAllowedCopies = Number(activeShop?.settings?.min_copies) || 1;

  // N-up sheets calculation synchronized with PhysicalSheetPreview & pdfLayout.js
  const pps = resolvePagesPerSheet(currentSettings);
  const nup = getNupGrid(pps, currentSettings.orientation || 'portrait');

  return (
    <div className="min-h-screen pn-canvas text-slate-800 pb-4 pt-4 overflow-x-hidden">
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      {/* Responsive customer print flow (fluid single column on mobile, spacious 2-column split on desktop) */}
      <main className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pb-4 space-y-4">

        {/* Top Action Nav & Unified 4-Step Progress Rail */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 px-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}/upload`)}
              className="inline-flex items-center gap-1.5 text-slate-700 hover:text-blue-600 text-xs font-bold bg-white border border-slate-200 px-3 py-1.5 rounded-xl shadow-2xs transition"
            >
              <span>←</span>
              <span>Back to Upload</span>
            </button>

            <button
              type="button"
              onClick={handleChooseDocuments}
              disabled={addingDoc}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50 transition text-xs font-bold shadow-2xs md:hidden"
            >
              + Add Docs
            </button>
          </div>

          <div className="flex-1 md:max-w-md">
            <CustomerOrderSteps currentStep={2} />
          </div>

          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={handleChooseDocuments}
              disabled={addingDoc}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50 transition text-xs font-bold shadow-2xs"
            >
              + Add Documents
            </button>
            <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-100 text-[11px] font-extrabold">
              Doc {activeDocument + 1} of {files.length}
            </span>
          </div>
        </div>

        {addDocError && (
          <p role="alert" className="px-3 text-xs font-semibold text-rose-700">
            {addDocError}
          </p>
        )}

        {/* Hidden File Input for Add Doc */}
        <input
          type="file"
          ref={addDocInputRef}
          onChange={handleAddFiles}
          multiple
          accept=".pdf,.doc,.docx,.dot,.dotx,.docm,.odt,.ppt,.pptx,.pptm,.pot,.potx,.pps,.ppsx,.odp,.xls,.xlsx,.xlsm,.xlsb,.xlt,.xltx,.ods,.txt,.rtf,.csv,.md,.json,.xml,.log,.jpg,.jpeg,.png,.webp,.gif,.bmp"
          className="hidden"
        />

        {/* Multi-Document Tabs Strip (e.g. [grass texture.jpg] [+ Add Doc]) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 px-1">
          {files.map((file, idx) => (
            <button
              key={file.storedName || idx}
              type="button"
              onClick={() => {
                setActiveDocument(idx);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shrink-0 ${
                idx === activeDocument
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="truncate max-w-[140px]">{getFileName(file)}</span>
              <span className="text-[10px] opacity-80 font-mono font-normal">({file.pages || 1}p)</span>
            </button>
          ))}
          <button
            type="button"
            onClick={handleChooseDocuments}
            disabled={addingDoc}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-dashed border-slate-300 text-slate-500 hover:text-blue-600 hover:border-blue-400 transition shrink-0 flex items-center gap-1"
          >
            <span>{addingDoc ? 'Adding...' : '+ Add Doc'}</span>
          </button>

          {files.length > 1 && (
            <button
              type="button"
              onClick={applySettingsToAll}
              title="Apply active document settings to all uploaded documents"
              className="text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-3 py-1.5 rounded-xl transition shrink-0 ml-auto"
            >
              ✓ Apply to all ({files.length})
            </button>
          )}
        </div>

        {/* Responsive Layout: Single column on phone/tablet, expansive 2-column split on desktop */}
        <div className="flex flex-col lg:grid lg:grid-cols-12 gap-5 lg:gap-6 items-start">

          {/* LEFT COLUMN: Large Document Preview Area */}
          <div className="w-full lg:col-span-7 xl:col-span-8 space-y-3">
            {/* Active File Metadata Header Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {currentFile.preview ? (
                  <img
                    src={currentFile.preview}
                    alt="preview"
                    className={`w-10 h-11 rounded-lg object-cover border border-slate-200 shrink-0 ${!isColor ? 'grayscale' : ''}`}
                  />
                ) : (
                  <div className="w-10 h-11 rounded-lg bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center font-bold text-xs uppercase font-mono shrink-0">
                    {(currentFile.originalName || '').toLowerCase().endsWith('.pdf') ? 'PDF' : 'DOC'}
                  </div>
                )}
                <div className="min-w-0">
                  <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400 block">
                    DOCUMENT {activeDocument + 1}
                  </span>
                  <p className="text-sm font-extrabold text-slate-900 truncate" title={getFileName(currentFile)}>
                    {getFileName(currentFile)}
                  </p>
                  <p className="text-xs text-slate-500 font-medium">
                    {selectedPagesList.length} of {totalFilePages} pages selected · {selectedSheetCount} physical sheet{selectedSheetCount !== 1 ? 's' : ''} · {currentSettings.paperSize || 'A4'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10.5px] font-bold border border-blue-100">
                  Active
                </span>
                <button
                  type="button"
                  onClick={() => removeFile(activeDocument)}
                  title="Remove Document"
                  className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* LIVE PREVIEW COMPONENT (Expansive, High Quality Canvas) */}
            <HorizontalDocumentPreview
              file={currentFile}
              settings={currentSettings}
              selectedPages={selectedPagesList}
            />
          </div>

          {/* RIGHT COLUMN: Print Settings Form & Pricing Breakdown */}
          <div className="w-full lg:col-span-5 xl:col-span-4 space-y-3 lg:sticky lg:top-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-2.5 shadow-xs space-y-2">
              <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-100">
                <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
                  ⚙️
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 leading-tight">Print Settings</h2>
                  <p className="text-[11px] text-slate-500">Configure print options for this document</p>
                </div>
              </div>

              {/* PRINT SETTINGS SECTIONS */}
              <div className="space-y-1">

            {/* 1. SERVICE */}
            <SettingsSection icon={<Printer className="w-4 h-4 text-blue-600" />} title="Service" id="section-service">
              <div className="ps-option-grid">
                <OptionBtn
                  id="opt-service-xerox"
                  indicator="check"
                  selected={isXerox}
                  disabled={!hasXerox}
                  onClick={() => hasXerox && handleServiceChange(activeDocument, 'xerox')}
                >
                  <span className="ps-opt-icon"><Zap className="w-4 h-4 text-amber-500" /></span>
                  <strong>Xerox</strong>
                  <small>{hasXerox ? 'Black & white' : 'Unavailable'}</small>
                </OptionBtn>

                <OptionBtn
                  id="opt-service-printer"
                  indicator="check"
                  selected={!isXerox}
                  disabled={!hasPrinter}
                  onClick={() => hasPrinter && handleServiceChange(activeDocument, 'print')}
                >
                  <span className="ps-opt-icon"><Printer className="w-4 h-4 text-blue-600" /></span>
                  <strong>Printer</strong>
                  <small>{hasPrinter ? 'Color or B&W' : 'Unavailable'}</small>
                </OptionBtn>
              </div>
              {isShopOffline && (
                <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                  Shop is currently offline. Please try to come back again.
                </div>
              )}
            </SettingsSection>

            {/* 2. COLOR MODE */}
            <SettingsSection icon={<Palette className="w-4 h-4 text-violet-600" />} title="Color Mode" id="section-color">
              <div className={`ps-option-grid${isXerox ? ' single-col' : ''}`}>
                <OptionBtn
                  id="opt-color-bw"
                  indicator="radio"
                  selected={currentSettings.color === 'bw'}
                  onClick={() => updateFileSetting(activeDocument, 'color', 'bw')}
                >
                  <span className="ps-opt-icon">
                    <span className="ps-bw-sphere" aria-hidden="true" />
                  </span>
                  <strong>Black &amp; White</strong>
                  <small>Monochrome</small>
                </OptionBtn>

                {!isXerox && (
                  <OptionBtn
                    id="opt-color-color"
                    indicator="radio"
                    selected={currentSettings.color === 'color'}
                    onClick={() => updateFileSetting(activeDocument, 'color', 'color')}
                  >
                    <span className="ps-opt-icon">
                      <span className="ps-color-wheel" aria-hidden="true" />
                    </span>
                    <strong>Colour</strong>
                    <small>Full colour</small>
                  </OptionBtn>
                )}
              </div>
            </SettingsSection>

            {/* 3. COPIES */}
            <SettingsSection icon={<CopyIcon className="w-4 h-4 text-slate-500" />} title="Copies" rightText={`Max ${maxAllowedCopies}`} id="section-copies">
              <div className="ps-copies-row">
                <div className="ps-copies-controls">
                  <button
                    type="button"
                    id="btn-copies-minus"
                    className="ps-counter-btn"
                    onClick={() => updateFileSetting(activeDocument, 'copies', Math.max(minAllowedCopies, Number(currentSettings.copies || 1) - 1))}
                    disabled={Number(currentSettings.copies || 1) <= minAllowedCopies}
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={minAllowedCopies}
                    max={maxAllowedCopies}
                    value={currentSettings.copies || 1}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      if (!isNaN(v)) {
                        updateFileSetting(activeDocument, 'copies', Math.min(maxAllowedCopies, Math.max(minAllowedCopies, v)));
                      }
                    }}
                    className="ps-counter-display font-extrabold text-sm text-center w-12 border border-slate-300 rounded-lg p-1"
                  />
                  <button
                    type="button"
                    id="btn-copies-plus"
                    className="ps-counter-btn"
                    onClick={() => updateFileSetting(activeDocument, 'copies', Math.min(maxAllowedCopies, Number(currentSettings.copies || 1) + 1))}
                    disabled={Number(currentSettings.copies || 1) >= maxAllowedCopies}
                  >
                    +
                  </button>
                </div>
                <div className="ps-copies-pill">
                  <span>
                    x{currentSettings.copies || 1}. Each copy: {docSheets} sheet = <strong>{docSheets * Number(currentSettings.copies || 1)} total sheets</strong>
                  </span>
                </div>
              </div>
            </SettingsSection>

            {/* 4. PRINT SIDES */}
            <SettingsSection icon={<FileText className="w-4 h-4 text-slate-500" />} title="Print Sides" id="section-sides">
              <div className={`ps-option-grid${isXerox ? '' : ' single-col'}`}>
                <OptionBtn
                  id="opt-sides-single"
                  indicator="radio"
                  selected={!isDuplex}
                  onClick={() => updateFileSetting(activeDocument, 'sides', 'single')}
                >
                  <span className="ps-opt-icon"><FileText className="w-4 h-4" /></span>
                  <strong>Single Side</strong>
                  <small>One-side only</small>
                </OptionBtn>

                {isXerox && <OptionBtn
                  id="opt-sides-double"
                  indicator="radio"
                  selected={isDuplex}
                  onClick={() => updateFileSetting(activeDocument, 'sides', getRecommendedDuplexSide(currentSettings.orientation, currentSettings.pagesPerSheet))}
                >
                  <span className="ps-opt-icon"><Files className="w-4 h-4" /></span>
                  <strong>Double Side</strong>
                  <small>Both sides</small>
                </OptionBtn>}
              </div>
              {isDuplex && (
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    id="opt-sides-double-long"
                    onClick={() => updateFileSetting(activeDocument, 'sides', 'double_long')}
                    className={`p-2 rounded-xl border text-left transition-all ${
                      currentSettings.sides !== 'double_short'
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <strong className="block text-[11px]">Flip on Long Edge</strong>
                    <small className="text-[10px] text-slate-500">Book / Standard duplex</small>
                  </button>
                  <button
                    type="button"
                    id="opt-sides-double-short"
                    onClick={() => updateFileSetting(activeDocument, 'sides', 'double_short')}
                    className={`p-2 rounded-xl border text-left transition-all ${
                      currentSettings.sides === 'double_short'
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <strong className="block text-[11px]">Flip on Short Edge</strong>
                    <small className="text-[10px] text-slate-500">Top flip / Notepad</small>
                  </button>
                </div>
              )}
            </SettingsSection>

            {/* 5. PAGE RANGE */}
            {canSelectPageRange && <>
            <SettingsSection icon={<BookOpen className="w-4 h-4 text-blue-500" />} title="Page Range" id="section-pages">
              <div className="ps-option-grid">
                <OptionBtn
                  id="opt-range-all"
                  indicator="radio"
                  selected={currentSettings.pageRange === 'all' || !currentSettings.pageRange}
                  onClick={() => updateFileSetting(activeDocument, 'pageRange', 'all')}
                >
                  <span className="ps-opt-icon"><Files className="w-4 h-4" /></span>
                  <strong>All Pages</strong>
                  <small>{totalFilePages} page{totalFilePages !== 1 ? 's' : ''}</small>
                </OptionBtn>

                <OptionBtn
                  id="opt-range-custom"
                  indicator="radio"
                  selected={currentSettings.pageRange === 'custom'}
                  onClick={() => updateFileSetting(activeDocument, 'pageRange', 'custom')}
                >
                  <span className="ps-opt-icon"><Pencil className="w-4 h-4" /></span>
                  <strong>Custom Range</strong>
                  <small>e.g. 1-3, 5</small>
                </OptionBtn>
              </div>

              {currentSettings.pageRange === 'custom' && (
                <div className="mt-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <label htmlFor="input-page-range" className="block text-[11px] font-bold text-slate-700 mb-1">
                    Enter Page Numbers or Ranges:
                  </label>
                  <input
                    id="input-page-range"
                    className="w-full p-2 border-2 border-slate-300 rounded-lg text-xs text-slate-900 font-semibold focus:border-blue-600 focus:outline-none"
                    type="text"
                    value={currentSettings.pageRangeInput || ''}
                    onChange={(e) => updateFileSetting(activeDocument, 'pageRangeInput', e.target.value)}
                    placeholder="e.g. 1-3, 5"
                  />
                  {currentPrice.errors?.map((err) => (
                    <p className="text-[11px] text-red-600 font-bold mt-1" key={err}>{err}</p>
                  ))}
                  <div className="text-[11px] text-slate-600 font-medium mt-1">
                    Selected: <strong>{currentPrice.count}</strong> of <strong>{totalFilePages}</strong> pages
                  </div>
                </div>
              )}
            </SettingsSection>
            </>}

            {/* 6. ORIENTATION */}
            <SettingsSection icon={<Ruler className="w-4 h-4 text-indigo-500" />} title="Orientation" id="section-orientation">
              <div className="ps-option-grid">
                <OptionBtn
                  id="opt-orient-portrait"
                  indicator="radio"
                  selected={currentSettings.orientation !== 'landscape'}
                  onClick={() => updateFileSetting(activeDocument, 'orientation', 'portrait')}
                >
                  <span className="ps-opt-icon"><RectangleVertical className="w-4 h-4" /></span>
                  <strong>Portrait</strong>
                  <small>Tall page</small>
                </OptionBtn>

                <OptionBtn
                  id="opt-orient-landscape"
                  indicator="radio"
                  selected={currentSettings.orientation === 'landscape'}
                  onClick={() => updateFileSetting(activeDocument, 'orientation', 'landscape')}
                >
                  <span className="ps-opt-icon"><RectangleHorizontal className="w-4 h-4" /></span>
                  <strong>Landscape</strong>
                  <small>Wide page</small>
                </OptionBtn>
              </div>
            </SettingsSection>

            {/* 7. PAGES PER SHEET */}
            <SettingsSection icon={<LayoutGrid className="w-4 h-4 text-blue-600" />} title="Pages Per Sheet" id="section-nup">
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {PAGES_PER_SHEET.map((ppsVal) => (
                  <button
                    key={ppsVal}
                    type="button"
                    onClick={() => {
                      setServerQuote(null);
                      setFiles((prev) => {
                        const next = prev.map((f, i) => (
                          i !== activeDocument
                            ? f
                            : normalizePrintDocument({
                              ...f,
                              settings: { ...f.settings, pagesPerSheet: ppsVal, microXerox: 'normal' }
                            })
                        ));
                        try { sessionStorage.setItem('printnest_upload_files', JSON.stringify(next)); } catch (_) {}
                        return next;
                      });
                    }}
                    className={`flex flex-col items-center justify-center p-1.5 sm:p-2 rounded-xl border-2 transition-all ${
                      pps === ppsVal
                        ? 'border-blue-600 bg-blue-50 text-blue-700 shadow-xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <NUpSVGIcon pages={ppsVal} orientation={currentSettings.orientation || 'portrait'} />
                    <strong className="text-xs mt-1">{ppsVal}</strong>
                  </button>
                ))}
              </div>
            </SettingsSection>

            {/* 8. MORE SETTINGS ACCORDION */}
            <div className="ps-section">
              <button
                type="button"
                onClick={() => setShowMoreSettings(!showMoreSettings)}
                className="w-full flex items-center justify-between text-left py-1"
              >
                <div className="flex items-center gap-2">
                  <Settings2 className="h-4 w-4 text-slate-500" />
                  <span className="text-[11px] font-extrabold text-slate-900">More Settings</span>
                </div>
                <span className="text-xs text-slate-500 font-bold">
                  {showMoreSettings ? '−' : '+'}
                </span>
              </button>

              {showMoreSettings && (
                <div className="pt-2.5 border-t border-slate-100 space-y-2.5 mt-2 text-[10px]">
                  {/* Paper Size */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-1">Paper Size</label>
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                      {SUPPORTED_PAPER_SIZES.map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => updateFileSetting(activeDocument, 'paperSize', size)}
                          className={`p-2 rounded-xl border-2 text-left transition-all ${
                            (currentSettings.paperSize || 'A4') === size
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <strong className="block text-[10px]">{size}</strong>
                          <small className="text-[9px] text-slate-500">
                            {size === 'A4' ? '210×297mm' : size === 'A3' ? '297×420mm' : size === 'A5' ? '148×210mm' : size === 'Legal' ? '216×356mm' : '216×279mm'}
                          </small>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Scale */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-1">Scale</label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {SCALING_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateFileSetting(activeDocument, 'scaling', opt.id)}
                          className={`p-2 rounded-xl border-2 text-left transition-all ${
                            (currentSettings.scaling || 'fit') === opt.id
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <strong className="block text-[10px]">{opt.label}</strong>
                          <small className="text-[9px] text-slate-500">{opt.desc}</small>
                        </button>
                      ))}
                    </div>
                    {currentSettings.scaling === 'custom' && (
                      <div className="mt-2 flex items-center gap-2 bg-slate-50 p-2 rounded-lg border border-slate-200">
                        <label htmlFor="input-scale-percent" className="text-[10px] font-bold text-slate-700 whitespace-nowrap">
                          Scale % (50–200):
                        </label>
                        <input
                          id="input-scale-percent"
                          type="number"
                          min={50}
                          max={200}
                          value={currentSettings.scalePercent ?? 100}
                          onChange={(e) => {
                            const val = Math.min(200, Math.max(50, Number(e.target.value) || 100));
                            updateFileSetting(activeDocument, 'scalePercent', val);
                          }}
                          className="w-20 px-2 py-1 border border-slate-300 rounded-md text-xs font-bold text-slate-900 bg-white"
                        />
                      </div>
                    )}
                  </div>

                  {/* Margins */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-1">Margins</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      {MARGINS_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateFileSetting(activeDocument, 'margins', opt.id)}
                          className={`p-2 rounded-xl border-2 text-left transition-all ${
                            (currentSettings.margins || 'default') === opt.id
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <strong className="block text-[11px]">{opt.label}</strong>
                          <small className="text-[9px] text-slate-500">{opt.desc}</small>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Dropdowns: Media Type, Print Quality, Input Tray, Output Tray */}
                  <div className="space-y-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">Media / Paper Type</label>
                      <select
                        value={currentSettings.paperType || 'Plain Paper'}
                        onChange={(e) => updateFileSetting(activeDocument, 'paperType', e.target.value)}
                        className="w-full h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
                      >
                        <option value="Plain Paper">Plain Paper</option>
                        <option value="Bond Paper">Bond Paper</option>
                        <option value="Glossy Photo">Glossy Photo</option>
                        <option value="Cardstock">Cardstock</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">Print Quality</label>
                      <select
                        value={currentSettings.quality || 'Normal'}
                        onChange={(e) => updateFileSetting(activeDocument, 'quality', e.target.value)}
                        className="w-full h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
                      >
                        <option value="Normal">Normal</option>
                        <option value="Draft">Draft (Fast)</option>
                        <option value="High">High Quality (1200 DPI)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">Input Tray</label>
                      <select
                        value={currentSettings.paperTray || 'auto'}
                        onChange={(e) => updateFileSetting(activeDocument, 'paperTray', e.target.value)}
                        className="w-full h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
                      >
                        <option value="auto">Automatic (By Size & Tray)</option>
                        <option value="default">Printer Default Tray</option>
                        <option value="Tray 1">Tray 1 / Drawer 1</option>
                        <option value="Manual">Manual / Bypass Tray</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">Output Tray</label>
                      <select
                        value={currentSettings.outputTray || 'Automatic'}
                        onChange={(e) => updateFileSetting(activeDocument, 'outputTray', e.target.value)}
                        className="w-full h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
                      >
                        <option value="Automatic">Automatic / Main Bin</option>
                        <option value="FaceDown">Face-down stacker</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">Print Order</label>
                      <select
                        value={currentSettings.printOrder || 'Normal'}
                        onChange={(e) => updateFileSetting(activeDocument, 'printOrder', e.target.value)}
                        className="w-full h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
                      >
                        <option value="Normal">First page first (Normal)</option>
                        <option value="Reverse">Reverse order (Last page first)</option>
                      </select>
                    </div>

                    <label className="flex items-center gap-2 pt-1 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={currentSettings.collate !== false}
                        onChange={(e) => updateFileSetting(activeDocument, 'collate', e.target.checked)}
                        className="w-4 h-4 accent-blue-600 rounded"
                      />
                      <span>Collate copies (Print 1,2,3... then 1,2,3...)</span>
                    </label>

                    <p className="text-[10px] text-slate-400 italic pt-1 leading-tight">
                      Settings are mapped automatically to shop printer drivers. Any unmapped or unsupported options are verified by the agent before printing.
                    </p>
                  </div>
                </div>
              )}
            </div>

          </div>

              {/* This Document Breakdown Bar */}
              <div className="ps-price-bar mt-3">
                <div className="ps-price-doc-icon" aria-hidden="true">
                  <svg width="18" height="20" viewBox="0 0 24 28" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="2" y="2" width="20" height="24" rx="3" />
                    <line x1="6" y1="9" x2="18" y2="9" strokeWidth="1.8" />
                    <line x1="6" y1="14" x2="18" y2="14" strokeWidth="1.8" />
                  </svg>
                </div>
                <div className="ps-price-details">
                  <div className="flex items-baseline justify-between">
                    <small className="ps-price-doc-label">This Document</small>
                    <strong className="ps-price-doc-amount text-blue-600 font-black">{formatCurrency(thisDocumentTotal)}</strong>
                  </div>
                  <span className="ps-price-doc-spec">
                    {currentPrice.count}p × {currentSettings.copies || 1}c · {currentSettings.paperSize || 'A4'} · {isColor ? 'Colour' : 'B&W'} · {isDuplex ? 'Double' : 'Single'}
                  </span>
                  <span className="ps-rate-hint">
                    {formatCurrency(thisDocumentUnitPrice)} / sheet × {thisDocumentSheets} sheet{thisDocumentSheets !== 1 ? 's' : ''} × {currentSettings.copies || 1} cop{Number(currentSettings.copies || 1) === 1 ? 'y' : 'ies'}
                  </span>
                  {activeQuote.discountAmount > 0 && (
                    <span className="block text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md mt-1 border border-emerald-200">
                      Volume Discount ({activeQuote.discountPercent}%): −{formatCurrency(activeQuote.discountAmount)}
                    </span>
                  )}
                </div>
              </div>

            </div>
          </div>
        </div>

        {/* Document-step navigation and order confirmation after the settings */}
        <div className="mt-2 rounded-2xl border border-blue-100 bg-white p-3 shadow-lg">
          <div className="ps-bottom-bar mx-auto flex w-full max-w-7xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:gap-3">
            <div className="ps-bottom-stat">
              <span>Documents</span>
              <strong>{files.length}</strong>
            </div>
            <div className="ps-bottom-divider" aria-hidden="true" />
            <div className="ps-bottom-total">
              <span className="flex items-center gap-1">
                Estimated total
              </span>
              <strong className="text-blue-600 font-black">
                {formatCurrency(displayedOrderTotal)}
              </strong>
            </div>
          </div>

          <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto">
          {files.length > 1 && activeDocument > 0 && <button type="button" onClick={() => { setActiveDocument((index) => index - 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="inline-flex h-10 min-w-[112px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100"><ArrowLeft className="h-4 w-4" />Previous</button>}
          {files.length > 1 && activeDocument < files.length - 1 ? <button
            type="button"
            onClick={() => { setActiveDocument((index) => index + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            className="inline-flex h-10 min-w-[140px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700"
          >
            Next document <ArrowRight className="h-4 w-4" />
          </button> : <button
            type="button"
            className="inline-flex h-10 min-w-[112px] items-center justify-center rounded-xl bg-blue-600 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700"
            id="btn-confirm-order"
            onClick={handleContinue}
          >
            Confirm
          </button>}
          </div>
          </div>
        </div>

      </main>
    </div>
  );
}
