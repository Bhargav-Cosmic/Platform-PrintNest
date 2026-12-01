import React from 'react';
import DocumentCanvasPreview from './DocumentCanvasPreview';
import { computeSheetLayoutSpec } from '../utils/printLayoutGeometry';
import { RectangleHorizontal, RectangleVertical } from 'lucide-react';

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
      ? Math.max(180, Math.min(340, Math.floor((safeContainerW - 72) / 2)))
      : Math.max(240, Math.min(540, safeContainerW - 32));
    sheetPxW = Math.round(maxW * zoomLevel);
    sheetPxH = Math.round((maxW / layout.aspectRatio) * zoomLevel);
  } else {
    const maxW = isBoth
      ? Math.max(180, Math.min(275, Math.floor((safeContainerW - 72) / 2)))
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

  const activePages = sheetPageNumbers.filter(Boolean);
  const activePagesAreConsecutive = activePages.every((page, index) => (
    index === 0 || page === activePages[index - 1] + 1
  ));
  const pageReference = activePages.length === 0
    ? 'Blank'
    : activePages.length === 1
      ? `P.${activePages[0]}`
      : activePagesAreConsecutive
        ? `P.${activePages[0]}–${activePages[activePages.length - 1]}`
        : `P.${activePages.join(', ')}`;
  const sideTitle = side === 'back' ? 'Back' : side === 'front' ? 'Front' : `Sheet ${sheetIndex}`;
  const scaleLabel = layout.scaling === 'custom'
    ? `${layout.scalePercent}%`
    : layout.scaling === 'actual'
      ? '100%'
      : layout.scaling === 'fill'
        ? 'Fill'
        : 'Fit';

  return (
    <div className={`flex flex-col items-center shrink-0 ${className}`} style={{ width: `${sheetPxW}px` }}>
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
        <div className="pointer-events-none absolute inset-x-1 top-1 z-10 flex items-start justify-between gap-1">
          <span className="inline-flex min-w-0 items-center gap-1 truncate rounded-full border border-blue-200 bg-white/95 px-1.5 py-0.5 text-[8px] font-bold text-blue-800 shadow-sm sm:px-2 sm:text-[10px]">
            {isLandscape
              ? <RectangleHorizontal className="h-3 w-3 shrink-0" />
              : <RectangleVertical className="h-3 w-3 shrink-0" />}
            {layout.orientation}
          </span>
          <span className="shrink-0 rounded-full border border-slate-200 bg-white/95 px-1.5 py-0.5 text-[8px] font-bold text-slate-700 shadow-sm sm:px-2 sm:text-[10px]">
            {isColor ? 'Color' : 'B&W'}
          </span>
        </div>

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

        <div className="pointer-events-none absolute inset-x-1 bottom-1 z-10 flex items-center justify-between gap-1">
          <span className="max-w-[75%] truncate rounded-full border border-blue-200 bg-white/95 px-1.5 py-0.5 text-[8px] font-extrabold text-blue-800 shadow-sm sm:px-2 sm:text-[10px]">
            {sideTitle} ({pageReference})
          </span>
          <span className="shrink-0 rounded-full border border-slate-200 bg-white/95 px-1.5 py-0.5 text-[8px] font-bold text-slate-700 shadow-sm sm:px-2 sm:text-[10px]">
            {scaleLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
