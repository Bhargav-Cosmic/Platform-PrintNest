import React from 'react';

/**
 * PrinttMe brand emblem + wordmark ("Printt" white/dark, "Me" blue).
 * Does not modify any URLs, storage keys, or agent protocols.
 */
export default function PrintMeLogo({
  size = 'md',
  dark = false,
  subtitle = null,
  badge = null,
  showWordmark = true,
  className = ''
}) {
  const iconSize = size === 'sm' ? 'w-9 h-9' : size === 'lg' ? 'w-11 h-11' : 'w-10 h-10 sm:w-11 sm:h-11';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-xl sm:text-2xl';

  return (
    <div className={`inline-flex items-center gap-2.5 sm:gap-3 min-w-0 max-w-full ${className}`}>
      <div className={`${iconSize} rounded-xl sm:rounded-2xl overflow-hidden bg-white border border-slate-200/90 shadow-sm shrink-0 flex items-center justify-center`}>
        <img
          src="/printme-logo.jpg?v=printtme"
          alt="PrinttMe"
          className="w-full h-full object-cover"
        />
      </div>
      {showWordmark && (
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`${textSize} font-black tracking-tight leading-tight ${dark ? 'text-white' : 'text-[#0B2252]'}`}>
              Printt<span className={dark ? 'text-sky-400' : 'text-[#0070F3]'}>Me</span>
            </span>
            {badge ? (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                {badge}
              </span>
            ) : null}
          </div>
          {subtitle ? (
            <span className={`block text-[9.5px] sm:text-[10px] font-bold tracking-wider uppercase whitespace-normal break-words leading-snug ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
              {subtitle}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
