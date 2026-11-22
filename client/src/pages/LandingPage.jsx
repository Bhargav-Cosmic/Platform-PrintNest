import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Printer, ArrowRight, CheckCircle2, Upload, FileText,
  CreditCard, Clock, ShieldCheck, Sparkles, Phone, Mail,
  ChevronDown, HelpCircle, Layers, Award, Zap, Laptop, Store
} from 'lucide-react';

export default function LandingPage() {
  const [openFaq, setOpenFaq] = useState(null);

  const toggleFaq = (index) => {
    setOpenFaq(openFaq === index ? null : index);
  };

  const steps = [
    {
      step: '01',
      title: 'Scan QR & Upload',
      desc: 'Scan the counter QR with your phone camera and upload any document — PDF, Word, PowerPoint, Excel, or Images.',
      icon: Upload,
      tag: 'No WhatsApp / No Pendrives'
    },
    {
      step: '02',
      title: 'Select Print Options',
      desc: 'Customize Black & White or Color, Single or Double-Sided, number of copies, paper size, and spiral binding.',
      icon: Layers,
      tag: 'Live Sheet Preview'
    },
    {
      step: '03',
      title: 'View Itemized Bill',
      desc: 'Get a clear, transparent bill with accurate per-page rates and volume discounts calculated automatically.',
      icon: FileText,
      tag: 'No Hidden Charges'
    },
    {
      step: '04',
      title: 'Pay Online or at Desk',
      desc: 'Pay cash directly at the shop counter or scan the shop UPI QR code for contactless digital payment.',
      icon: CreditCard,
      tag: 'Cash & UPI Supported'
    },
    {
      step: '05',
      title: 'Track & Collect',
      desc: 'Watch real-time printing progress on your mobile screen and pick up your finished documents instantly.',
      icon: CheckCircle2,
      tag: 'Instant Handover'
    }
  ];

  const services = [
    {
      title: 'Black & White Xerox & Laser',
      desc: 'Ultra-fast, razor-sharp monochrome xerox and laser printing for notes, assignments, reports, and bills.',
      rate: 'Starting at ₹2.00 / page',
      icon: Printer,
      color: 'bg-slate-900 text-white'
    },
    {
      title: 'High-Res Color Printing',
      desc: 'Vibrant, photographic color printing on premium 100 GSM and glossy photo paper for presentations and posters.',
      rate: 'Starting at ₹10.00 / page',
      icon: Sparkles,
      color: 'bg-blue-600 text-white'
    },
    {
      title: 'Document Binding & Finishing',
      desc: 'Professional spiral soft binding, comb binding, corner stapling, and gold-foiled project thesis hardcover binding.',
      rate: 'Starting at ₹35.00 / book',
      icon: Layers,
      color: 'bg-purple-600 text-white'
    },
    {
      title: 'Waterproof Gloss Lamination',
      desc: 'Heavy-gauge heat lamination for certificates, ID cards, office badges, marksheets, and restaurant menus.',
      rate: 'Starting at ₹20.00 / sheet',
      icon: ShieldCheck,
      color: 'bg-emerald-600 text-white'
    }
  ];

  const faqs = [
    {
      q: 'Do I need to install any mobile app to print documents?',
      a: 'No app is required! Simply scan the QR code at your local shop or visit their shop link on your mobile browser (Chrome, Safari, Edge). Upload your files directly and print instantly.'
    },
    {
      q: 'What document formats are supported?',
      a: 'PrintNest natively supports PDF, Microsoft Word (.doc, .docx), PowerPoint (.ppt, .pptx), Excel spreadsheets (.xls, .xlsx), Text files (.txt, .rtf, .csv), and all standard image formats (.jpg, .png, .webp).'
    },
    {
      q: 'Can I pay cash at the counter instead of online?',
      a: 'Yes, absolutely! On the bill page, you can choose "Pay Cash at Shop Counter". Your order is immediately queued for printing, and you pay cash when collecting your documents.'
    },
    {
      q: 'How does a print shop owner join PrintNest?',
      a: 'Shop owners can click "Register Shop" to create an account in 30 seconds. PrintNest includes a 3-Day Free Trial with automatic QR poster generation and automated desktop printing.'
    }
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-blue-600 selection:text-white">
      {/* ─── 1. TOP NAVBAR ────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 flex items-center justify-between">
          {/* Logo */}
          <Link to="/" className="flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 group-hover:scale-105 transition-transform">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xl font-black text-slate-900 tracking-tight">
                Print<span className="text-blue-600">Nest</span>
              </span>
              <span className="block text-[10px] font-bold tracking-widest uppercase text-slate-600">
                Cloud Printing SaaS
              </span>
            </div>
          </Link>

          {/* Desktop Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-xs font-bold text-slate-600">
            <Link to="/" className="text-blue-600 hover:text-blue-700">Home</Link>
            <a href="#how-it-works" className="hover:text-blue-600 transition">How It Works</a>
            <a href="#services" className="hover:text-blue-600 transition">Services</a>
            <a href="#pricing" className="hover:text-blue-600 transition">Pricing</a>
            <a href="#faq" className="hover:text-blue-600 transition">FAQ</a>
            <Link to="/customer/dashboard" className="text-slate-800 hover:text-blue-600 font-extrabold transition">Customer Portal</Link>
          </nav>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              to="/login"
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 hover:text-blue-600 hover:bg-slate-100 transition"
            >
              Sign In
            </Link>

            <Link
              to="/register"
              className="hidden sm:inline-flex px-4 py-2 rounded-xl text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition"
            >
              Register Shop
            </Link>

            <Link
              to="/shop/smart-printing"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 transition active:scale-95"
            >
              <span>Start Printing</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* ─── 2. HERO SECTION ──────────────────────────────────────────── */}
      <section className="relative pt-12 pb-20 md:pt-20 md:pb-32 overflow-hidden bg-gradient-to-b from-white via-blue-50/30 to-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Left Column: Heading & Value Prop */}
            <div className="lg:col-span-7 text-center lg:text-left space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold">
                <Zap className="w-3.5 h-3.5 text-blue-600" />
                <span>Zero Wait Time • Instant Self-Service Printing</span>
              </div>

              <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-slate-900 tracking-tight leading-[1.12]">
                Print Smarter. <br />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">
                  Skip the Counter Queue.
                </span>
              </h1>

              <p className="text-base sm:text-lg text-slate-600 max-w-xl mx-auto lg:mx-0 leading-relaxed font-normal">
                Upload documents straight from your phone or PC, customize black &amp; white or color options with live preview, view your bill, and collect prints instantly at your nearest shop counter.
              </p>

              {/* CTA Row */}
              <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 pt-2">
                <Link
                  to="/shop/smart-printing"
                  className="w-full sm:w-auto px-7 py-3.5 rounded-xl font-black text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2 transition active:scale-95"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload &amp; Print Documents</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>

                <Link
                  to="/register"
                  className="w-full sm:w-auto px-6 py-3.5 rounded-xl font-bold text-sm text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 shadow-xs flex items-center justify-center gap-2 transition"
                >
                  <Store className="w-4 h-4 text-slate-500" />
                  <span>Register Your Shop (Free Trial)</span>
                </Link>
              </div>

              {/* Trust Badges */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-4 sm:gap-6 pt-4 text-xs font-bold text-slate-600">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> No WhatsApp required
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> No pendrives or cables
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> 100% Private &amp; Auto-Deleted
                </span>
              </div>
            </div>

            {/* Right Column: Visual Interactive Counter Simulation */}
            <div className="lg:col-span-5 relative">
              <div className="relative mx-auto max-w-md bg-white rounded-3xl border-2 border-slate-200/90 shadow-2xl p-6 space-y-4">
                {/* Simulated Shop Header */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold">
                      <Printer className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-900 leading-none">Smart Printing &amp; Xerox</h4>
                      <span className="text-[10px] text-emerald-600 font-bold">● Live Counter Online</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    Instant Print
                  </span>
                </div>

                {/* Sample Document Card */}
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                  <div className="w-10 h-12 rounded-lg bg-red-100 text-red-600 font-black text-[10px] flex items-center justify-center shrink-0 border border-red-200">
                    PDF
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate">Final_Thesis_Project.pdf</p>
                    <p className="text-[11px] text-slate-500">12 pages • 6 physical sheets</p>
                  </div>
                  <span className="text-xs font-black text-slate-800">₹12.00</span>
                </div>

                {/* Interactive Settings Simulation Pills */}
                <div className="grid grid-cols-2 gap-2 text-[11px] font-bold">
                  <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-300 text-blue-900 flex items-center justify-between">
                    <span>⚫ Black &amp; White</span>
                    <span className="text-[10px]">✓</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-300 text-blue-900 flex items-center justify-between">
                    <span>🔄 Double-Sided</span>
                    <span className="text-[10px]">✓</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 flex items-center justify-between">
                    <span>📏 A4 Standard</span>
                    <span className="text-[10px]">✓</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-200 text-purple-800 flex items-center justify-between">
                    <span>🌀 Spiral Bound</span>
                    <span className="text-[10px]">₹35</span>
                  </div>
                </div>

                {/* Simulated Bill Footer */}
                <div className="p-3 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 block font-bold uppercase tracking-wider">Estimated Total</span>
                    <span className="text-lg font-black text-white">₹47.00</span>
                  </div>
                  <Link
                    to="/shop/smart-printing"
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-black text-white transition flex items-center gap-1"
                  >
                    Try Live Flow ➔
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 3. HOW IT WORKS SECTION ──────────────────────────────────── */}
      <section id="how-it-works" className="py-20 bg-white border-t border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <span className="text-xs font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              Simple 5-Step Experience
            </span>
            <h2 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight mt-3">
              How PrintNest Works
            </h2>
            <p className="text-sm text-slate-500 mt-2">
              From scanning the QR code at your shop counter to holding your freshly printed documents in hand.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-6">
            {steps.map((st, idx) => {
              const Icon = st.icon;
              return (
                <div
                  key={st.step}
                  className="p-6 rounded-2xl bg-slate-50 border border-slate-200 hover:border-blue-400 hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-2xl font-black text-blue-600 font-mono">{st.step}</span>
                      <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-blue-600 shadow-xs">
                        <Icon className="w-5 h-5" />
                      </div>
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 mb-2">{st.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{st.desc}</p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-200 text-[10px] font-bold text-blue-700">
                    {st.tag}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── 4. SERVICES CATALOG GRID ─────────────────────────────────── */}
      <section id="services" className="py-20 bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <span className="text-xs font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              Full Services Catalog
            </span>
            <h2 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight mt-3">
              Everything Your Local Xerox Shop Offers
            </h2>
            <p className="text-sm text-slate-500 mt-2">
              Professional document printing, bookbinding, lamination, and project thesis finishing.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {services.map((srv) => {
              const Icon = srv.icon;
              return (
                <div
                  key={srv.title}
                  className="p-6 rounded-3xl bg-white border border-slate-200 shadow-xs hover:shadow-lg transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-4 shadow-sm ${srv.color}`}>
                      <Icon className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-black text-slate-900 mb-2">{srv.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed mb-4">{srv.desc}</p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-extrabold text-blue-700">
                    <span>{srv.rate}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── 5. TRANSPARENT PRICING SECTION ───────────────────────────── */}
      <section id="pricing" className="py-20 bg-white border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <span className="text-xs font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              Clear &amp; Transparent
            </span>
            <h2 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight mt-3">
              Standard Xerox &amp; Laser Rates
            </h2>
            <p className="text-sm text-slate-500 mt-2">
              Every shop configures its own rate card. Here are the baseline standard printing rates.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
            {/* Plan 1 */}
            <div className="p-6 rounded-3xl bg-slate-50 border border-slate-200 text-center">
              <span className="text-xs font-black uppercase text-slate-500">B&amp;W Standard</span>
              <div className="text-3xl font-black text-slate-900 font-mono my-2">₹2.00<span className="text-xs font-normal text-slate-500"> / page</span></div>
              <p className="text-xs text-slate-500 mb-4">Single-sided black &amp; white photocopy &amp; laser print on 75 GSM paper.</p>
              <ul className="text-xs text-slate-700 font-semibold space-y-2 text-left border-t border-slate-200 pt-4">
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> ₹3.00 for Double-Sided sheet</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> High-speed 600 DPI output</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Volume discounts available</li>
              </ul>
            </div>

            {/* Plan 2: Featured */}
            <div className="p-6 rounded-3xl bg-blue-50/60 border-2 border-blue-600 text-center shadow-lg relative">
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-blue-600 text-white text-[10px] font-black px-3 py-0.5 rounded-full uppercase">
                Most Popular
              </span>
              <span className="text-xs font-black uppercase text-blue-700">Color High-Def</span>
              <div className="text-3xl font-black text-blue-700 font-mono my-2">₹10.00<span className="text-xs font-normal text-slate-500"> / page</span></div>
              <p className="text-xs text-slate-600 mb-4">Vibrant, photographic color laser prints on smooth bond paper.</p>
              <ul className="text-xs text-slate-800 font-semibold space-y-2 text-left border-t border-blue-200 pt-4">
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> ₹18.00 for Double-Sided sheet</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Full CMYK color laser output</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> A4 &amp; A3 sizes supported</li>
              </ul>
            </div>

            {/* Plan 3 */}
            <div className="p-6 rounded-3xl bg-slate-50 border border-slate-200 text-center">
              <span className="text-xs font-black uppercase text-slate-500">Binding &amp; Finishing</span>
              <div className="text-3xl font-black text-slate-900 font-mono my-2">₹35.00<span className="text-xs font-normal text-slate-500"> / book</span></div>
              <p className="text-xs text-slate-500 mb-4">Spiral soft binding with transparent front sheet &amp; card backing.</p>
              <ul className="text-xs text-slate-700 font-semibold space-y-2 text-left border-t border-slate-200 pt-4">
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> ₹2.00 Corner stapling</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> ₹20.00 Gloss lamination</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> ₹180 Project hard thesis</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 6. FAQ ACCORDION SECTION ─────────────────────────────────── */}
      <section id="faq" className="py-20 bg-slate-50 border-t border-slate-200">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="text-center mb-12">
            <span className="text-xs font-black uppercase tracking-wider text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
              Got Questions?
            </span>
            <h2 className="text-3xl font-black text-slate-900 tracking-tight mt-3">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="space-y-3">
            {faqs.map((faq, idx) => (
              <div
                key={faq.q}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(idx)}
                  className="w-full p-5 text-left font-bold text-sm text-slate-900 flex items-center justify-between gap-4 hover:bg-slate-50"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform ${openFaq === idx ? 'rotate-180 text-blue-600' : ''}`}
                  />
                </button>
                {openFaq === idx && (
                  <div className="px-5 pb-5 text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 7. CONTACT & SUPPORT SECTION ─────────────────────────────── */}
      <section id="contact" className="py-16 bg-white border-t border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 text-center">
          <h3 className="text-2xl font-black text-slate-900">Need Help or Have Questions?</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Our support desk is here for students, customers, and shop merchants 6 days a week.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg mx-auto mt-8">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-3 text-left">
              <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center">
                <Phone className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[11px] font-bold text-slate-400 uppercase">Support Helpline</span>
                <p className="text-xs font-black text-slate-900">+91 98765 43210</p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-3 text-left">
              <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-600 flex items-center justify-center">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[11px] font-bold text-slate-400 uppercase">Email Support</span>
                <p className="text-xs font-black text-slate-900">support@printnest.local</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 8. FOOTER ────────────────────────────────────────────────── */}
      <footer className="bg-slate-900 text-white py-12 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <span className="text-lg font-black text-white">PrintNest</span>
              <p className="text-[11px] text-slate-400">Cloud Printing SaaS for Xerox &amp; Laser Print Shops</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-6 text-xs text-slate-400 font-bold">
            <Link to="/shop/smart-printing" className="hover:text-white">Customer Store</Link>
            <Link to="/login" className="hover:text-white">Merchant Login</Link>
            <Link to="/register" className="hover:text-white">Register Shop</Link>
            <Link to="/super-admin/login" className="hover:text-white">SuperAdmin</Link>
          </div>

          <div className="text-xs text-slate-500 font-medium text-center md:text-right">
            &copy; {new Date().getFullYear()} PrintNest SaaS. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}
