import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Printer, ArrowRight, CheckCircle2, Upload, FileText,
  CreditCard, Clock, ShieldCheck, Sparkles, Phone, Mail,
  ChevronDown, HelpCircle, Layers, Award, Zap, Laptop, Store,
  X, Menu, ExternalLink, UserCheck, Check, Cpu, HardDrive
} from 'lucide-react';
import { ALL_FAQS } from '../data/landingFaqs';

export default function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(null);

  const toggleFaq = (index) => {
    setOpenFaq(openFaq === index ? null : index);
  };

  // Top 5 essential FAQs for the landing page
  const topFiveFaqs = ALL_FAQS.slice(0, 5);

  const steps = [
    {
      step: '01',
      title: 'Scan QR & Upload',
      desc: 'Scan the counter QR with your phone camera and upload any document — PDF, Word, PPT, or Images.',
      icon: Upload,
      tag: 'Zero Pendrives'
    },
    {
      step: '02',
      title: 'Select Print Options',
      desc: 'Customize Black & White or Color, Single or Double-Sided, paper size, and spiral binding.',
      icon: Layers,
      tag: 'Live Sheet Preview'
    },
    {
      step: '03',
      title: 'View Itemized Bill',
      desc: 'Get a transparent bill with exact per-page rates and volume discounts calculated automatically.',
      icon: FileText,
      tag: 'No Hidden Fees'
    },
    {
      step: '04',
      title: 'Pay Online or at Desk',
      desc: 'Pay cash directly at the counter or scan the shop UPI QR code for instant payment.',
      icon: CreditCard,
      tag: 'Cash & UPI'
    },
    {
      step: '05',
      title: 'Track & Collect',
      desc: 'Watch real-time printing progress on your phone and collect your finished prints instantly.',
      icon: CheckCircle2,
      tag: 'Instant Pickup'
    }
  ];

  const services = [
    {
      title: 'B&W Xerox & Laser',
      desc: 'Ultra-fast monochrome laser printing for notes, assignments, reports, and bills.',
      rate: 'From ₹2.00 / page',
      icon: Printer,
      color: 'bg-slate-900 text-white'
    },
    {
      title: 'High-Res Color Print',
      desc: 'Vibrant color printing on 100 GSM and glossy photo paper for presentations & posters.',
      rate: 'From ₹10.00 / page',
      icon: Sparkles,
      color: 'bg-blue-600 text-white'
    },
    {
      title: 'Binding & Finishing',
      desc: 'Spiral soft binding, corner stapling, and gold-foiled project thesis hardcover binding.',
      rate: 'From ₹35.00 / book',
      icon: Layers,
      color: 'bg-purple-600 text-white'
    },
    {
      title: 'Gloss Lamination',
      desc: 'Heavy-gauge heat lamination for certificates, ID cards, badges, and menus.',
      rate: 'From ₹20.00 / sheet',
      icon: ShieldCheck,
      color: 'bg-emerald-600 text-white'
    }
  ];

  const supportedPrinters = [
    { name: 'Xerox', series: 'WorkCentre & VersaLink', badge: 'Production Copiers' },
    { name: 'Canon', series: 'imageRUNNER & LBP', badge: 'Laser Multifunction' },
    { name: 'HP', series: 'LaserJet Enterprise', badge: 'High-Speed Laser' },
    { name: 'Epson', series: 'EcoTank & WorkForce', badge: 'InkTank & Business' },
    { name: 'Konica Minolta', series: 'bizhub Digital Press', badge: 'Commercial Digital' },
    { name: 'Brother', series: 'HL Series Heavy-Duty', badge: 'Duplex Monochrome' }
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-blue-600 selection:text-white antialiased">
      {/* ─── 1. TOP NAVBAR ────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-18 sm:h-20 flex items-center justify-between">
          {/* Brand Logo */}
          <Link to="/" className="flex items-center gap-2.5 sm:gap-3 group">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/25 group-hover:scale-105 transition-all">
              <Printer className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div>
              <span className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight block leading-tight">
                Print<span className="text-blue-600">Nest</span>
              </span>
              <span className="block text-[9.5px] sm:text-[10px] font-bold tracking-widest uppercase text-slate-500">
                Cloud Printing SaaS
              </span>
            </div>
          </Link>

          {/* Desktop Nav Links */}
          <nav className="hidden lg:flex items-center gap-7 text-xs sm:text-sm font-bold text-slate-600">
            <Link to="/" className="text-blue-600 hover:text-blue-700 transition">Home</Link>
            <a href="#how-it-works" className="hover:text-blue-600 transition">How It Works</a>
            <a href="#printers" className="hover:text-blue-600 transition">Supported Printers</a>
            <a href="#services" className="hover:text-blue-600 transition">Services</a>
            <a href="#pricing" className="hover:text-blue-600 transition">Pricing</a>
            <Link to="/faqs" className="hover:text-blue-600 transition">FAQs</Link>
            <Link to="/customer/dashboard" className="text-slate-800 hover:text-blue-600 font-extrabold transition flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-blue-600" />
              <span>Customer Portal</span>
            </Link>
          </nav>

          {/* Action Buttons (Login & Register Shop Only) */}
          <div className="hidden sm:flex items-center gap-2.5">
            <Link
              to="/login"
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 hover:text-blue-600 hover:bg-slate-100 transition"
            >
              Sign In
            </Link>

            <Link
              to="/register"
              className="inline-flex items-center gap-1.5 px-4.5 py-2.5 rounded-xl text-xs font-black text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 transition active:scale-95"
            >
              <Store className="w-3.5 h-3.5" />
              <span>Register Shop (Free Trial)</span>
            </Link>
          </div>

          {/* Mobile Buttons & Menu Toggle */}
          <div className="flex items-center gap-2 lg:hidden">
            <Link
              to="/register"
              className="sm:hidden inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-black text-white bg-blue-600 shadow-xs"
            >
              <span>Free Trial</span>
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-xl text-slate-700 hover:bg-slate-100 focus:outline-none"
              aria-label="Toggle Navigation Menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-5 shadow-xl space-y-3.5 animate-in fade-in slide-in-from-top-2 duration-150">
            <nav className="flex flex-col space-y-2.5 font-bold text-xs sm:text-sm text-slate-700">
              <Link to="/" onClick={() => setMobileMenuOpen(false)} className="py-1.5 text-blue-600">Home</Link>
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-blue-600">How It Works</a>
              <a href="#printers" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-blue-600">Supported Printers</a>
              <a href="#services" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-blue-600">Services</a>
              <a href="#pricing" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-blue-600">Pricing</a>
              <Link to="/faqs" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-blue-600">FAQs</Link>
              <Link to="/customer/dashboard" onClick={() => setMobileMenuOpen(false)} className="py-1.5 text-indigo-700 font-extrabold flex items-center gap-2">
                <UserCheck className="w-4 h-4" />
                <span>Customer Portal</span>
              </Link>
            </nav>

            <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2">
              <Link
                to="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 rounded-xl font-bold text-xs text-center text-slate-700 bg-slate-100 hover:bg-slate-200"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 rounded-xl font-black text-xs text-center text-white bg-blue-600 hover:bg-blue-700 shadow-xs"
              >
                Register Shop
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* ─── 2. HERO SECTION ──────────────────────────────────────────── */}
      <section className="relative py-12 sm:py-20 md:py-28 overflow-hidden bg-gradient-to-b from-white via-blue-50/30 to-slate-50">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left Column: Heading & Value Prop */}
            <div className="lg:col-span-7 text-center lg:text-left space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200/80 text-blue-700 text-xs font-extrabold shadow-2xs">
                <Zap className="w-3.5 h-3.5 text-blue-600 animate-pulse" />
                <span>Zero Counter Queue • Instant Self-Service Printing</span>
              </div>

              <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-slate-900 tracking-tight leading-[1.1]">
                Print Smarter. <br />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">
                  Skip the Counter Queue.
                </span>
              </h1>

              <p className="text-xs sm:text-base text-slate-600 max-w-xl mx-auto lg:mx-0 leading-relaxed font-normal">
                Empower your photocopy and print shop with instant mobile self-service. Customers upload documents on their phones, select print options with live preview, and collect their prints with zero pendrives or WhatsApp delays.
              </p>

              {/* CTA Row: Only Register & Login */}
              <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 pt-1">
                <Link
                  to="/register"
                  className="w-full sm:w-auto px-7 py-3.5 rounded-xl font-black text-xs sm:text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2 transition active:scale-95"
                >
                  <Store className="w-4 h-4" />
                  <span>Register Shop (3-Day Free Trial)</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>

                <Link
                  to="/login"
                  className="w-full sm:w-auto px-6 py-3.5 rounded-xl font-bold text-xs sm:text-sm text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 shadow-xs flex items-center justify-center gap-2 transition"
                >
                  <Laptop className="w-4 h-4 text-slate-500" />
                  <span>Merchant Login</span>
                </Link>
              </div>

              {/* Trust Badges */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-4 sm:gap-6 pt-2 text-[11px] sm:text-xs font-bold text-slate-600">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> No WhatsApp sharing
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> No pendrives or cables
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Auto-Deleted in 30 mins
                </span>
              </div>
            </div>

            {/* Right Column: Visual Interactive Counter Simulation */}
            <div className="lg:col-span-5 relative">
              <div className="relative mx-auto max-w-md bg-white rounded-2xl sm:rounded-3xl border border-slate-200/90 shadow-xl p-4 sm:p-6 space-y-4">
                {/* Simulated Shop Header */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 font-bold text-sm">
                      🏢
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-slate-900 leading-tight">Campus Xerox &amp; Laser</h4>
                      <p className="text-[10px] text-slate-500">Desk #1 • Windows Spooler Connected</p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-black border border-emerald-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    Online
                  </span>
                </div>

                {/* Queue simulation */}
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/70 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-600">Realtime Dispatch Queue</span>
                    <span className="font-black text-blue-600">Active Spooling</span>
                  </div>

                  <div className="bg-white p-2.5 rounded-lg border border-slate-200 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate">Final_Thesis_Bound.pdf</div>
                        <div className="text-[10px] text-slate-500">42 pgs • B&amp;W Duplex • Spiral</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-md shrink-0">Printing</span>
                  </div>

                  <div className="bg-white p-2.5 rounded-lg border border-slate-200 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate">Project_Poster_A3.pdf</div>
                        <div className="text-[10px] text-slate-500">2 pgs • Full CMYK Color</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md shrink-0">Ready</span>
                  </div>
                </div>

                {/* Fast Action */}
                <Link
                  to="/register"
                  className="w-full py-3 rounded-xl font-black text-xs text-center text-white bg-blue-600 hover:bg-blue-700 shadow-md flex items-center justify-center gap-2 transition"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Get Started with 3-Day Free Trial</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 3. HOW IT WORKS SECTION (2-COL MOBILE GRID) ───────────────── */}
      <section id="how-it-works" className="py-12 sm:py-20 md:py-24 bg-white border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8">
          <div className="text-center max-w-xl mx-auto mb-8 sm:mb-12 space-y-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              5 Simple Steps
            </span>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              How PrintNest Works
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Self-service customer ordering with automatic local Windows printer dispatch.
            </p>
          </div>

          {/* 2 COLUMNS PER ROW IN MOBILE (grid-cols-2) */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-4 md:gap-5">
            {steps.map((s, index) => {
              const Icon = s.icon;
              const isLastOddOnMobile = index === 4;
              return (
                <div
                  key={s.step}
                  className={`p-3 sm:p-4 md:p-5 rounded-2xl bg-slate-50 border border-slate-200/90 hover:border-blue-300 hover:shadow-md transition-all flex flex-col justify-between ${
                    isLastOddOnMobile ? 'col-span-2 md:col-span-1' : ''
                  }`}
                >
                  <div className="space-y-2 sm:space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-lg sm:text-xl font-black text-slate-300 font-mono">
                        {s.step}
                      </span>
                      <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200 truncate max-w-[100px]">
                        {s.tag}
                      </span>
                    </div>

                    <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-blue-600 shadow-2xs">
                      <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>

                    <h3 className="text-xs sm:text-sm font-black text-slate-900 leading-snug">{s.title}</h3>
                    <p className="text-[10.5px] sm:text-xs text-slate-600 leading-relaxed font-normal">{s.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── 4. SUPPORTED PRINTERS SHOWCASE (2-COL MOBILE GRID) ────────── */}
      <section id="printers" className="py-12 sm:py-20 md:py-24 bg-slate-50 border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8">
          <div className="text-center max-w-xl mx-auto mb-8 sm:mb-12 space-y-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              Universal Hardware Bridge
            </span>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              Supported Printers &amp; Copiers
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              PrintNest integrates directly with 100% of Windows System.Printing spoolers, copiers, and laser engines.
            </p>
          </div>

          {/* 2 COLUMNS PER ROW IN MOBILE (grid-cols-2) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3.5">
            {supportedPrinters.map((p) => (
              <div
                key={p.name}
                className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-blue-400 hover:shadow-sm transition-all flex flex-col justify-between space-y-2"
              >
                <div className="space-y-1.5">
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center font-black text-xs font-mono">
                    🖨️
                  </div>
                  <h4 className="text-xs sm:text-sm font-black text-slate-900">{p.name}</h4>
                  <p className="text-[10px] text-slate-500 leading-snug">{p.series}</p>
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[9px] font-extrabold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                    {p.badge}
                  </span>
                  <Check className="w-3 h-3 text-emerald-600" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 5. PRINTING SERVICES (2-COL MOBILE GRID) ─────────────────── */}
      <section id="services" className="py-12 sm:py-20 md:py-24 bg-white border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8">
          <div className="text-center max-w-xl mx-auto mb-8 sm:mb-12 space-y-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              Commercial Capability
            </span>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              Printing &amp; Finishing Services
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Configure rates and finishing options for any print job in your shop dashboard.
            </p>
          </div>

          {/* 2 COLUMNS PER ROW IN MOBILE (grid-cols-2) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 md:gap-5">
            {services.map((srv) => {
              const Icon = srv.icon;
              return (
                <div
                  key={srv.title}
                  className="p-3 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 hover:shadow-md transition-all flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-2">
                    <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl ${srv.color} flex items-center justify-center shadow-xs`}>
                      <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <h3 className="text-xs sm:text-sm font-black text-slate-900 leading-snug">{srv.title}</h3>
                    <p className="text-[10px] sm:text-xs text-slate-600 leading-relaxed">{srv.desc}</p>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                    <span className="text-[10.5px] sm:text-xs font-black text-blue-700">{srv.rate}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── 6. SAMPLE COUNTER PRICING (2-COL MOBILE GRID) ─────────────── */}
      <section id="pricing" className="py-12 sm:py-20 md:py-24 bg-slate-50 border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8">
          <div className="text-center max-w-xl mx-auto mb-8 sm:mb-12 space-y-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              Transparent Rates
            </span>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              Sample Counter Pricing
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Each merchant sets custom rates with automatic volume discounts and duplex adjustments.
            </p>
          </div>

          {/* 2 COLUMNS PER ROW IN MOBILE (grid-cols-2) */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-4 md:gap-6 max-w-4xl mx-auto">
            {/* Plan 1 */}
            <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-slate-200 text-center space-y-3">
              <span className="text-[10px] sm:text-xs font-black uppercase text-slate-500">B&amp;W Laser Xerox</span>
              <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">₹2.00<span className="text-[10px] font-normal text-slate-500"> / pg</span></div>
              <p className="text-[10px] sm:text-xs text-slate-500">Standard 75 GSM photocopy paper.</p>
              <ul className="text-[10px] sm:text-xs text-slate-700 font-semibold space-y-1.5 text-left border-t border-slate-100 pt-3">
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> ₹3.00 Double-Sided</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> 2-Up &amp; 4-Up options</li>
              </ul>
            </div>

            {/* Plan 2 */}
            <div className="p-3.5 sm:p-5 rounded-2xl bg-blue-50/70 border-2 border-blue-500 text-center relative shadow-sm space-y-3">
              <span className="text-[10px] sm:text-xs font-black uppercase text-blue-700">Color High-Def</span>
              <div className="text-2xl sm:text-3xl font-black text-blue-700 font-mono">₹10.00<span className="text-[10px] font-normal text-slate-500"> / pg</span></div>
              <p className="text-[10px] sm:text-xs text-slate-600">Vibrant CMYK laser on 100 GSM bond.</p>
              <ul className="text-[10px] sm:text-xs text-slate-800 font-semibold space-y-1.5 text-left border-t border-blue-200 pt-3">
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> ₹18.00 Double-Sided</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> A4 &amp; A3 paper trays</li>
              </ul>
            </div>

            {/* Plan 3 */}
            <div className="col-span-2 lg:col-span-1 p-3.5 sm:p-5 rounded-2xl bg-white border border-slate-200 text-center space-y-3">
              <span className="text-[10px] sm:text-xs font-black uppercase text-slate-500">Binding &amp; Finishing</span>
              <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">₹35.00<span className="text-[10px] font-normal text-slate-500"> / book</span></div>
              <p className="text-[10px] sm:text-xs text-slate-500">Spiral soft binding with transparent sheet.</p>
              <ul className="text-[10px] sm:text-xs text-slate-700 font-semibold space-y-1.5 text-left border-t border-slate-100 pt-3">
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> ₹2.00 Stapling</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> ₹20.00 Gloss Lamination</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 7. 5 ESSENTIAL FAQS + LINK TO DEDICATED 100 FAQS PAGE ───── */}
      <section id="faq" className="py-12 sm:py-20 md:py-24 bg-white border-t border-slate-200">
        <div className="max-w-3xl mx-auto px-3 sm:px-6">
          <div className="text-center mb-8 sm:mb-12 space-y-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              Clear Answers
            </span>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              Frequently Asked Questions
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Quick answers to common questions about self-service printing.
            </p>
          </div>

          {/* Top 5 Essential FAQs */}
          <div className="space-y-2.5">
            {topFiveFaqs.map((faq, idx) => (
              <div
                key={faq.q}
                className="bg-white rounded-xl sm:rounded-2xl border border-slate-200/90 overflow-hidden shadow-2xs hover:border-slate-300 transition"
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(idx)}
                  className="w-full p-4 sm:p-5 text-left font-bold text-xs sm:text-sm text-slate-900 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-black flex items-center justify-center font-mono shrink-0">
                      {idx + 1}
                    </span>
                    <span className="leading-snug">{faq.q}</span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${openFaq === idx ? 'rotate-180 text-blue-600' : ''}`}
                  />
                </button>
                {openFaq === idx && (
                  <div className="px-4 sm:px-6 pb-4 sm:pb-5 text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-3 bg-slate-50/30">
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Dedicated FAQ Page Banner / CTA Card */}
          <div className="mt-8 p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-50 border border-blue-200 text-center space-y-3 shadow-xs">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-black uppercase">
              100 Comprehensive Questions
            </div>
            <h3 className="text-sm sm:text-base font-black text-slate-900">
              Looking for more answers? Explore our full Knowledge Base.
            </h3>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Browse 100 categorized questions covering file security, duplex calculations, desktop agent pairing, and hardware compatibility.
            </p>
            <div className="pt-1">
              <Link
                to="/faqs"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-black text-xs text-white bg-blue-600 hover:bg-blue-700 shadow-md transition"
              >
                <span>Browse All 100 FAQs</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 8. CONTACT & SUPPORT ─────────────────────────────────────── */}
      <section id="contact" className="py-12 sm:py-16 bg-slate-50 border-t border-slate-200">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 text-center space-y-3">
          <h3 className="text-xl sm:text-3xl font-black text-slate-900">Need Help or Remote Setup?</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Our merchant onboarding engineers assist campus photocopy centers and print shops 6 days a week.
          </p>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 max-w-md mx-auto mt-6">
            <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row items-center sm:items-start gap-2.5 text-center sm:text-left">
              <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[9.5px] font-bold text-slate-400 uppercase">Support Phone</span>
                <p className="text-xs font-black text-slate-900">+91 98765 43210</p>
              </div>
            </div>

            <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row items-center sm:items-start gap-2.5 text-center sm:text-left min-w-0">
              <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-600 flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0 w-full">
                <span className="text-[9.5px] font-bold text-slate-400 uppercase">Email Desk</span>
                <p className="text-xs font-black text-slate-900 truncate">support@printnest.local</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 9. FOOTER ────────────────────────────────────────────────── */}
      <footer className="bg-slate-950 text-white py-10 sm:py-14 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <span className="text-lg font-black text-white">PrintNest</span>
              <p className="text-[11px] text-slate-400">High-Concurrency Cloud Printing SaaS for Xerox &amp; Laser Print Shops</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-slate-400 font-bold">
            <Link to="/faqs" className="hover:text-white transition">FAQs</Link>
            <Link to="/login" className="hover:text-white transition">Merchant Login</Link>
            <Link to="/register" className="hover:text-white transition">Register Shop</Link>
            <Link to="/customer/dashboard" className="hover:text-white transition">Customer Portal</Link>
            <Link to="/super-admin/login" className="hover:text-white transition">SuperAdmin</Link>
          </div>

          <div className="text-xs text-slate-500 font-medium text-center md:text-right">
            &copy; {new Date().getFullYear()} PrintNest SaaS. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}
