import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import PhysicalSheetPreview from './PhysicalSheetPreview';
import { resolvePagesPerSheet } from '../utils/printLayoutGeometry';
import { ZoomIn, ZoomOut, Maximize2, Minimize2, ChevronLeft, ChevronRight, Hand } from 'lucide-react';

export default function HorizontalDocumentPreview({
  file,
  settings = {},
  selectedPages = [],
  className = '',
}) {
  const [viewMode, setViewMode] = useState('both'); // 'front' | 'back' | 'both'
  const [currentSheet, setCurrentSheet] = useState(1);
  const [zoomLevel, setZoomLevel] = useState(1.0);
  const [isDragging, setIsDragging] = useState(false);
  const [containerWidth, setContainerWidth] = useState(800);

  const scrollContainerRef = useRef(null);
  const sheetRefs = useRef({});

  // Physics momentum refs
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const initialScrollLeftRef = useRef(0);
  const lastXRef = useRef(0);
  const lastTimeRef = useRef(0);
  const velocityRef = useRef(0);
  const animFrameRef = useRef(null);
  const hasMovedRef = useRef(false);

  const isXerox = settings.printType === 'xerox';
  const isColor = isXerox ? false : settings.color === 'color';
  const isDuplex = settings.sides === 'double' || settings.sides === 'double_long' || settings.sides === 'double_short';
  const isLandscape = settings.orientation === 'landscape';
  const duplexBinding = settings.sides === 'double_short' ? 'short' : 'long';

  const pps = resolvePagesPerSheet(settings);

  // Total printable physical sheets
  const totalSheets = useMemo(() => {
    const pageCount = selectedPages.length || 1;
    const pagesPerPhysicalSheet = isDuplex ? pps * 2 : pps;
    return Math.max(1, Math.ceil(pageCount / pagesPerPhysicalSheet));
  }, [selectedPages.length, isDuplex, pps]);

  // Keep currentSheet clamped and reset scroll offset when sheet count shrinks
  useEffect(() => {
    if (currentSheet > totalSheets) {
      setCurrentSheet(totalSheets);
    }
    if (totalSheets === 1 && scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft = 0;
    }
  }, [totalSheets, currentSheet]);

  // Measure container width dynamically to adapt sheet sizes responsively
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const measure = () => {
      setContainerWidth(el.clientWidth || 800);
    };
    measure();

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure);

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measure);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  // Smoothly scroll to a target sheet without clipping the left edge
  const scrollToSheet = useCallback((sheetNum) => {
    const clamped = Math.max(1, Math.min(totalSheets, sheetNum));
    setCurrentSheet(clamped);
    const targetEl = sheetRefs.current[clamped];
    const container = scrollContainerRef.current;
    if (targetEl && container) {
      // Calculate offset relative to inner scrollable space
      const targetLeft = targetEl.offsetLeft - 32;
      container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  }, [totalSheets]);

  // Unified Hand Grab Drag Handlers with Velocity Inertia
  const handlePointerDown = (e) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    if (e.target.closest('button, input, select, a')) return;

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    setIsDragging(true);
    hasMovedRef.current = false;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    initialScrollLeftRef.current = container.scrollLeft;
    lastXRef.current = e.clientX;
    lastTimeRef.current = performance.now();
    velocityRef.current = 0;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) {}
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const deltaX = e.clientX - startXRef.current;
    const deltaY = Math.abs(e.clientY - startYRef.current);

    // If movement is mostly horizontal, prevent page vertical scroll during drag
    if (Math.abs(deltaX) > 4 && Math.abs(deltaX) > deltaY) {
      hasMovedRef.current = true;
      e.preventDefault();
    }

    const now = performance.now();
    const dt = now - lastTimeRef.current;
    if (dt > 8) {
      const dx = e.clientX - lastXRef.current;
      velocityRef.current = dx / dt;
      lastXRef.current = e.clientX;
      lastTimeRef.current = now;
    }

    container.scrollLeft = initialScrollLeftRef.current - deltaX;
  };

  const handlePointerUp = (e) => {
    if (!isDragging) return;
    setIsDragging(false);

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (_) {}

    // Apply inertia / momentum decay on release
    const container = scrollContainerRef.current;
    if (!container) return;

    let v = velocityRef.current;
    if (Math.abs(v) > 0.15) {
      const step = () => {
        if (!scrollContainerRef.current || Math.abs(v) < 0.03) return;
        scrollContainerRef.current.scrollLeft -= v * 16;
        v *= 0.90; // Natural smooth friction
        animFrameRef.current = requestAnimationFrame(step);
      };
      animFrameRef.current = requestAnimationFrame(step);
    }
  };

  // Track active sheet on scroll
  const handleScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const containerCenter = container.scrollLeft + container.clientWidth / 2;

    let closestSheet = 1;
    let closestDistance = Infinity;

    for (let s = 1; s <= totalSheets; s++) {
      const el = sheetRefs.current[s];
      if (el) {
        const sheetCenter = el.offsetLeft + el.clientWidth / 2;
        const distance = Math.abs(containerCenter - sheetCenter);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestSheet = s;
        }
      }
    }

    if (closestSheet !== currentSheet) {
      setCurrentSheet(closestSheet);
    }
  };

  // Mouse wheel horizontal scroll support
  const handleWheel = (e) => {
    if (!scrollContainerRef.current) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && !e.shiftKey) {
      scrollContainerRef.current.scrollLeft += e.deltaY;
    }
  };

  const getSheetPageLabel = (s) => {
    if (!selectedPages.length) return `Sheet ${s}`;
    if (!isDuplex) {
      const startIdx = (s - 1) * pps;
      const endIdx = Math.min(selectedPages.length - 1, startIdx + pps - 1);
      if (startIdx >= selectedPages.length) return `Sheet ${s}`;
      const firstP = selectedPages[startIdx];
      const lastP = selectedPages[endIdx];
      return firstP === lastP ? `p.${firstP}` : `p.${firstP}–${lastP}`;
    } else {
      const startIdx = (s - 1) * 2 * pps;
      const endIdx = Math.min(selectedPages.length - 1, startIdx + 2 * pps - 1);
      if (startIdx >= selectedPages.length) return `Sheet ${s}`;
      const firstP = selectedPages[startIdx];
      const lastP = selectedPages[endIdx];
      return firstP === lastP ? `p.${firstP}` : `p.${firstP}–${lastP}`;
    }
  };

  // Zoom handlers
  const handleZoomIn = () => setZoomLevel((z) => Math.min(1.6, +(z + 0.15).toFixed(2)));
  const handleZoomOut = () => setZoomLevel((z) => Math.max(0.65, +(z - 0.15).toFixed(2)));
  const handleFitPage = () => setZoomLevel(1.0);
  const handleFitWidth = () => setZoomLevel(1.25);

  const prevSheet = () => scrollToSheet(currentSheet - 1);
  const nextSheet = () => scrollToSheet(currentSheet + 1);

  // Active view mode
  const effectiveViewMode = !isDuplex ? 'single' : viewMode;

  return (
    <div className={`w-full bg-blue-50/50 border border-blue-200/90 rounded-2xl p-3 sm:p-5 space-y-3.5 shadow-xs ${className}`}>
      {/* Top Header Controls: Title Badge, Hand Swipe Notice, and Front/Back/Both Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-blue-700 uppercase tracking-wider bg-white px-3 py-1 rounded-full border border-blue-200 shadow-2xs">
            <span>🔍</span>
            <span>LIVE PREVIEW</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200/90 px-2.5 py-0.5 rounded-full shadow-2xs">
            <Hand className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
            <span>Scroll with hand or swipe</span>
          </span>
          <span className="text-[10px] text-slate-500 font-mono hidden md:inline">
            {selectedPages.length} doc page{selectedPages.length !== 1 ? 's' : ''} ({totalSheets} physical sheet{totalSheets !== 1 ? 's' : ''})
          </span>
        </div>

        {/* Duplex View Toggle Pills */}
        {isDuplex ? (
          <div className="inline-flex items-center bg-white p-0.5 rounded-xl border border-blue-200 shadow-2xs text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setViewMode('front')}
              className={`px-3 py-1 rounded-lg transition-all ${
                effectiveViewMode === 'front'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              • Front Side
            </button>
            <button
              type="button"
              onClick={() => setViewMode('back')}
              className={`px-3 py-1 rounded-lg transition-all ${
                effectiveViewMode === 'back'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              • Back Side
            </button>
            <button
              type="button"
              onClick={() => setViewMode('both')}
              className={`px-3 py-1 rounded-lg transition-all ${
                effectiveViewMode === 'both'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              • View Both
            </button>
          </div>
        ) : (
          <div className="text-[10px] font-bold text-slate-600 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
            Single-sided Print
          </div>
        )}
      </div>

      {/* Main Horizontal Scrollable Paper Viewport with Hand Dragging */}
      <div
        ref={scrollContainerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onScroll={handleScroll}
        onWheel={handleWheel}
        className={`w-full overflow-x-auto py-4 px-3 sm:px-6 flex items-center ${totalSheets === 1 && zoomLevel <= 1 ? 'justify-center' : 'justify-start'} rounded-2xl bg-slate-200/65 border border-slate-200/90 shadow-inner scrollbar-thin select-none touch-pan-x transition-colors ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={{
          touchAction: 'pan-y',
          scrollPadding: '0 1.5rem',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div className="flex items-center justify-center gap-5 sm:gap-7 min-w-max">
          {Array.from({ length: totalSheets }, (_, idx) => {
            const sheetNum = idx + 1;
            const isCurrent = sheetNum === currentSheet;

            return (
              <div
                key={sheetNum}
                ref={(el) => (sheetRefs.current[sheetNum] = el)}
                className={`flex flex-col items-center gap-2.5 p-3.5 rounded-2xl transition-colors duration-200 shrink-0 ${
                  isCurrent
                    ? 'bg-white/95 ring-2 ring-blue-500/70 shadow-md'
                    : 'bg-white/55 border border-slate-200/60 hover:bg-white/75'
                }`}
              >
                {/* Sheet Badge */}
                <div className="flex items-center justify-between w-full px-1">
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md ${
                      isCurrent
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    Sheet {sheetNum} of {totalSheets}
                  </span>
                  <span className="text-[9.5px] font-mono font-bold text-slate-500">
                    {getSheetPageLabel(sheetNum)}
                  </span>
                </div>

                {/* Sheet Content Rendering */}
                {effectiveViewMode === 'both' ? (
                  // Side-by-side Front & Back
                  <div className="flex items-center gap-3 sm:gap-4 flex-nowrap shrink-0">
                    <div className="flex flex-col items-center shrink-0">
                      <PhysicalSheetPreview
                        sheetIndex={sheetNum}
                        side="front"
                        duplexBinding={duplexBinding}
                        pagesPerSheet={pps}
                        selectedPages={selectedPages}
                        storedName={file?.storedName}
                        previewUrl={file?.preview}
                        isColor={isColor}
                        orientation={settings.orientation || 'portrait'}
                        paperSize={settings.paperSize || 'A4'}
                        margins={settings.margins || 'default'}
                        scaling={settings.scaling || 'fit'}
                        scalePercent={settings.scalePercent || 100}
                        zoomLevel={zoomLevel}
                        viewMode="both"
                        containerWidth={containerWidth}
                      />
                    </div>

                    {/* Central Duplex Spine / Binding Fold Indicator */}
                    <div className="h-52 w-px bg-slate-300 border-r border-dashed border-slate-400 flex flex-col items-center justify-center shrink-0">
                      <span className="bg-white border border-slate-300 text-[8px] font-mono font-bold text-slate-500 px-1 py-0.5 rounded-xs transform -rotate-90 whitespace-nowrap shadow-2xs">
                        {duplexBinding === 'short' ? 'FLIP SHORT' : 'FLIP LONG'}
                      </span>
                    </div>

                    <div className="flex flex-col items-center">
                      <PhysicalSheetPreview
                        sheetIndex={sheetNum}
                        side="back"
                        duplexBinding={duplexBinding}
                        pagesPerSheet={pps}
                        selectedPages={selectedPages}
                        storedName={file?.storedName}
                        previewUrl={file?.preview}
                        isColor={isColor}
                        orientation={settings.orientation || 'portrait'}
                        paperSize={settings.paperSize || 'A4'}
                        margins={settings.margins || 'default'}
                        scaling={settings.scaling || 'fit'}
                        scalePercent={settings.scalePercent || 100}
                        zoomLevel={zoomLevel}
                        viewMode="both"
                        containerWidth={containerWidth}
                      />
                    </div>
                  </div>
                ) : (
                  // Single View (Front or Back)
                  <PhysicalSheetPreview
                    sheetIndex={sheetNum}
                    side={effectiveViewMode}
                    duplexBinding={duplexBinding}
                    pagesPerSheet={pps}
                    selectedPages={selectedPages}
                    storedName={file?.storedName}
                    previewUrl={file?.preview}
                    isColor={isColor}
                    orientation={settings.orientation || 'portrait'}
                    paperSize={settings.paperSize || 'A4'}
                    margins={settings.margins || 'default'}
                    scaling={settings.scaling || 'fit'}
                    scalePercent={settings.scalePercent || 100}
                    zoomLevel={zoomLevel}
                    viewMode="single"
                    containerWidth={containerWidth}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Interactive Horizontal Filmstrip Carousel: Click or Hand Swipe */}
      <div className="w-full overflow-x-auto py-1 px-1 scrollbar-thin">
        <div className="flex items-center gap-2 min-w-max pb-1">
          {Array.from({ length: totalSheets }, (_, idx) => {
            const sheetNum = idx + 1;
            const isActive = sheetNum === currentSheet;
            const pageLabel = getSheetPageLabel(sheetNum);
            return (
              <button
                key={sheetNum}
                type="button"
                onClick={() => scrollToSheet(sheetNum)}
                className={`flex flex-col items-center justify-center px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-all shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm scale-105'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/50'
                }`}
                title={`Jump to Sheet ${sheetNum} (${pageLabel})`}
              >
                <span className="font-bold text-[11px]">
                  Sheet {sheetNum}
                </span>
                <span className={`text-[9.5px] font-mono ${isActive ? 'text-blue-100' : 'text-slate-400'}`}>
                  {pageLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Navigation, Sheet Pagination & Zoom Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-blue-200/60">
        {/* Left: Zoom Controls */}
        <div className="flex items-center gap-1 bg-white p-0.5 rounded-xl border border-slate-200 shadow-2xs">
          <button
            type="button"
            onClick={handleZoomOut}
            title="Zoom Out"
            disabled={zoomLevel <= 0.65}
            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-blue-600 hover:bg-slate-50 rounded-lg disabled:opacity-40 transition"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono font-bold text-[10px] text-slate-700 px-1.5">
            {Math.round(zoomLevel * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            title="Zoom In"
            disabled={zoomLevel >= 1.6}
            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-blue-600 hover:bg-slate-50 rounded-lg disabled:opacity-40 transition"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-slate-200 mx-0.5"></div>
          <button
            type="button"
            onClick={handleFitPage}
            title="Fit to Page"
            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-blue-600 hover:bg-slate-50 rounded-lg transition"
          >
            <Minimize2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={handleFitWidth}
            title="Fit to Width"
            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-blue-600 hover:bg-slate-50 rounded-lg transition"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>

        {/* Center: Stepper (‹ Sheet 1 / 3 ›) */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={prevSheet}
            disabled={currentSheet <= 1}
            title="Previous Sheet"
            className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold text-sm flex items-center justify-center hover:bg-slate-100 disabled:opacity-30 shadow-2xs transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-bold text-slate-800 bg-white border border-slate-200 px-3 py-1 rounded-lg font-mono shadow-2xs">
            Sheet {currentSheet} of {totalSheets}
          </span>
          <button
            type="button"
            onClick={nextSheet}
            disabled={currentSheet >= totalSheets}
            title="Next Sheet"
            className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold text-sm flex items-center justify-center hover:bg-slate-100 disabled:opacity-30 shadow-2xs transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Quick Spec Tag */}
        <div className="text-[10px] text-slate-600 bg-white px-2.5 py-1 rounded-lg border border-slate-200 font-medium hidden sm:block">
          {settings.paperSize || 'A4'} · {isLandscape ? 'Landscape' : 'Portrait'} · {pps} pps
        </div>
      </div>

      {/* Bottom Summary Breadcrumb */}
      <p className="text-[10.5px] text-center text-slate-600 leading-tight pt-1">
        <span className="font-semibold text-slate-800">{settings.paperSize || 'A4'}</span> ·{' '}
        <span>{isLandscape ? 'Landscape' : 'Portrait'}</span> ·{' '}
        <span>{isColor ? 'Colour' : 'Black & White'}</span> ·{' '}
        <span>
          {settings.margins === 'minimum' ? 'Minimum Margins' : settings.margins === 'custom' ? 'Custom Margins' : 'Default Margins'}
        </span> ·{' '}
        <span>{isDuplex ? 'Double-sided' : 'Single-sided'}</span> ·{' '}
        <span>{pps} page{pps !== 1 ? 's' : ''}/sheet</span> ·{' '}
        <span className="text-blue-700 font-mono font-semibold">
          (Sheet {currentSheet} of {totalSheets} · {selectedPages.length} doc pages selected)
        </span>
      </p>
    </div>
  );
}
