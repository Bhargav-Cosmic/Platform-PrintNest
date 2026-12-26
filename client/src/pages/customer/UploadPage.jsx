import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, UploadCloud, FileText, Presentation, Table, Image as ImageIcon,
  File as FileIcon, Trash2, AlertCircle, Clock, ShieldCheck, X, Camera, CheckCircle2,
  Phone, Copy, Check, ExternalLink
} from 'lucide-react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import CustomerOrderSteps from '../../components/CustomerOrderSteps';
import { createDefaultSettings, formatFileSize, getFileName } from '../../utils/order';
import { saveLastShopSlug } from '../../utils/customerShopSession';

const MAX_FILES = 50;
const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500 MB

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'doc', 'docx', 'dot', 'dotx', 'docm', 'odt',
  'ppt', 'pptx', 'pptm', 'pot', 'potx', 'pps', 'ppsx', 'odp',
  'xls', 'xlsx', 'xlsm', 'xlsb', 'xlt', 'xltx', 'ods',
  'txt', 'rtf', 'csv', 'md', 'json', 'xml', 'log',
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'
]);
const ACCEPTED_DOCUMENT_TYPES = '.pdf,.doc,.docx,.dot,.dotx,.docm,.odt,.ppt,.pptx,.pptm,.pot,.potx,.pps,.ppsx,.odp,.xls,.xlsx,.xlsm,.xlsb,.xlt,.xltx,.ods,.txt,.rtf,.csv,.md,.json,.xml,.log,.jpg,.jpeg,.png,.webp,.gif,.bmp';
const FILE_PICKER_EXTENSIONS = Array.from(ALLOWED_EXTENSIONS, (extension) => `.${extension}`);

function WhatsAppLogo({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#25D366" />
      <path
        d="M23.2 8.75A10.1 10.1 0 0 0 7.36 20.92L6 26l5.21-1.36A10.08 10.08 0 0 0 26 15.88a10.02 10.02 0 0 0-2.8-7.13Zm-7.2 15.5a8.38 8.38 0 0 1-4.27-1.17l-.31-.18-3.09.81.83-3.01-.2-.31a8.41 8.41 0 1 1 7.04 3.86Zm4.62-6.29c-.25-.13-1.5-.74-1.73-.82-.23-.09-.4-.13-.57.12-.17.26-.65.82-.8.99-.15.17-.29.19-.54.06-.25-.13-1.07-.4-2.04-1.26-.75-.67-1.26-1.5-1.41-1.75-.15-.26-.02-.4.11-.52.12-.12.25-.3.38-.44.13-.15.17-.26.25-.43.09-.17.04-.32-.02-.45-.06-.12-.57-1.38-.78-1.89-.21-.5-.42-.43-.57-.44h-.49c-.17 0-.45.06-.68.32-.23.26-.89.87-.89 2.13s.91 2.47 1.04 2.64c.13.17 1.79 2.74 4.35 3.84.61.26 1.08.42 1.45.54.61.19 1.16.17 1.6.1.49-.07 1.5-.61 1.71-1.2.21-.59.21-1.1.15-1.2-.06-.1-.23-.17-.49-.3Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function createFileId(file) {
  return `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function UploadPage() {
  const { shopSlug } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  const initialTab = searchParams.get('tab') === 'whatsapp' ? 'whatsapp' : 'upload';
  const isScanMode = searchParams.get('scan') === '1';

  const [activeTab, setActiveTab] = useState(initialTab);
  const [shop, setShop] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [files, setFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [loadingWhatsApp, setLoadingWhatsApp] = useState(Boolean(searchParams.get('wa_session')));

  useEffect(() => {
    setActiveTab(searchParams.get('tab') === 'whatsapp' ? 'whatsapp' : 'upload');
  }, [searchParams]);

  const fetchShopWithRetry = async (targetSlug, attempts = 3) => {
    for (let i = 0; i < attempts; i += 1) {
      try {
        const res = await fetch(`/api/shops/${encodeURIComponent(targetSlug)}`);
        const ct = res.headers.get('content-type') || '';
        if ((res.status === 502 || res.status === 503 || res.status === 504) && i < attempts - 1) {
          await new Promise(r => setTimeout(r, 1500 * (i + 1)));
          continue;
        }
        if (!res.ok || !ct.includes('application/json')) {
          throw new Error('Unable to load this shop. Please verify the shop QR code and try again.');
        }
        const data = await res.json();
        if (data?.success && data.data?.id) return data.data;
        throw new Error(data?.message || 'Unable to load this shop.');
      } catch (err) {
        if (i < attempts - 1) {
          await new Promise(r => setTimeout(r, 1500 * (i + 1)));
          continue;
        }
        throw err;
      }
    }
    throw new Error('Unable to load this shop.');
  };

  useEffect(() => {
    let cancelled = false;
    setShop(null);
    setErrorMessage('');
    fetchShopWithRetry(shopSlug || 'smart-printing')
      .then((loadedShop) => {
        if (!cancelled) {
          setShop(loadedShop);
          setErrorMessage('');
        }
      })
      .catch((error) => {
        if (!cancelled) {
          console.error('Shop lookup error:', error);
          setErrorMessage(error.message || 'Unable to load this shop.');
        }
      });
    return () => { cancelled = true; };
  }, [shopSlug]);

  useEffect(() => {
    return () => {
      files.forEach((f) => {
        if (f.preview) URL.revokeObjectURL(f.preview);
      });
    };
  }, []);

  useEffect(() => {
    const waSession = searchParams.get('wa_session');
    if (shopSlug) saveLastShopSlug(shopSlug);
    if (!waSession) return;
    let cancelled = false;
    setLoadingWhatsApp(true);
    setErrorMessage('');

    fetch(`/api/whatsapp/session/${encodeURIComponent(waSession)}?shopSlug=${encodeURIComponent(shopSlug || '')}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (data?.redirect_shop_slug && data.redirect_shop_slug !== shopSlug) {
          navigate(`/shop/${data.redirect_shop_slug}/upload?wa_session=${encodeURIComponent(waSession)}`, { replace: true });
          return;
        }
        if (!res.ok || !data?.success) {
          throw new Error(data?.message || 'Unable to load your WhatsApp documents.');
        }
        if (!Array.isArray(data.files) || data.files.length === 0) {
          throw new Error('No files were found in this WhatsApp upload session yet. Please send your file in WhatsApp first.');
        }

        const processedFiles = data.files.map((serverFile, index) => ({
          id: serverFile.storedName || `wa-file-${index}-${Date.now()}`,
          storedName: serverFile.storedName,
          originalName: serverFile.originalName || `Document-${index + 1}.pdf`,
          size: Number(serverFile.size) || 0,
          mimeType: serverFile.mimeType || 'application/pdf',
          pages: Number(serverFile.pages) || 1,
          preview: null,
          settings: { ...createDefaultSettings() }
        }));

        try {
          sessionStorage.setItem('printnest_upload_files', JSON.stringify(processedFiles));
          sessionStorage.setItem('printnest_upload_job_id', data.jobId);
        } catch (_) {}

        if (!cancelled) {
          navigate(`/shop/${data.shop_slug || shopSlug || 'smart-printing'}/settings`, {
            replace: true,
            state: { files: processedFiles, jobId: data.jobId, fromWhatsApp: true }
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(err.message || 'Unable to load WhatsApp files.');
          setLoadingWhatsApp(false);
        }
      });

    return () => { cancelled = true; };
  }, [searchParams, shopSlug, navigate]);

  const targetSlugLower = String(shopSlug || 'smart-printing').toLowerCase();
  const activeShop = shop?.slug && String(shop.slug).toLowerCase() === targetSlugLower ? shop : null;
  const isShopOffline = Boolean(
    activeShop && activeShop.availability && !activeShop.availability.available && !activeShop.availability.accepting_orders
  );
  const waDisplayNumber = activeShop?.whatsapp_bot_number || activeShop?.whatsapp_number || '';
  const cleanWhatsapp = String(waDisplayNumber).replace(/[^0-9]/g, '');
  const formattedWaPhone = cleanWhatsapp.length === 10 ? `91${cleanWhatsapp}` : cleanWhatsapp;
  const waPrefillText = activeShop?.whatsapp_central_enabled && activeShop?.slug
    ? `START SHOP ${activeShop.slug}`
    : `Hi ${activeShop?.name || 'Smart Printing'}, I am sending documents for printing.`;
  const whatsappUrl = formattedWaPhone
    ? `https://wa.me/${formattedWaPhone}?text=${encodeURIComponent(waPrefillText)}`
    : null;
  const isCentralWaDisabledForShop = Boolean(
    activeShop?.whatsapp_central_enabled && activeShop?.whatsapp_upload_enabled === false
  );

  const processSelectedFiles = (selectedFiles) => {
    if (!selectedFiles || selectedFiles.length === 0) return;
    setErrorMessage('');

    const oversizedFiles = selectedFiles.filter((file) => file.size > MAX_FILE_SIZE);
    if (oversizedFiles.length > 0) {
      setErrorMessage(`These files exceed the 500 MB limit: ${oversizedFiles.map((f) => f.name).join(', ')}`);
      return;
    }

    const unsupportedFiles = selectedFiles.filter((file) => {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      return !ALLOWED_EXTENSIONS.has(ext);
    });

    if (unsupportedFiles.length > 0) {
      setErrorMessage(`Unsupported format: ${unsupportedFiles.map((f) => f.name).join(', ')}. Please upload PDF, Word, PowerPoint, Excel, Text, or Images.`);
      return;
    }

    const validFiles = selectedFiles.filter((file) => {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      return ALLOWED_EXTENSIONS.has(ext) && file.size <= MAX_FILE_SIZE;
    });

    const remainingSlots = MAX_FILES - files.length;
    const acceptedFiles = validFiles.slice(0, Math.max(0, remainingSlots));

    if (validFiles.length > acceptedFiles.length) {
      setErrorMessage(`You can upload a maximum of ${MAX_FILES} documents at once.`);
    }

    setFiles((prev) => [
      ...prev,
      ...acceptedFiles.map((file) => ({
        id: createFileId(file),
        originalName: file.name,
        fileInstance: file,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        preview: file.type?.startsWith('image/') ? URL.createObjectURL(file) : null,
        pages: null,
        settings: createDefaultSettings(),
      })),
    ]);
  };

  const handleFileChange = (event) => {
    const selectedFiles = Array.from(event.target.files || []);
    processSelectedFiles(selectedFiles);
    if (event.target) event.target.value = '';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isUploading) return;
    const droppedFiles = Array.from(e.dataTransfer?.files || []);
    processSelectedFiles(droppedFiles);
  };

  const openFileDialog = async (e) => {
    e?.stopPropagation();
    if (isUploading) return;
    if (typeof window.showOpenFilePicker !== 'function') {
      fileInputRef.current?.click();
      return;
    }

    try {
      const handles = await window.showOpenFilePicker({
        multiple: true,
        startIn: 'documents',
        types: [{
          description: 'Print documents and images',
          accept: { 'application/octet-stream': FILE_PICKER_EXTENSIONS },
        }],
      });
      const selectedFiles = await Promise.all(handles.map((handle) => handle.getFile()));
      processSelectedFiles(selectedFiles);
    } catch (error) {
      if (error.name !== 'AbortError') {
        console.error('Document picker error:', error);
        setErrorMessage(error.message || 'Unable to open the document picker.');
      }
    }
  };

  const openCameraDialog = (e) => {
    e?.stopPropagation();
    if (isUploading) return;
    cameraInputRef.current?.click();
  };

  const removeFile = (id) => {
    setFiles((previousFiles) => {
      const removed = previousFiles.find((file) => file.id === id);
      if (removed?.preview) URL.revokeObjectURL(removed.preview);
      return previousFiles.filter((file) => file.id !== id);
    });
  };

  const handleCopyPhone = async () => {
    const numToCopy = waDisplayNumber || activeShop?.phone;
    if (!numToCopy) return;
    try {
      await navigator.clipboard.writeText(numToCopy);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 1800);
    } catch (_) {}
  };

  const handleContinue = async () => {
    if (files.length === 0) {
      setErrorMessage('Please select at least one document to proceed.');
      return;
    }
    let resolvedShop = activeShop;
    if (!resolvedShop?.id) {
      try {
        resolvedShop = await fetchShopWithRetry(shopSlug || 'smart-printing', 2);
        if (resolvedShop?.id) setShop(resolvedShop);
      } catch (_) {}
    }
    if (!resolvedShop?.id) {
      setErrorMessage('Shop details are unavailable. Please reload this shop QR page before uploading.');
      return;
    }

    setIsUploading(true);
    setErrorMessage('');

    const formData = new FormData();
    formData.append('shopId', resolvedShop.id);
    files.forEach((f) => {
      if (f.fileInstance) {
        formData.append('documents', f.fileInstance);
      }
    });

    try {
      let response = await fetch('/api/orders/upload', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok && response.status === 404) {
        response = await fetch('/api/jobs', {
          method: 'POST',
          body: formData,
        });
      }

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Upload processing failed.');
      }

      const processedFiles = data.files.map((serverFile, index) => ({
        id: serverFile.storedName || files[index]?.id,
        storedName: serverFile.storedName,
        originalName: serverFile.originalName || files[index]?.originalName,
        size: serverFile.size || files[index]?.size,
        mimeType: serverFile.mimeType || 'application/pdf',
        pages: Number(serverFile.pages) || 1,
        preview: files[index]?.preview || null,
        settings: { ...createDefaultSettings(), ...(files[index]?.settings || {}) },
      }));

      try {
        sessionStorage.setItem('printnest_upload_files', JSON.stringify(processedFiles));
        sessionStorage.setItem('printnest_upload_job_id', data.jobId);
      } catch (_) {}

      navigate(`/shop/${shopSlug || 'smart-printing'}/settings`, {
        state: { files: processedFiles, jobId: data.jobId },
      });
    } catch (error) {
      console.error('Upload error:', error);
      setErrorMessage(error.message || 'Error uploading documents. Please check your connection and try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const getFormatMeta = (name = '') => {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (['pdf'].includes(ext)) return { label: 'PDF', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: FileText };
    if (['doc', 'docx', 'dot', 'dotx', 'docm', 'odt', 'rtf'].includes(ext)) return { label: 'DOC', cls: 'bg-blue-50 text-blue-700 border-blue-200', Icon: FileText };
    if (['ppt', 'pptx', 'pptm', 'pot', 'potx', 'pps', 'ppsx', 'odp'].includes(ext)) return { label: 'PPT', cls: 'bg-orange-50 text-orange-700 border-orange-200', Icon: Presentation };
    if (['xls', 'xlsx', 'xlsm', 'xlsb', 'xlt', 'xltx', 'ods', 'csv'].includes(ext)) return { label: 'XLS', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: Table };
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) return { label: 'IMG', cls: 'bg-violet-50 text-violet-700 border-violet-200', Icon: ImageIcon };
    return { label: ext.toUpperCase().slice(0, 4) || 'FILE', cls: 'bg-slate-100 text-slate-700 border-slate-200', Icon: FileIcon };
  };

  return (
    <div className="customer-page pn-canvas pb-24 md:pb-12 min-h-screen text-slate-800">
      {isShopOffline && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 text-center space-y-4">
            <h3 className="text-lg font-black text-slate-900">Shop is Offline</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {activeShop?.availability?.reason || 'Shop is currently offline. Please try to come back again.'}
            </p>
            <button
              type="button"
              onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}`)}
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold hover:bg-slate-800"
            >
              Back to Shop Home
            </button>
          </div>
        </div>
      )}
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <main className="max-w-2xl mx-auto px-3 sm:px-4 pt-3 sm:pt-6 space-y-3 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            disabled={isUploading}
            onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}`)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-blue-600 w-fit"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to shop</span>
          </button>
          <div className="sm:flex-1 sm:max-w-[440px]">
            <CustomerOrderSteps currentStep={1} />
          </div>
        </div>

        {/* Clean Segmented Tab Switcher: Upload Document | WhatsApp */}
        <div
          role="tablist"
          aria-label="Choose how to send documents"
          className="grid grid-cols-2 p-1 rounded-2xl bg-white border border-slate-200/90 shadow-xs gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'upload'}
            onClick={() => setActiveTab('upload')}
            className={`flex items-center justify-center gap-2 py-2 sm:py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
              activeTab === 'upload'
                ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <UploadCloud className={`w-4 h-4 shrink-0 ${activeTab === 'upload' ? 'text-white' : 'text-blue-600'}`} />
            <span className="truncate">Upload Document</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'whatsapp'}
            onClick={() => setActiveTab('whatsapp')}
            className={`flex items-center justify-center gap-2 py-2 sm:py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
              activeTab === 'whatsapp'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-700 hover:text-emerald-800 hover:bg-emerald-50/70'
            }`}
          >
            <WhatsAppLogo className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span className="truncate">WhatsApp</span>
          </button>
        </div>

        {activeTab === 'upload' ? (
          <section className="pn-sheet pn-enter rounded-2xl sm:rounded-3xl p-4 sm:p-7 space-y-3.5 sm:space-y-5">
            {/* Header Row with clean Document-Cloud illustration badge */}
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h1 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight">
                  {isScanMode ? 'Scan or Upload Photos' : 'Upload Documents'}
                </h1>
                <p className="text-[11px] sm:text-sm text-slate-500 max-w-md">
                  Select or drop your files below. We&apos;ll count printable pages and let you configure print options next.
                </p>
              </div>
              <div className="hidden sm:flex w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200/80 items-center justify-center text-blue-600 shrink-0 shadow-2xs">
                {isScanMode ? <Camera className="w-6 h-6" /> : <UploadCloud className="w-6 h-6" />}
              </div>
            </div>

            {activeShop?.availability && (!activeShop.availability.open || !activeShop.availability.accepting_orders) && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-3">
                <Clock className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <strong className="font-bold">{activeShop.availability.status_banner}</strong>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    {activeShop.availability.hours_today ? `Today's hours: ${activeShop.availability.hours_today}. ` : ''}
                    You can prepare files and place orders now; printing begins as soon as the counter opens.
                  </p>
                </div>
              </div>
            )}

            {errorMessage && (
              <div role="alert" className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMessage('')}
                  className="p-1 text-red-500 hover:text-red-800 rounded-lg hover:bg-red-100"
                  aria-label="Dismiss error"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Pure File Dropzone (No WhatsApp inside normal Upload tab) */}
            <div
              onClick={openFileDialog}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openFileDialog();
                }
              }}
              className={`relative rounded-2xl border-2 border-dashed px-4 py-5 sm:py-9 text-center cursor-pointer select-none transition-all duration-200 ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/70'
                  : 'border-blue-200 bg-blue-50/35 hover:border-blue-500 hover:bg-blue-50/60'
              } ${isUploading ? 'opacity-60 pointer-events-none' : ''}`}
            >
              <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-white border border-blue-200 shadow-xs text-blue-600 flex items-center justify-center mx-auto mb-2.5 sm:mb-3.5">
                {isScanMode ? <Camera className="w-5 h-5 sm:w-7 sm:h-7" /> : <UploadCloud className="w-5 h-5 sm:w-7 sm:h-7" />}
              </div>

              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                {isDragging ? 'Release files to add them' : 'Click to browse or drag & drop files'}
              </h2>

              <div className="flex items-center justify-center gap-1.5 flex-wrap mt-2.5 mb-2">
                {[
                  ['PDF', 'bg-rose-50 text-rose-700 border-rose-200'],
                  ['Word (DOC/DOCX)', 'bg-blue-50 text-blue-700 border-blue-200'],
                  ['PowerPoint (PPT/PPTX)', 'bg-orange-50 text-orange-700 border-orange-200'],
                  ['Excel (XLS/XLSX)', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
                  ['JPG & PNG', 'bg-violet-50 text-violet-700 border-violet-200']
                ].map(([label, cls]) => (
                  <span key={label} className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${cls}`}>
                    {label}
                  </span>
                ))}
              </div>

              {isScanMode && (
                <div className="mb-3">
                  <button
                    type="button"
                    onClick={openCameraDialog}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-extrabold shadow-xs hover:bg-blue-700 transition"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Open Camera / Snap Page</span>
                  </button>
                </div>
              )}

              <p className="text-xs text-slate-500">
                Up to {MAX_FILES} files · Maximum 500 MB per file
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_DOCUMENT_TYPES}
              disabled={isUploading}
              onChange={handleFileChange}
              onClick={(e) => e.stopPropagation()}
              style={{ display: 'none' }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              disabled={isUploading}
              onChange={handleFileChange}
              onClick={(e) => e.stopPropagation()}
              style={{ display: 'none' }}
            />

            {files.length > 0 && (
              <section className="space-y-3 pt-1" aria-live="polite">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Selected files ({files.length})
                    </h3>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {formatFileSize(files.reduce((acc, f) => acc + (f.size || 0), 0))} total
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => {
                      if (window.confirm('Remove all selected files?')) {
                        files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
                        setFiles([]);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:bg-red-50 px-2.5 py-1.5 rounded-xl transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear all</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {files.map((file, idx) => {
                    const meta = getFormatMeta(file.originalName);
                    const Icon = meta.Icon;
                    return (
                      <article
                        key={file.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50/80 border border-slate-200 hover:bg-white transition"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {file.preview ? (
                            <img className="w-10 h-11 rounded-xl object-cover border border-slate-200 shrink-0" src={file.preview} alt="" />
                          ) : (
                            <div className={`w-10 h-11 rounded-xl border flex flex-col items-center justify-center shrink-0 ${meta.cls}`}>
                              <Icon className="w-4 h-4" />
                              <span className="text-[9px] font-black leading-none mt-0.5">{meta.label}</span>
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <strong className="text-xs sm:text-sm font-bold text-slate-900 truncate block" title={file.originalName}>
                              {getFileName(file)}
                            </strong>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 font-mono">
                              <span>{formatFileSize(file.size)}</span>
                              <span>·</span>
                              <span className="font-sans font-bold text-blue-600">Document {idx + 1}</span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isUploading}
                          title={`Remove ${file.originalName}`}
                          aria-label={`Remove ${file.originalName}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFile(file.id);
                          }}
                          className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 transition shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            <div className="pt-2 space-y-3">
              <button
                type="button"
                disabled={isUploading || files.length === 0}
                onClick={handleContinue}
                className="w-full py-3.5 px-6 rounded-2xl font-extrabold text-sm text-white bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 active:scale-[0.985] shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 transition-all disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isUploading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Preparing documents &amp; counting pages…</span>
                  </>
                ) : (
                  <>
                    <span>Continue to Print Settings</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1.5 text-center font-medium">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Private processing: files are removed automatically after printing finishes.</span>
              </p>
            </div>
          </section>
        ) : (
          /* Dedicated WhatsApp Upload Redirect Tab */
          <section className="pn-sheet pn-enter rounded-3xl p-4 sm:p-8 space-y-4 sm:space-y-6 text-center">
            <div className="flex flex-col items-center space-y-2.5 sm:space-y-3">
              <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-2xl sm:rounded-3xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center shadow-sm">
                <WhatsAppLogo className="w-8 h-8 sm:w-12 sm:h-12" />
              </div>

              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Official WhatsApp Print Desk
                </span>
                <h1 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight">
                  Send files via WhatsApp
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                  Already have your PDFs, Word docs, or photos inside a WhatsApp chat? Forward them directly to{' '}
                  <strong className="text-slate-800">{activeShop?.name || 'our shop'}</strong>.
                </p>
              </div>
            </div>

            {whatsappUrl && waDisplayNumber && (
              <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-2xl bg-slate-50 border border-slate-200">
                <Phone className="w-4 h-4 text-emerald-600" />
                <span className="text-xs sm:text-sm font-black font-mono text-slate-900">{waDisplayNumber}</span>
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:text-emerald-700 hover:border-emerald-300 transition"
                >
                  {copiedPhone ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedPhone ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            )}

            {loadingWhatsApp && (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                Loading your documents from WhatsApp and redirecting to Print Settings...
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 text-left">
              {[
                {
                  step: '1',
                  title: 'Open WhatsApp & send message',
                  desc: activeShop?.whatsapp_central_enabled
                    ? `Tap below and hit Send so our bot connects you to ${activeShop?.name || 'this shop'}.`
                    : 'Tap the button below to launch the shop WhatsApp thread.'
                },
                {
                  step: '2',
                  title: 'Send your documents',
                  desc: 'Send PDF, Word, Excel, PowerPoint, or images in the WhatsApp chat.'
                },
                {
                  step: '3',
                  title: 'Tap the return link',
                  desc: `Tap the link sent by our bot to return to ${activeShop?.name || 'this shop'}, pick settings & pay.`
                }
              ].map((item) => (
                <div key={item.step} className="p-3 sm:p-3.5 rounded-2xl bg-emerald-50/45 border border-emerald-200/70">
                  <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white text-xs font-black flex items-center justify-center mb-1.5 sm:mb-2">
                    {item.step}
                  </span>
                  <h2 className="text-xs font-extrabold text-slate-900">{item.title}</h2>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>

            {isCentralWaDisabledForShop ? (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                WhatsApp upload is not enabled on this shop&apos;s current plan. Please use the Upload Document tab to send files directly.
              </div>
            ) : whatsappUrl ? (
              <div className="sticky bottom-[76px] md:bottom-3 z-30 -mx-1 sm:mx-0 p-2.5 sm:p-3 rounded-2xl bg-white/95 backdrop-blur-md border border-emerald-200/90 shadow-lg shadow-emerald-950/10 space-y-1.5">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3.5 sm:py-4 px-5 sm:px-6 rounded-xl sm:rounded-2xl font-extrabold text-sm text-white bg-emerald-600 hover:bg-emerald-700 active:scale-[0.985] shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2.5 transition-all"
                >
                  <WhatsAppLogo className="w-5 h-5" />
                  <span>Open WhatsApp &amp; Send Documents</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
                <p className="text-[11px] text-slate-500">
                  Redirects safely to WhatsApp Web or WhatsApp App on your phone.
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                This shop has not published a WhatsApp number yet. Please use the Upload Document tab to send files directly.
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
