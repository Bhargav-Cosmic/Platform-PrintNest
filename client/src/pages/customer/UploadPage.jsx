import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import { createDefaultSettings, formatFileSize, getFileName } from '../../utils/order';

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

function createFileId(file) {
  return `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function UploadPage() {
  const { shopSlug } = useParams();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [shop, setShop] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [files, setFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) setShop(data.data);
      })
      .catch(console.error);
  }, [shopSlug]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      files.forEach((f) => {
        if (f.preview) URL.revokeObjectURL(f.preview);
      });
    };
  }, []);

  const cleanWhatsapp = (shop?.phone || '').replace(/[^0-9]/g, '');
  const whatsappUrl = cleanWhatsapp
    ? `https://wa.me/${cleanWhatsapp.length === 10 ? `91${cleanWhatsapp}` : cleanWhatsapp}?text=Hi%20${encodeURIComponent(shop?.name || 'Smart Printing')}`
    : null;

  const processSelectedFiles = (selectedFiles) => {
    if (!selectedFiles || selectedFiles.length === 0) return;
    setErrorMessage('');

    // Check file size
    const oversizedFiles = selectedFiles.filter((file) => file.size > MAX_FILE_SIZE);
    if (oversizedFiles.length > 0) {
      setErrorMessage(`These files exceed the 500 MB limit: ${oversizedFiles.map((f) => f.name).join(', ')}`);
      return;
    }

    // Check supported formats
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
        fileInstance: file, // Keep file for formData upload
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
    // Reset input value so selecting the same file triggers change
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

  const openFileDialog = (e) => {
    e?.stopPropagation();
    if (isUploading) return;
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const removeFile = (id) => {
    setFiles((previousFiles) => {
      const removed = previousFiles.find((file) => file.id === id);
      if (removed?.preview) URL.revokeObjectURL(removed.preview);
      return previousFiles.filter((file) => file.id !== id);
    });
  };

  const handleContinue = async () => {
    if (files.length === 0) {
      setErrorMessage('Please select at least one document to proceed.');
      return;
    }

    setIsUploading(true);
    setErrorMessage('');

    const formData = new FormData();
    formData.append('shopId', shop?.id || shopSlug || 'shop_smart_print');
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

      // Prepare serializable files for React Router history state (NO raw DOM File objects)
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

  const getFormatBadge = (name = '') => {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (['pdf'].includes(ext)) return { label: 'PDF', color: '#ef4444', bg: '#fef2f2' };
    if (['doc', 'docx', 'dot', 'dotx', 'odt'].includes(ext)) return { label: 'DOC', color: '#2563eb', bg: '#eff6ff' };
    if (['ppt', 'pptx', 'pps', 'ppsx', 'odp'].includes(ext)) return { label: 'PPT', color: '#f97316', bg: '#fff7ed' };
    if (['xls', 'xlsx', 'xlsm', 'csv', 'ods'].includes(ext)) return { label: 'XLS', color: '#10b981', bg: '#ecfdf5' };
    if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return { label: 'IMG', color: '#8b5cf6', bg: '#f5f3ff' };
    return { label: 'FILE', color: '#64748b', bg: '#f8fafc' };
  };

  return (
    <div className="upload-page modern-upload-page pb-24 md:pb-12 bg-slate-50 min-h-screen">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <main className="upload-container modern-upload-container max-w-2xl mx-auto px-4 pt-6">
        {/* Top Stepper Nav */}
        <div className="upload-top-nav flex items-center justify-between mb-4">
          <button
            className="back-button modern-back-btn inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-blue-600"
            type="button"
            disabled={isUploading}
            onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}`)}
          >
            ← Back to Shop
          </button>

          <div className="modern-stepper flex items-center gap-1.5 text-xs font-bold">
            <span className="step-badge active px-2.5 py-1 rounded-full bg-blue-600 text-white shadow-sm">
              Step 1: Upload
            </span>
            <span className="text-slate-300">›</span>
            <span className="step-badge px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">
              Step 2: Settings
            </span>
            <span className="text-slate-300">›</span>
            <span className="step-badge px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">
              Step 3: Pay &amp; Print
            </span>
          </div>
        </div>

        <div className="upload-content modern-upload-card brand-card bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-sm">
          <div className="upload-card-header text-center mb-6">
            <h1 className="modern-page-title text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
              Upload Documents
            </h1>
            <p className="modern-page-subtitle text-xs md:text-sm text-slate-500 mt-1 max-w-md mx-auto">
              Select or drop your files below. We'll count printable pages and let you configure print options next.
            </p>
          </div>

          {shop?.availability && (!shop.availability.open || !shop.availability.accepting_orders) && (
            <div className="mb-5 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-3">
              <span className="text-lg">🕒</span>
              <div>
                <strong>{shop.availability.status_banner}</strong>
                <p className="text-[11px] text-amber-700 mt-0.5">
                  {shop.availability.hours_today ? `Today's hours: ${shop.availability.hours_today}. ` : ''}
                  You can prepare documents and customize settings; the shop will print them upon opening.
                </p>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-center justify-between">
              <span>⚠️ {errorMessage}</span>
              <button type="button" onClick={() => setErrorMessage('')} className="text-red-500 hover:text-red-800 ml-2">×</button>
            </div>
          )}

          {/* Interactive Drag & Drop Upload Zone (Using robust DIV with onClick, NOT label) */}
          <div
            className={`modern-dropzone cursor-pointer select-none ${isDragging ? 'drag-over' : ''} ${isUploading ? 'uploading opacity-60 pointer-events-none' : ''}`}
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
          >
            <div className="dropzone-inner text-center pointer-events-none">
              <div className="dropzone-icon-circle mb-3 mx-auto">
                <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              </div>

              <h3 className="dropzone-title text-base font-extrabold text-slate-900 mb-2">
                {isDragging ? 'Drop files here to upload' : 'Click to browse or drag & drop files'}
              </h3>

              <div className="supported-formats-pills flex items-center justify-center gap-1.5 flex-wrap mb-2">
                <span className="format-tag pdf">PDF</span>
                <span className="format-tag word">Word (DOC/DOCX)</span>
                <span className="format-tag ppt">PowerPoint (PPT/PPTX)</span>
                <span className="format-tag excel">Excel (XLS/XLSX)</span>
                <span className="format-tag img">JPG &amp; PNG</span>
              </div>

              <p className="dropzone-limits text-xs text-slate-400">
                Up to {MAX_FILES} files · Maximum 500 MB per file
              </p>
            </div>
          </div>

          {/* Hidden file input placed outside dropzone to eliminate click event bubbling, without the heavy Windows Custom Files filter */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            disabled={isUploading}
            onChange={handleFileChange}
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'none' }}
          />

          {/* WhatsApp Direct Upload Alternative Box */}
          {whatsappUrl && (
            <div className="modern-whatsapp-box mt-4">
              <div className="wa-box-content">
                <div className="wa-icon-wrap text-2xl">
                  💬
                </div>
                <div className="wa-text-wrap">
                  <h4 className="text-xs font-bold text-emerald-900">Prefer WhatsApp?</h4>
                  <p className="text-[11px] text-emerald-700">Send files to {shop?.name || 'the shop'}'s official WhatsApp for instant print queuing.</p>
                </div>
              </div>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="wa-upload-action-btn text-xs font-extrabold"
              >
                Open WhatsApp
              </a>
            </div>
          )}

          {/* Selected Files List */}
          {files.length > 0 && (
            <section className="modern-file-list mt-6" aria-live="polite">
              <div className="file-list-header flex items-center justify-between mb-3 pb-2 border-b border-slate-200">
                <div>
                  <h3 className="file-list-title text-sm font-extrabold text-slate-900">
                    Selected Documents ({files.length})
                  </h3>
                  <span className="file-list-sub text-xs text-slate-500">
                    {formatFileSize(files.reduce((acc, f) => acc + (f.size || 0), 0))} total
                  </span>
                </div>

                <button
                  type="button"
                  className="clear-all-btn text-xs font-bold text-red-600 hover:text-red-700 hover:bg-red-50 px-2 py-1 rounded-md"
                  disabled={isUploading}
                  onClick={() => {
                    if (window.confirm('Remove all selected files?')) {
                      files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
                      setFiles([]);
                    }
                  }}
                  title="Remove all files"
                >
                  Clear all
                </button>
              </div>

              <div className="file-cards-scroll space-y-2 max-h-64 overflow-y-auto pr-1">
                {files.map((file, idx) => {
                  const badge = getFormatBadge(file.originalName);
                  return (
                    <article className="modern-file-card flex items-center justify-between p-3 rounded-xl bg-white border border-slate-200" key={file.id}>
                      <div className="file-card-left flex items-center gap-3 min-w-0 flex-1">
                        {file.preview ? (
                          <img className="modern-file-thumb w-10 h-11 rounded-lg object-cover flex-shrink-0" src={file.preview} alt="" />
                        ) : (
                          <div
                            className="modern-format-badge w-10 h-11 rounded-lg border flex items-center justify-center text-[10px] font-black flex-shrink-0"
                            style={{ color: badge.color, backgroundColor: badge.bg, borderColor: badge.color + '40' }}
                          >
                            {badge.label}
                          </div>
                        )}

                        <div className="modern-file-details min-w-0 flex-1">
                          <strong className="modern-file-name text-xs md:text-sm font-bold text-slate-900 truncate block" title={file.originalName}>
                            {getFileName(file)}
                          </strong>
                          <div className="modern-file-meta text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span>{formatFileSize(file.size)}</span>
                            <span>•</span>
                            <span className="font-semibold text-blue-600">Doc #{idx + 1}</span>
                          </div>
                        </div>
                      </div>

                      <button
                        className="modern-file-remove w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 font-bold transition-all text-sm ml-2"
                        type="button"
                        disabled={isUploading}
                        title={`Remove ${file.originalName}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFile(file.id);
                        }}
                      >
                        ✕
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          <div className="mt-6 space-y-3">
            <button
              className="continue-button w-full py-3.5 rounded-xl font-extrabold text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
              disabled={isUploading || files.length === 0}
              onClick={handleContinue}
            >
              {isUploading ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Preparing Documents &amp; Counting Pages…</span>
                </>
              ) : (
                <>
                  <span>Continue to Print Settings</span>
                  <span className="text-base">→</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-slate-400 text-center font-medium">
              🔒 Your documents are private, end-to-end encrypted, and auto-deleted immediately after printing.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
