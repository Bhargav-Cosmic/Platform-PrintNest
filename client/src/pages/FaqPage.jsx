import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Printer, ArrowLeft, Search, X, ChevronDown, HelpCircle,
  Phone, Mail, ArrowRight, CheckCircle2, ShieldCheck, Zap
} from 'lucide-react';
import { ALL_FAQS, FAQ_CATEGORIES } from '../data/landingFaqs';

export default function FaqPage() {
  const [openFaq, setOpenFaq] = useState(null);
  const [faqSearchQuery, setFaqSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [allExpanded, setAllExpanded] = useState(false);

  const toggleFaq = (index) => {
    setOpenFaq(openFaq === index ? null : index);
  };

  const filteredFaqs = useMemo(() => {
    let result = ALL_FAQS;
    if (selectedCategory !== 'all') {
      result = result.filter(f => f.category === selectedCategory);
    }
    if (faqSearchQuery.trim()) {
      const q = faqSearchQuery.toLowerCase().trim();
      result = result.filter(f => f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q));
    }
    return result;
  }, [selectedCategory, faqSearchQuery]);

  const toggleAllFaqs = () => {
    if (allExpanded) {
      setOpenFaq(null);
      setAllExpanded(false);
    } else {
      setAllExpanded(true);
      setOpenFaq('all');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-blue-600 selection:text-white antialiased overflow-x-hidden">
      {/* Top Header (Unpacked, Free-Spaced & Clean) */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 sm:h-20 flex items-center justify-between">
          {/* Brand Logo only on left for clean breathing room */}
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 group-hover:scale-105 transition-all">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xl font-black text-slate-900 tracking-tight">
                Print<span className="text-blue-600">Nest</span>
              </span>
              <span className="hidden sm:inline-block ml-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Knowledge Base
              </span>
            </div>
          </Link>

          {/* Clean Action Buttons on right */}
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="px-3 py-1.5 text-xs font-bold text-slate-700 hover:text-blue-600 transition"
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className="px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs font-black text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition"
            >
              Register Shop
            </Link>
          </div>
        </div>
      </header>

      {/* Sub-header Navigation (Free-Spaced Breadcrumb Bar below Navbar) */}
      <div className="bg-white border-b border-slate-200/60 shadow-2xs">
        <div className="max-w-4xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 font-bold text-slate-600 hover:text-blue-600 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>← Back to Home</span>
          </Link>
          <span className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/80">
            100 Verified FAQs
          </span>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-3 sm:px-6 py-8 sm:py-14 space-y-6 sm:space-y-8">
        {/* Title Block */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-extrabold">
            <HelpCircle className="w-3.5 h-3.5 text-blue-600" />
            <span>Complete Knowledge Base • 100 Questions</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
            Frequently Asked Questions
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto">
            Explore comprehensive answers regarding customer ordering, print options, desktop agent pairing, file safety, and shop management.
          </p>
        </div>

        {/* Controls Card */}
        <div className="bg-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200/90 shadow-xs space-y-3 sm:space-y-4">
          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={faqSearchQuery}
                onChange={(e) => setFaqSearchQuery(e.target.value)}
                placeholder="Search across all 100 questions (e.g. duplex, UPI, PDF, agent)..."
                className="w-full pl-10 pr-9 py-2.5 rounded-xl sm:rounded-2xl bg-slate-50 border border-slate-200 text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              {faqSearchQuery && (
                <button
                  type="button"
                  onClick={() => setFaqSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={toggleAllFaqs}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition flex items-center justify-center gap-1.5 shrink-0"
            >
              <span>{allExpanded ? 'Collapse All' : 'Expand All'}</span>
            </button>
          </div>

          {/* Category Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none pt-0.5">
            {FAQ_CATEGORIES.map((cat) => {
              const isActive = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 shrink-0 ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                    isActive ? 'bg-blue-700 text-white' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Results Summary */}
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 px-1 pt-1 border-t border-slate-100">
            <span>Showing {filteredFaqs.length} of 100 questions</span>
            {(selectedCategory !== 'all' || faqSearchQuery) && (
              <button
                type="button"
                onClick={() => { setSelectedCategory('all'); setFaqSearchQuery(''); }}
                className="text-blue-600 hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        {/* Questions Accordion */}
        <div className="space-y-2.5 sm:space-y-3">
          {filteredFaqs.length > 0 ? (
            filteredFaqs.map((faq, idx) => {
              const isOpen = allExpanded || openFaq === idx;
              return (
                <div
                  key={faq.q}
                  className="bg-white rounded-xl sm:rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs hover:border-slate-300 transition"
                >
                  <button
                    type="button"
                    onClick={() => toggleFaq(idx)}
                    className="w-full p-4 sm:p-5 text-left font-bold text-xs sm:text-sm text-slate-900 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3">
                      <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-lg bg-slate-100 text-slate-500 text-[10px] sm:text-[11px] font-black flex items-center justify-center font-mono shrink-0">
                        {idx + 1}
                      </span>
                      <span className="leading-snug">{faq.q}</span>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${
                        isOpen ? 'rotate-180 text-blue-600' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-4 sm:px-6 pb-4 sm:pb-5 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3 bg-slate-50/30">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
              <HelpCircle className="w-8 h-8 text-slate-300 mx-auto" />
              <h4 className="text-sm font-bold text-slate-800">No matching questions found</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Try searching for another keyword or reset your filter.
              </p>
              <button
                type="button"
                onClick={() => { setSelectedCategory('all'); setFaqSearchQuery(''); }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-blue-600 bg-blue-50 border border-blue-200 hover:bg-blue-100"
              >
                Show All 100 Questions
              </button>
            </div>
          )}
        </div>

        {/* Bottom Help Contact Card */}
        <div className="p-6 rounded-3xl bg-white border border-slate-200/90 shadow-xs text-center space-y-4">
          <h3 className="text-base sm:text-lg font-black text-slate-900">Still have a question?</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Our merchant onboarding and support team is ready to assist you directly via phone or WhatsApp.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            <a
              href="tel:+919876543210"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold hover:bg-blue-100 transition"
            >
              <Phone className="w-4 h-4 text-blue-600" />
              <span>+91 98765 43210</span>
            </a>
            <a
              href="mailto:support@printnest.local"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-purple-50 border border-purple-200 text-purple-700 text-xs font-bold hover:bg-purple-100 transition"
            >
              <Mail className="w-4 h-4 text-purple-600" />
              <span>support@printnest.local</span>
            </a>
          </div>
        </div>
      </main>

      {/* Simple Footer */}
      <footer className="bg-slate-950 text-white py-8 border-t border-slate-800 text-center text-xs text-slate-500">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-blue-500" />
            <span className="font-bold text-slate-300">PrintNest Cloud Printing SaaS</span>
          </div>
          <div>
            &copy; {new Date().getFullYear()} PrintNest. All 100 Knowledge Base entries verified.
          </div>
        </div>
      </footer>
    </div>
  );
}
