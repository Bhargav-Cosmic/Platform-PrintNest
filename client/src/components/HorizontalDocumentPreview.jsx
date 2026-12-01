import React, { useEffect, useMemo, useRef, useState } from 'react';
import PhysicalSheetPreview from './PhysicalSheetPreview';
import { resolvePagesPerSheet } from '../utils/printLayoutGeometry';
import { ZoomIn, ZoomOut, Maximize2, Minimize2, ChevronLeft, ChevronRight, Eye } from 'lucide-react';

export default function HorizontalDocumentPreview({
  file,
  settings = {},
  selectedPages = [],
  className = '',
}) {
  const [viewMode, setViewMode] = useState('both');
  const [currentSheet, setCurrentSheet] = useState(1);
  const [zoomLevel, setZoomLevel] = useState(0.75);
  const [containerWidth, setContainerWidth] = useState(800);
  const scrollContainerRef = useRef(null);

  const isXerox = settings.printType === 'xerox';
  const isColor = !isXerox && settings.color === 'color';
  const isDuplex = ['double', 'double_long', 'double_short'].includes(settings.sides);
  const isLandscape = settings.orientation === 'landscape';
  const duplexBinding = settings.sides === 'double_short' ? 'short' : 'long';
  const pagesPerSheet = resolvePagesPerSheet(settings);
  const effectiveViewMode = isDuplex ? viewMode : 'single';

  const totalSheets = useMemo(() => {
    const pageCount = selectedPages.length || 1;
    return Math.max(1, Math.ceil(pageCount / (pagesPerSheet * (isDuplex ? 2 : 1))));
  }, [selectedPages.length, pagesPerSheet, isDuplex]);

  useEffect(() => {
    setCurrentSheet(1);
  }, [file?.storedName, file?.originalName, pagesPerSheet, isDuplex]);

  useEffect(() => {
    setCurrentSheet((sheet) => Math.min(sheet, totalSheets));
  }, [totalSheets]);

  useEffect(() => {
    const element = scrollContainerRef.current;
    if (!element) return undefined;

    const measure = () => setContainerWidth(element.clientWidth || 800);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }

    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const changeSheet = (delta) => {
    setCurrentSheet((sheet) => Math.max(1, Math.min(totalSheets, sheet + delta)));
    if (scrollContainerRef.current) scrollContainerRef.current.scrollLeft = 0;
  };

  const sheetPreviewProps = {
    sheetIndex: currentSheet,
    duplexBinding,
    pagesPerSheet,
    selectedPages,
    storedName: file?.storedName,
    previewUrl: file?.preview,
    isColor,
    orientation: settings.orientation || 'portrait',
    paperSize: settings.paperSize || 'A4',
    margins: settings.margins || 'default',
    scaling: settings.scaling || 'fit',
    scalePercent: settings.scalePercent || 100,
    zoomLevel,
    containerWidth,
  };

  const activePageRange = useMemo(() => {
    const pagesPerPhysicalSheet = pagesPerSheet * (isDuplex ? 2 : 1);
    const start = (currentSheet - 1) * pagesPerPhysicalSheet;
    const pages = selectedPages.slice(start, start + pagesPerPhysicalSheet);
    if (!pages.length) return 'No pages selected';
    const first = pages[0];
    const last = pages[pages.length - 1];
    const consecutive = pages.every((page, index) => index === 0 || page === pages[index - 1] + 1);
    if (first === last) return `Page ${first}`;
    if (consecutive) return `Pages ${first}–${last}`;
    return pages.length <= 4
      ? `Pages ${pages.join(', ')}`
      : `Pages ${pages.slice(0, 3).join(', ')}… (${pages.length} pages)`;
  }, [currentSheet, isDuplex, pagesPerSheet, selectedPages]);

  return (
    <section className={`w-full overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 ${className}`}>
      <div className="flex justify-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3 py-1 text-[11px] font-black uppercase tracking-wider text-blue-700">
          <Eye className="h-3.5 w-3.5 text-blue-600" />
          Live Preview
        </span>
      </div>

      <div className="mt-2 flex justify-center">
        {isDuplex ? (
          <div className="inline-flex max-w-full items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 text-[10px] font-bold sm:text-xs">
            {[
              ['front', 'Front Side'],
              ['back', 'Back Side'],
              ['both', 'View Both'],
            ].map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                aria-pressed={effectiveViewMode === mode}
                className={`whitespace-nowrap rounded-lg px-2 py-1.5 transition sm:px-3 ${
                  effectiveViewMode === mode
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-bold text-slate-600">
            Single-sided preview
          </span>
        )}
      </div>

      <div
        ref={scrollContainerRef}
        className="mt-3 w-full overflow-x-auto overscroll-x-contain rounded-xl border-y-2 border-blue-300 bg-[#eef4fc] px-2 py-3 scrollbar-thin"
        style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
      >
        <div className="flex w-max min-w-full items-start justify-center gap-2 sm:gap-3">
          {effectiveViewMode === 'both' ? (
            <>
              <PhysicalSheetPreview {...sheetPreviewProps} side="front" viewMode="both" />
              <PhysicalSheetPreview {...sheetPreviewProps} side="back" viewMode="both" />
            </>
          ) : (
            <PhysicalSheetPreview
              {...sheetPreviewProps}
              side={effectiveViewMode}
              viewMode="single"
            />
          )}
        </div>
      </div>

      <div className="mt-2 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => changeSheet(-1)}
          disabled={currentSheet <= 1}
          aria-label="Previous sheet"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-blue-200 hover:text-blue-700 disabled:opacity-35"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="rounded-full bg-blue-100 px-4 py-1 text-xs font-extrabold tabular-nums text-blue-700">
          {currentSheet} / {totalSheets}
        </span>
        <button
          type="button"
          onClick={() => changeSheet(1)}
          disabled={currentSheet >= totalSheets}
          aria-label="Next sheet"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-blue-200 hover:text-blue-700 disabled:opacity-35"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-center gap-2 border-t border-blue-100 pt-2">
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setZoomLevel((zoom) => Math.max(0.65, +(zoom - 0.15).toFixed(2)))}
            title="Zoom out"
            aria-label="Zoom out"
            disabled={zoomLevel <= 0.65}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-50 hover:text-blue-600 disabled:opacity-40"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[42px] text-center font-mono text-[10px] font-bold text-slate-700">
            {Math.round(zoomLevel * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoomLevel((zoom) => Math.min(1.6, +(zoom + 0.15).toFixed(2)))}
            title="Zoom in"
            aria-label="Zoom in"
            disabled={zoomLevel >= 1.6}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-50 hover:text-blue-600 disabled:opacity-40"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <span className="mx-0.5 h-4 w-px bg-slate-200" />
          <button
            type="button"
            onClick={() => setZoomLevel(0.75)}
            title="Fit page (75%)"
            aria-label="Fit page"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-50 hover:text-blue-600"
          >
            <Minimize2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setZoomLevel(1.25)}
            title="Fit width"
            aria-label="Fit width"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-50 hover:text-blue-600"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      <p className="mt-2 text-center text-[10px] leading-relaxed text-slate-500">
        {settings.paperSize || 'A4'} · {isLandscape ? 'Landscape' : 'Portrait'} ·{' '}
        {isColor ? 'Colour' : 'Black & White'} ·{' '}
        {settings.margins === 'minimum' ? 'Minimum Margin' : settings.margins === 'custom' ? 'Custom Margin' : 'Default Margin'} ·{' '}
        {isDuplex ? `Double-sided (${duplexBinding}-edge)` : 'Single-sided'} ·{' '}
        {pagesPerSheet} page{pagesPerSheet !== 1 ? 's' : ''}/sheet
        <span className="block font-semibold text-blue-700">
          {activePageRange} selected · Sheet {currentSheet} of {totalSheets}
        </span>
      </p>
    </section>
  );
}
