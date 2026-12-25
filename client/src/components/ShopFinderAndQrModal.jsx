import React, { useState, useEffect, useRef, useCallback } from 'react';
import jsQR from 'jsqr';
import {
  Search, QrCode, X, Camera, Upload, Store, MapPin, ArrowRight,
  CheckCircle2, AlertCircle, Loader2
} from 'lucide-react';
import { parseShopSlugFromInput } from '../utils/customerShopSession';

/**
 * Resolve a raw QR payload, shop URL, shop ID, or shop name into a verified shop object.
 */
async function resolveShopFromQuery(rawText) {
  const clean = String(rawText || '').trim();
  if (!clean) return null;

  const parsedSlug = parseShopSlugFromInput(clean);
  if (parsedSlug) {
    try {
      const res = await fetch(`/api/shops/${encodeURIComponent(parsedSlug)}`);
      const json = await res.json();
      if (res.ok && json?.success && json.data?.slug) {
        return json.data;
      }
    } catch (_) {}
  }

  try {
    const res = await fetch(`/api/shops/search?q=${encodeURIComponent(clean)}`);
    const json = await res.json();
    if (res.ok && json?.success && Array.isArray(json.data) && json.data.length > 0) {
      const exact = json.data.find(
        s => s.slug?.toLowerCase() === clean.toLowerCase() || s.id?.toLowerCase() === clean.toLowerCase()
      );
      return exact || json.data[0];
    }
  } catch (_) {}

  return null;
}

/**
 * Live Camera + Image Upload + Manual Entry QR Scanner Modal for PrinttMe shops.
 */
export function ShopQrScannerModal({ isOpen, onClose, onShopDetected }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const handledRef = useRef(false);

  const [cameraState, setCameraState] = useState('starting'); // starting | active | unavailable
  const [cameraError, setCameraError] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [scanFeedback, setScanFeedback] = useState('');

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try { t.stop(); } catch (_) {}
      });
      streamRef.current = null;
    }
  }, []);

  const handleDecodedPayload = useCallback(async (rawText) => {
    if (handledRef.current) return;
    handledRef.current = true;
    setResolving(true);
    setScanFeedback('');

    const shop = await resolveShopFromQuery(rawText);
    if (shop?.slug) {
      stopCamera();
      onShopDetected?.(shop);
      onClose?.();
    } else {
      handledRef.current = false;
      setResolving(false);
      setScanFeedback('Could not find a matching PrinttMe shop from that QR code. Try another QR or enter the Shop Name / ID.');
    }
  }, [onClose, onShopDetected, stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      handledRef.current = false;
      setScanFeedback('');
      setCameraError('');
      return;
    }

    let cancelled = false;
    handledRef.current = false;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setCameraError('Camera access is not supported in this browser. Upload a QR image or type the Shop ID below.');
        return;
      }
      setCameraState('starting');
      setCameraError('');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false
        });
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraState('active');

        const scanFrame = () => {
          if (cancelled || handledRef.current) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState >= 2 && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'dontInvert' });
              if (code?.data) {
                void handleDecodedPayload(code.data);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };
        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (!cancelled) {
          setCameraState('unavailable');
          setCameraError('Camera permission denied or no camera found. You can upload a QR photo or enter the Shop Name / ID below.');
        }
      }
    }

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, stopCamera, handleDecodedPayload]);

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanFeedback('');
    setResolving(true);
    try {
      const img = new Image();
      const url = URL.createObjectURL(file);
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);
      if (code?.data) {
        handledRef.current = false;
        await handleDecodedPayload(code.data);
      } else {
        setResolving(false);
        setScanFeedback('No QR code detected in that image. Please try a clearer photo.');
      }
    } catch (_) {
      setResolving(false);
      setScanFeedback('Could not read the selected image file.');
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handledRef.current = false;
    await handleDecodedPayload(manualInput.trim());
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs animate-fade-in"
    >
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden text-slate-900">
        <div className="px-5 py-4 bg-gradient-to-r from-blue-600 to-indigo-700 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">Scan Shop QR Code</h3>
              <p className="text-[11px] text-blue-100 truncate">Point camera at a PrinttMe counter QR</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
            aria-label="Close QR scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Live Camera Viewport */}
          <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center border border-slate-200">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
            />
            <canvas ref={canvasRef} className="hidden" />

            {cameraState === 'active' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
              </div>
            )}

            {cameraState === 'starting' && (
              <div className="text-center text-white space-y-2 p-4">
                <Loader2 className="w-7 h-7 animate-spin mx-auto text-blue-400" />
                <p className="text-xs font-semibold text-slate-200">Starting camera…</p>
              </div>
            )}

            {cameraState === 'unavailable' && (
              <div className="text-center text-slate-200 space-y-2.5 p-5">
                <Camera className="w-8 h-8 mx-auto text-slate-400" />
                <p className="text-xs leading-relaxed text-slate-300">{cameraError}</p>
              </div>
            )}

            {resolving && (
              <div className="absolute inset-0 bg-slate-900/75 flex flex-col items-center justify-center text-white gap-2">
                <Loader2 className="w-7 h-7 animate-spin text-emerald-400" />
                <span className="text-xs font-bold">Opening shop…</span>
              </div>
            )}
          </div>

          {scanFeedback && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{scanFeedback}</span>
            </div>
          )}

          {/* Upload QR Image Alternative */}
          <div className="flex items-center justify-between gap-2">
            <label className="flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold cursor-pointer transition min-h-[44px]">
              <Upload className="w-4 h-4 text-blue-600" />
              <span>Scan from QR Photo</span>
              <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
            </label>
          </div>

          {/* Manual Shop ID / Link Fallback */}
          <form onSubmit={handleManualSubmit} className="space-y-2 pt-2 border-t border-slate-100">
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Or Enter Shop Name / ID / Link
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="e.g. mahesh-xeroxx or shop_..."
                className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none min-h-[44px]"
              />
              <button
                type="submit"
                disabled={resolving || !manualInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-extrabold transition shrink-0 min-h-[44px]"
              >
                Open
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

/**
 * Search Print Shops by Name, ID, Slug, or City with integrated QR Scanner trigger.
 */
export function ShopSearchBox({
  onSelectShop,
  onOpenQrScanner,
  placeholder = 'Search shop by name, ID, or city...',
  initialValue = '',
  selectedShop = null,
  onClearSelected = null
}) {
  const [query, setQuery] = useState(initialValue);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    setQuery(initialValue);
  }, [initialValue]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/shops/search?q=${encodeURIComponent(query.trim())}`);
        const json = await res.json();
        if (!cancelled && res.ok && json?.success) {
          setResults(Array.isArray(json.data) ? json.data : []);
        }
      } catch (_) {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const handleChoose = (shop) => {
    setOpen(false);
    setQuery(shop.name || shop.slug);
    onSelectShop?.(shop);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-center gap-1.5 bg-slate-50 p-1.5 rounded-2xl border border-slate-200 focus-within:border-blue-500 focus-within:bg-white transition">
        <div className="pl-2.5 text-slate-400 shrink-0">
          <Search className="w-4 h-4 text-blue-600" />
        </div>
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (selectedShop && onClearSelected) onClearSelected();
          }}
          placeholder={placeholder}
          aria-label="Search shop by name or ID"
          className="flex-1 min-w-0 px-1.5 py-2 text-xs font-semibold !bg-transparent !border-0 focus:!outline-none text-slate-900 placeholder:text-slate-400 min-h-[38px]"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              if (onClearSelected) onClearSelected();
              setOpen(true);
            }}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
            aria-label="Clear shop search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        {onOpenQrScanner && (
          <button
            type="button"
            onClick={onOpenQrScanner}
            className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition shrink-0 min-h-[38px]"
            title="Scan Shop QR Code"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Scan QR</span>
          </button>
        )}
      </div>

      {selectedShop?.slug && (
        <div className="mt-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-bold text-emerald-950 truncate">{selectedShop.name}</span>
            <span className="text-[10px] font-mono text-emerald-700 truncate">({selectedShop.slug})</span>
          </div>
          {onClearSelected && (
            <button
              type="button"
              onClick={() => { setQuery(''); onClearSelected(); }}
              className="text-[11px] font-bold text-emerald-800 hover:underline shrink-0"
            >
              Change
            </button>
          )}
        </div>
      )}

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white rounded-2xl border border-slate-200 shadow-xl z-40 max-h-64 overflow-y-auto divide-y divide-slate-100">
          {loading ? (
            <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <span>Searching shops…</span>
            </div>
          ) : results.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">
              No matching shops found. Try a different name, shop ID, or scan the shop QR.
            </div>
          ) : (
            results.map((s) => (
              <button
                key={s.id || s.slug}
                type="button"
                onClick={() => handleChoose(s)}
                className="w-full px-3.5 py-2.5 text-left hover:bg-blue-50/70 flex items-center justify-between gap-3 transition"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {s.logo ? (
                    <img src={s.logo} alt="" className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0" />
                  ) : (
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-500 truncate flex items-center gap-1.5">
                      <span className="font-mono text-[10px] text-slate-400">{s.slug}</span>
                      {s.city && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-0.5 truncate">
                            <MapPin className="w-3 h-3 shrink-0" /> {s.city}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                    s.open ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                  }`}>
                    {s.open ? 'Open' : 'Closed'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
