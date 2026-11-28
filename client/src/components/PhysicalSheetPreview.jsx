import React from 'react';
import DocumentCanvasPreview from './DocumentCanvasPreview';

// Orientation-aware N-up grid definitions matching pdfLayout.js
const NUP_GRID_LANDSCAPE = {
  1: { cols: 1, rows: 1 },
  2: { cols: 2, rows: 1 },
  3: { cols: 3, rows: 1 },
  4: { cols: 2, rows: 2 },
  6: { cols: 3, rows: 2 },
  8: { cols: 4, rows: 2 },
  9: { cols: 3, rows: 3 },
  16: { cols: 4, rows: 4 },
};
const NUP_GRID_PORTRAIT = {
  1: { cols: 1, rows: 1 },
  2: { cols: 1, rows: 2 },
  3: { cols: 1, rows: 3 },
  4: { cols: 2, rows: 2 },
  6: { cols: 2, rows: 3 },
  8: { cols: 2, rows: 4 },
  9: { cols: 3, rows: 3 },
  16: { cols: 4, rows: 4 },
};

// Standard paper dimension ratios (Width / Height)
const PAPER_RATIOS = {
  A4: 210 / 297,
  A3: 297 / 420,
  A5: 148 / 210,
  Letter: 216 / 279,
  Legal: 216 / 356,
};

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
  const isLandscape = orientation === 'landscape';
  const pps = Number(pagesPerSheet) || 1;
  const gridTable = isLandscape ? NUP_GRID_LANDSCAPE : NUP_GRID_PORTRAIT;
  const grid = gridTable[pps] || NUP_GRID_PORTRAIT[1];

  // Intelligently calculate base dimensions so both sheets fit side-by-side without left-edge clipping
  const isBoth = viewMode === 'both';
  const availablePerSheet = isBoth
    ? Math.max(170, Math.min(380, Math.floor(((Number(containerWidth) || 800) - 80) / 2)))
    : Math.max(240, Math.min(460, (Number(containerWidth) || 800) - 64));

  const baseShort = availablePerSheet;
  const ratio = PAPER_RATIOS[paperSize] || PAPER_RATIOS.A4;
  const baseLong = Math.round(baseShort / ratio);

  // Apply landscape and zoom multiplier
  const sheetWidth = Math.round((isLandscape ? baseLong : baseShort) * zoomLevel);
  const sheetHeight = Math.round((isLandscape ? baseShort : baseLong) * zoomLevel);

  // Margin spacing matched to pdfLayout.js & PrintNestPrinter.cs
  let paddingPx = (pps === 1 && scaling === 'actual' && margins === 'default') ? 0 : 8;
  if (margins === 'minimum') paddingPx = 4;
  if (margins === 'none') paddingPx = 0;
  if (margins === 'custom') paddingPx = 12;

  // Calculate pages belonging to this physical sheet side
  // In single-sided mode: sheetIndex 1 has items 0..(pps-1)
  // In duplex mode:
  //   Physical sheet 1 front has items 0..(pps-1)
  //   Physical sheet 1 back has items pps..(2*pps - 1)
  //   Physical sheet 2 front has items (2*pps)..(3*pps - 1), etc.
  let startOffset = 0;
  if (side === 'back') {
    startOffset = ((sheetIndex - 1) * 2 + 1) * pps;
  } else if (side === 'front') {
    startOffset = ((sheetIndex - 1) * 2) * pps;
  } else {
    // Single sided
    startOffset = (sheetIndex - 1) * pps;
  }

  const sheetPageNumbers = Array.from({ length: pps }).map((_, i) => {
    const idx = startOffset + i;
    return idx < selectedPages.length ? selectedPages[idx] : null;
  });

  const sideLabel = side === 'back' ? 'BACK SIDE' : side === 'front' ? 'FRONT SIDE' : 'SHEET';
  const hasPages = sheetPageNumbers.some((p) => p !== null);

  return (
    <div className={`flex flex-col items-center shrink-0 ${className}`}>
      {/* Physical Paper Sheet Frame */}
      <div
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        className="relative bg-white border-2 border-slate-300/80 rounded-md shadow-md flex flex-col justify-between overflow-hidden transition-all duration-200 select-none pointer-events-auto"
        style={{
          width: `${sheetWidth}px`,
          height: `${sheetHeight}px`,
          boxShadow: '0 6px 18px rgba(15, 23, 42, 0.09), 0 1px 3px rgba(15, 23, 42, 0.05)',
        }}
      >
        {/* Top Header Strip inside sheet */}
        <div className="flex items-center justify-between px-2 py-1 bg-slate-50/90 border-b border-slate-200/70 text-[9px] font-bold text-slate-600 z-10 shrink-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`px-1.5 py-0.2 rounded-xs text-[8px] font-extrabold uppercase tracking-wider ${
                side === 'back'
                  ? 'bg-purple-100 text-purple-700 border border-purple-200'
                  : 'bg-blue-100 text-blue-700 border border-blue-200'
              }`}
            >
              {sideLabel}
            </span>
            <span className="text-slate-400 font-mono">
              {orientation === 'landscape' ? 'Landscape' : 'Portrait'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[8px]">
            {side === 'back' && (
              <span className="text-purple-600 bg-purple-50 px-1 rounded-xs">
                {duplexBinding === 'short' ? 'Flip Short ↔' : 'Flip Long ↕'}
              </span>
            )}
            <span className="text-slate-500">{paperSize}</span>
          </div>
        </div>

        {/* Printable Margins & N-Up Grid Container */}
        <div
          className="w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden"
          style={{
            padding: `${paddingPx}px`,
          }}
        >
          <div
            className="w-full h-full min-h-0 min-w-0 grid gap-1.5 p-1 rounded-xs bg-slate-50/40 border border-dashed border-slate-200/60"
            style={{
              gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))`,
              transform:
                scaling === 'custom'
                  ? `scale(${Math.min(1.4, Math.max(0.6, (Number(scalePercent) || 100) / 100))})`
                  : undefined,
              transformOrigin: 'center center',
            }}
          >
            {sheetPageNumbers.map((docPageNum, cellIdx) => {
              if (docPageNum !== null) {
                return (
                  <div
                    key={cellIdx}
                    className="relative min-h-0 min-w-0 w-full h-full bg-white border border-slate-200 rounded-xs shadow-2xs overflow-hidden flex flex-col justify-between p-0.5 group hover:border-blue-400 transition"
                  >
                    {/* Page Content Rendering via Canvas / Image */}
                    <div className="w-full flex-1 min-h-0 min-w-0 flex items-center justify-center overflow-hidden">
                      <DocumentCanvasPreview
                        storedName={storedName}
                        previewUrl={previewUrl}
                        pageNumber={docPageNum}
                        isColor={isColor}
                        orientation={orientation}
                        pagesPerSheet={pps}
                        scaling={scaling}
                        layoutKey={`${orientation}-${pps}-${paperSize}-${scaling}-${zoomLevel}-${viewMode}`}
                        className="w-full h-full"
                      />
                    </div>

                    {/* Small Page Number Badge */}
                    <div className="absolute top-1 left-1 z-20 pointer-events-none">
                      <span className="bg-slate-900/75 text-white font-mono font-bold text-[8px] px-1 py-0.2 rounded-xs shadow-xs">
                        P.{docPageNum}
                      </span>
                    </div>
                  </div>
                );
              }

              // Empty cell beyond document end
              return (
                <div
                  key={cellIdx}
                  className="border border-dotted border-slate-200 bg-slate-50/50 rounded-xs flex flex-col items-center justify-center p-1 text-slate-300"
                >
                  <span className="text-[9px] font-mono select-none">—</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Footer Strip inside sheet */}
        <div className="flex items-center justify-between px-2 py-0.5 bg-slate-50/80 border-t border-slate-200/60 text-[8px] font-medium text-slate-500 z-10 shrink-0">
          <span>
            {hasPages
              ? `Pages: ${sheetPageNumbers.filter(Boolean).map((p) => `P.${p}`).join(', ')}`
              : 'Blank Sheet'}
          </span>
          <span className="font-mono">
            {scaling === 'custom'
              ? `${scalePercent}%`
              : scaling === 'actual'
                ? 'Actual (100%)'
                : scaling === 'fill'
                  ? 'Fill Sheet'
                  : 'Fit to Paper'}
          </span>
        </div>
      </div>
    </div>
  );
}
