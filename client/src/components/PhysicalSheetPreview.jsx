import React from 'react';
import DocumentCanvasPreview from './DocumentCanvasPreview';
import { computeSheetLayoutSpec } from '../utils/printLayoutGeometry';

export default function PhysicalSheetPreview({
  sheetIndex = 1,
  side = 'front', // 'front' | 'back' | 'single'
  duplexBinding = 'long', // 'long' | 'short'
  pagesPerSheet = 1,
  selectedPages = [],
  storedName = '',
  previewUrl = '',
  isColor = false,
  orientation = 'portrait',
  paperSize = 'A4',
  margins = 'default',
  scaling = 'fit',
  scalePercent = 100,
  zoomLevel = 1,
  viewMode = 'single',
  containerWidth = 800,
  className = '',
}) {
  const layout = computeSheetLayoutSpec({
    paperSize,
    orientation,
    pagesPerSheet,
    margins,
    scaling,
    scalePercent,
  });

  const isLandscape = layout.orientation === 'landscape';
  const pps = layout.pagesPerSheet;
  const safeContainerW = Number(containerWidth) || 800;
  const isBoth = viewMode === 'both';

  // Compute physical display pixel dimensions strictly from layout.aspectRatio (widthPt / heightPt)
  let sheetPxW;
  let sheetPxH;
  if (isLandscape) {
    const maxW = isBoth
      ? Math.max(150, Math.min(340, Math.floor((safeContainerW - 72) / 2)))
      : Math.max(240, Math.min(540, safeContainerW - 32));
    sheetPxW = Math.round(maxW * zoomLevel);
    sheetPxH = Math.round((maxW / layout.aspectRatio) * zoomLevel);
  } else {
    const maxW = isBoth
      ? Math.max(135, Math.min(275, Math.floor((safeContainerW - 72) / 2)))
      : Math.max(220, Math.min(370, safeContainerW - 32));
    sheetPxW = Math.round(maxW * zoomLevel);
    sheetPxH = Math.round((maxW / layout.aspectRatio) * zoomLevel);
  }

  const ptToPxScale = sheetPxW / layout.sheetWidthPt;

  // Map logical document pages onto this physical sheet side in strict slot order (left-to-right, top-to-bottom)
  let startOffset = 0;
  if (side === 'back') {
    startOffset = ((sheetIndex - 1) * 2 + 1) * pps;
  } else if (side === 'front') {
    startOffset = ((sheetIndex - 1) * 2) * pps;
  } else {
    startOffset = (sheetIndex - 1) * pps;
  }

  const sheetPageNumbers = layout.slots.map((_, i) => {
    const idx = startOffset + i;
    return idx < selectedPages.length ? selectedPages[idx] : null;
  });

  const sideLabel = side === 'back' ? 'Back Side' : side === 'front' ? 'Front Side' : `Sheet ${sheetIndex}`;
  const activePages = sheetPageNumbers.filter(Boolean);

  return (
    <div className={`flex flex-col items-center shrink-0 ${className}`}>
      {/* Clean Top Metadata Row (outside physical paper sheet so paper proportions stay 100% exact) */}
      <div className="flex items-center justify-between gap-2 w-full mb-1.5 px-0.5 text-[10px]">
        <span
          className={`px-2 py-0.5 rounded-md font-extrabold uppercase tracking-wider ${
            side === 'back'
              ? 'bg-violet-100 text-violet-800 border border-violet-200'
              : 'bg-blue-100 text-blue-800 border border-blue-200'
          }`}
        >
          {sideLabel}
        </span>
        <span className="text-slate-600 font-mono font-semibold">
          {layout.paperSize} · {isLandscape ? 'Landscape' : 'Portrait'} · {pps}-up ({layout.cols}×{layout.rows})
          {side === 'back' ? (duplexBinding === 'short' ? ' · Short-edge' : ' · Long-edge') : ''}
        </span>
      </div>

      {/* Physical Paper Sheet Container (Exact PDF sheetWidthPt : sheetHeightPt proportions) */}
      <div
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        data-testid="physical-sheet-frame"
        data-orientation={layout.orientation}
        data-pps={pps}
        data-grid={`${layout.cols}x${layout.rows}`}
        className="relative bg-white border border-slate-300 rounded-[4px] overflow-hidden select-none pointer-events-auto"
        style={{
          width: `${sheetPxW}px`,
          height: `${sheetPxH}px`,
          boxShadow: '0 10px 26px rgba(15, 23, 42, 0.11), 0 2px 6px rgba(15, 23, 42, 0.06)',
        }}
      >
        {layout.slots.map((slot, cellIdx) => {
          const docPageNum = sheetPageNumbers[cellIdx];
          const slotLeftPx = slot.xPt * ptToPxScale;
          const slotTopPx = slot.domYPt * ptToPxScale;
          const slotWidthPx = slot.widthPt * ptToPxScale;
          const slotHeightPx = slot.heightPt * ptToPxScale;

          if (docPageNum !== null) {
            return (
              <div
                key={cellIdx}
                data-testid={`sheet-slot-${cellIdx + 1}`}
                data-slot-state="filled"
                className="absolute overflow-hidden bg-white"
                style={{
                  left: `${slotLeftPx}px`,
                  top: `${slotTopPx}px`,
                  width: `${slotWidthPx}px`,
                  height: `${slotHeightPx}px`,
                  boxShadow: pps > 1 ? 'inset 0 0 0 1px rgba(148, 163, 184, 0.45)' : undefined,
                }}
              >
                <DocumentCanvasPreview
                  storedName={storedName}
                  previewUrl={previewUrl}
                  pageNumber={docPageNum}
                  isColor={isColor}
                  slot={slot}
                  marginPt={layout.marginPt}
                  ptToPxScale={ptToPxScale}
                  pagesPerSheet={pps}
                  scaling={layout.scaling}
                  scalePercent={layout.scalePercent}
                  className="w-full h-full"
                />

                {pps > 1 && (
                  <span className="absolute bottom-1 right-1 z-20 pointer-events-none bg-slate-900/75 text-white font-mono font-bold text-[8px] px-1.5 py-0.2 rounded-xs">
                    P.{docPageNum}
                  </span>
                )}
              </div>
            );
          }

          // Unoccupied N-up slot renders clearly with identical slot geometry so multi-page layout is unmistakable
          return (
            <div
              key={cellIdx}
              data-testid={`sheet-slot-${cellIdx + 1}`}
              data-slot-state="empty"
              className="absolute flex flex-col items-center justify-center bg-slate-50/85"
              style={{
                left: `${slotLeftPx}px`,
                top: `${slotTopPx}px`,
                width: `${slotWidthPx}px`,
                height: `${slotHeightPx}px`,
                padding: pps > 1 ? '4px' : '0px',
              }}
            >
              <div className="w-full h-full rounded-[3px] border border-dashed border-slate-300 bg-white/70 flex flex-col items-center justify-center text-center px-1">
                <span className="text-[9px] font-mono font-bold text-slate-400">
                  Slot {cellIdx + 1}
                </span>
                {pps <= 6 && (
                  <span className="text-[8px] font-semibold text-slate-400/90 mt-0.5">
                    Empty
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Subtle Bottom Caption */}
      <div className="flex items-center justify-between gap-2 w-full mt-1.5 px-0.5 text-[10px] text-slate-500 font-mono">
        <span>
          {activePages.length > 0
            ? (activePages.length === 1 ? `Page ${activePages[0]} (${pps} per sheet)` : `Pages ${activePages.join(', ')}`)
            : 'Blank Back Side'}
        </span>
        <span>
          {layout.scaling === 'custom'
            ? `${layout.scalePercent}%`
            : layout.scaling === 'actual'
              ? '100%'
              : layout.scaling === 'fill'
                ? 'Fill'
                : 'Fit'}
        </span>
      </div>
    </div>
  );
}
