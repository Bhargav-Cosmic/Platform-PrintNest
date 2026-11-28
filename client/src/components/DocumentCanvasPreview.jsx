import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { computeSlotContentPlacementPt } from '../utils/printLayoutGeometry';

if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
}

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
  slot,
  marginPt,
  ptToPxScale = 0.5,
  pagesPerSheet = 1,
  scaling = 'fit',
  scalePercent = 100,
  className = '',
  style = {},
  onPageLoaded,
}) {
  const canvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [placementStyle, setPlacementStyle] = useState(null);
  const [imageNaturalSize, setImageNaturalSize] = useState(null);

  const isStoredPdf = Boolean(storedName && /\.pdf$/i.test(storedName));
  const isStoredImage = Boolean(storedName && /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(storedName));
  const isImageFile = isStoredPdf
    ? false
    : (isStoredImage || Boolean(previewUrl && (previewUrl.startsWith('data:image/') || (previewUrl.startsWith('blob:') && !storedName))));

  const effectiveUrl = storedName
    ? `/api/orders/preview/${storedName}`
    : previewUrl;

  // Compute placement dynamically for standalone uploaded images using exact shared geometry
  useEffect(() => {
    if (!isImageFile || !slot || !marginPt) return;
    const srcW = imageNaturalSize?.width || 595.28;
    const srcH = imageNaturalSize?.height || 841.89;
    try {
      const placed = computeSlotContentPlacementPt(
        srcW,
        srcH,
        slot,
        marginPt,
        scaling,
        scalePercent,
        pagesPerSheet
      );
      setPlacementStyle({
        left: `${placed.offsetLeftPt * ptToPxScale}px`,
        top: `${placed.offsetTopPt * ptToPxScale}px`,
        width: `${Math.max(1, placed.drawWidthPt * ptToPxScale)}px`,
        height: `${Math.max(1, placed.drawHeightPt * ptToPxScale)}px`,
      });
    } catch (_) {}
  }, [isImageFile, imageNaturalSize, slot, marginPt, ptToPxScale, scaling, scalePercent, pagesPerSheet]);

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

    if (!slot || !marginPt || !ptToPxScale) return;

    let isMounted = true;
    setLoading(true);
    setError(null);

    const renderPage = async () => {
      try {
        let pdfDoc;
        try {
          pdfDoc = await getPdfDocument(effectiveUrl);
        } catch (fetchErr) {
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

        // Keep upright document orientation (preserve native PDF page.rotate, never tilt sideways 90deg).
        const baseRotation = ((Number(page.rotate) || 0) % 360 + 360) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: baseRotation });

        // Compute EXACT placement inside this slot using the shared geometry engine (identical to pdfLayout.js!)
        const placed = computeSlotContentPlacementPt(
          baseViewport.width,
          baseViewport.height,
          slot,
          marginPt,
          scaling,
          scalePercent,
          pagesPerSheet
        );

        const drawWidthPx = Math.max(4, placed.drawWidthPt * ptToPxScale);
        const drawHeightPx = Math.max(4, placed.drawHeightPt * ptToPxScale);
        const pdfScale = drawWidthPx / baseViewport.width;
        const dpr = Math.min(2.5, Math.max(1.5, window.devicePixelRatio || 1.5));
        const renderViewport = page.getViewport({ scale: Math.max(0.1, pdfScale * dpr), rotation: baseRotation });

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch (_) {}
        }

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.round(drawWidthPx)}px`;
        canvas.style.height = `${Math.round(drawHeightPx)}px`;
        canvas.style.position = 'absolute';
        canvas.style.left = `${Math.round(placed.offsetLeftPt * ptToPxScale)}px`;
        canvas.style.top = `${Math.round(placed.offsetTopPt * ptToPxScale)}px`;

        const ctx = canvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);

        const task = page.render({
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;

        await task.promise;
        if (isMounted) {
          setLoading(false);
          if (onPageLoaded) onPageLoaded({ pageNumber: targetPage, totalPages });
        }
      } catch (err) {
        if (err?.name === 'RenderingCancelledException') return;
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
  }, [
    effectiveUrl,
    storedName,
    pageNumber,
    isImageFile,
    slot?.slotIndex,
    slot?.widthPt,
    slot?.heightPt,
    marginPt?.left,
    marginPt?.right,
    marginPt?.top,
    marginPt?.bottom,
    ptToPxScale,
    pagesPerSheet,
    scaling,
    scalePercent,
  ]);

  const grayscaleFilter = !isColor ? 'grayscale(100%) contrast(1.06)' : 'none';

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
        className={`relative overflow-hidden w-full h-full ${className}`}
        style={{ ...style, filter: grayscaleFilter }}
      >
        <img
          src={effectiveUrl}
          alt={`Page ${pageNumber}`}
          className="absolute object-contain pointer-events-none select-none"
          style={placementStyle || { inset: 0, width: '100%', height: '100%' }}
          loading="lazy"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) {
              setImageNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
            }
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
      className={`relative overflow-hidden w-full h-full ${className}`}
      style={{ ...style, filter: grayscaleFilter }}
    >
      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/85 z-10">
          <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-1" />
          <span className="text-[9px] font-mono text-slate-400">P.{pageNumber}</span>
        </div>
      )}

      {error ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center text-slate-400 text-xs">
          <span className="text-[10px] text-slate-500 font-semibold font-mono">Page {pageNumber}</span>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          className="pointer-events-none select-none block"
        />
      )}
    </div>
  );
}
