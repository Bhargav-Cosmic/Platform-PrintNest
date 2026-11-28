import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';

// Ensure the PDF worker is configured properly with local worker and CDN fallback
if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
}

// Global in-memory cache of loaded PDF documents to avoid duplicate network fetches
const pdfDocCache = new Map();

async function getPdfDocument(url) {
  if (pdfDocCache.has(url)) {
    return pdfDocCache.get(url);
  }
  const loadingTask = pdfjsLib.getDocument({
    url,
    cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/',
    cMapPacked: true,
  });
  const promise = loadingTask.promise.catch((err) => {
    pdfDocCache.delete(url);
    throw err;
  });
  pdfDocCache.set(url, promise);
  return promise;
}

export default function DocumentCanvasPreview({
  storedName,
  previewUrl,
  pageNumber = 1,
  isColor = false,
  orientation = 'portrait',
  pagesPerSheet = 1,
  scaling = 'fit',
  layoutKey = '',
  className = '',
  style = {},
  onPageLoaded
}) {
  const canvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Accurate file type resolution: stored PDFs are always rendered via canvas
  const isStoredPdf = Boolean(storedName && /\.pdf$/i.test(storedName));
  const isStoredImage = Boolean(storedName && /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(storedName));
  const isImageFile = isStoredPdf
    ? false
    : (isStoredImage || Boolean(previewUrl && (previewUrl.startsWith('data:image/') || (previewUrl.startsWith('blob:') && !storedName))));

  const effectiveUrl = storedName
    ? `/api/orders/preview/${storedName}`
    : previewUrl;

  useEffect(() => {
    if (!effectiveUrl) {
      setLoading(false);
      return;
    }

    if (isImageFile) {
      setLoading(false);
      setError(null);
      if (onPageLoaded) onPageLoaded({ pageNumber: 1, totalPages: 1 });
      return;
    }

    let isMounted = true;
    setLoading(true);
    setError(null);

    const renderPage = async () => {
      try {
        let pdfDoc;
        try {
          pdfDoc = await getPdfDocument(effectiveUrl);
        } catch (fetchErr) {
          // If the main document failed and we have a storedName, try extracting the single page from server
          if (storedName) {
            const singlePageUrl = `/api/orders/preview/${storedName}/page/${pageNumber}`;
            pdfDoc = await getPdfDocument(singlePageUrl);
          } else {
            throw fetchErr;
          }
        }
        if (!isMounted) return;

        const totalPages = pdfDoc.numPages;
        const targetPage = totalPages === 1 ? 1 : Math.max(1, Math.min(totalPages, Number(pageNumber) || 1));
        const page = await pdfDoc.getPage(targetPage);
        if (!isMounted) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const container = canvas.parentElement;
        const rect = container ? container.getBoundingClientRect() : { width: 160, height: 226 };
        const availableW = Math.max(40, rect.width || 160);
        const availableH = Math.max(40, rect.height || 226);

        // Get unscaled viewport
        const baseRotation = ((Number(page.rotate) || 0) % 360 + 360) % 360;
        const initialViewport = page.getViewport({ scale: 1, rotation: baseRotation });
        const rotatedViewport = page.getViewport({ scale: 1, rotation: (baseRotation + 90) % 360 });
        const normalScale = Math.min(availableW / initialViewport.width, availableH / initialViewport.height);
        const rotatedScale = Math.min(availableW / rotatedViewport.width, availableH / rotatedViewport.height);
        // Match pdfLayout.js imposition 1:1: keep 1-up upright in the chosen orientation;
        // rotate multi-page N-up cells only when rotating gains >5% area inside the sub-cell.
        const nupCount = Number(pagesPerSheet) || 1;
        const shouldAutoRotate = nupCount > 1 && rotatedScale > normalScale * 1.05;
        const rotation = shouldAutoRotate ? (baseRotation + 90) % 360 : baseRotation;
        const scale = scaling === 'fill'
          ? (shouldAutoRotate
            ? Math.max(availableW / rotatedViewport.width, availableH / rotatedViewport.height)
            : Math.max(availableW / initialViewport.width, availableH / initialViewport.height))
          : (shouldAutoRotate ? rotatedScale : normalScale);
        const viewport = page.getViewport({ scale: Math.max(0.2, scale), rotation });

        // Cancel previous render if still in progress
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch (_) {}
        }

        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0); // Reset transform
        ctx.scale(dpr, dpr);

        const renderContext = {
          canvasContext: ctx,
          viewport: viewport,
        };

        const task = page.render(renderContext);
        renderTaskRef.current = task;

        await task.promise;
        if (isMounted) {
          setLoading(false);
          if (onPageLoaded) onPageLoaded({ pageNumber: targetPage, totalPages });
        }
      } catch (err) {
        if (err?.name === 'RenderingCancelledException') {
          return;
        }
        console.warn('[DocumentCanvasPreview] Render note:', err.message);
        if (isMounted) {
          setError(err.message || 'Render error');
          setLoading(false);
        }
      }
    };

    renderPage();

    return () => {
      isMounted = false;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (_) {}
      }
    };
  }, [effectiveUrl, pageNumber, isImageFile, orientation, pagesPerSheet, scaling, layoutKey]);

  const grayscaleFilter = !isColor ? 'grayscale(100%) contrast(1.1)' : 'none';

  if (!effectiveUrl) {
    return (
      <div className={`flex items-center justify-center text-slate-300 text-xs ${className}`} style={style}>
        No document
      </div>
    );
  }

  if (isImageFile) {
    return (
      <div
        className={`relative flex items-center justify-center overflow-hidden w-full h-full ${className}`}
        style={{ ...style, filter: grayscaleFilter }}
      >
        <img
          src={effectiveUrl}
          alt={`Page ${pageNumber}`}
          className="max-w-full max-h-full object-contain pointer-events-none select-none"
          loading="lazy"
          onLoad={() => {
            setLoading(false);
            if (onPageLoaded) onPageLoaded({ pageNumber: 1, totalPages: 1 });
          }}
          onError={() => {
            setLoading(false);
            setError('Image load error');
          }}
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden w-full h-full ${className}`}
      style={{ ...style, filter: grayscaleFilter }}
    >
      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 z-10 animate-pulse">
          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-1"></div>
          <span className="text-[9px] font-mono text-slate-400">Loading page {pageNumber}...</span>
        </div>
      )}

      {error ? (
        <div className="flex flex-col items-center justify-center p-2 text-center text-slate-400 text-xs">
          <span className="text-base mb-1">📄</span>
          <span className="text-[10px] text-slate-500 font-medium">Page {pageNumber}</span>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          className="shadow-2xs rounded-xs pointer-events-none select-none max-w-full max-h-full"
        />
      )}
    </div>
  );
}
