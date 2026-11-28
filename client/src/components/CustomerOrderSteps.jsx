import React from 'react';
import { Check } from 'lucide-react';

const STEPS = [
  { num: 1, label: 'Upload', short: 'Upload' },
  { num: 2, label: 'Settings', short: 'Settings' },
  { num: 3, label: 'Bill & Pay', short: 'Pay' },
  { num: 4, label: 'Track', short: 'Track' }
];

export default function CustomerOrderSteps({ currentStep = 1 }) {
  return (
    <nav aria-label="Order progress" className="w-full">
      <ol className="flex items-center justify-between gap-1.5 sm:gap-2 bg-white border border-slate-200/90 rounded-2xl px-3 sm:px-4 py-2 shadow-2xs">
        {STEPS.map((step, idx) => {
          const isDone = step.num < currentStep;
          const isActive = step.num === currentStep;
          return (
            <React.Fragment key={step.num}>
              <li className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-black flex items-center justify-center shrink-0 transition-transform duration-200 ${
                    isDone
                      ? 'bg-emerald-600 text-white'
                      : isActive
                      ? 'bg-blue-600 text-white ring-4 ring-blue-100'
                      : 'bg-slate-100 text-slate-500 border border-slate-200'
                  }`}
                >
                  {isDone ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : step.num}
                </span>
                <span
                  className={`text-[11px] sm:text-xs font-bold whitespace-nowrap ${
                    isDone
                      ? 'text-emerald-800'
                      : isActive
                      ? 'text-slate-900 font-extrabold'
                      : 'text-slate-400'
                  }`}
                >
                  <span className="hidden sm:inline">{step.label}</span>
                  <span className="sm:hidden">{step.short}</span>
                </span>
              </li>
              {idx < STEPS.length - 1 && (
                <li aria-hidden="true" className="flex-1 min-w-[12px] sm:min-w-[18px]">
                  <div className={`h-0.5 rounded-full transition-colors duration-300 ${isDone ? 'bg-emerald-500' : 'bg-slate-200'}`} />
                </li>
              )}
            </React.Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
