import React from 'react';
import { NavLink } from 'react-router-dom';
import { ArrowLeft, Building2, Mail, ShieldCheck, FileCheck, UserCheck } from 'lucide-react';
import { BRAND } from '../config/brand';
import { BrandLogo } from '../components/BrandLogo';

export const BusinessInformation: React.FC = () => {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-dark-950 text-slate-900 dark:text-dark-50 transition-colors duration-200 text-left">
      
      {/* Header */}
      <header className="bg-white dark:bg-dark-900 border-b border-slate-200/80 dark:border-dark-850 px-4 md:px-8 py-3.5 flex items-center justify-between sticky top-0 z-20">
        <NavLink to="/" className="flex items-center gap-2 text-brand-700 dark:text-brand-400 font-extrabold text-xs hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded-md">
          <ArrowLeft size={16} /> <span>Back to Home</span>
        </NavLink>
        <BrandLogo variant="horizontal" size="sm" />
      </header>

      {/* Main Content */}
      <main className="flex-grow max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-6 sm:space-y-8">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-brand-100/80 dark:bg-brand-950/60 text-brand-800 dark:text-brand-300">
            <Building2 size={12} /> Corporate Transparency & Compliance
          </div>
          <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-slate-900 dark:text-white">
            Business Information
          </h1>
          <p className="text-xs text-slate-500 dark:text-dark-400 font-semibold uppercase tracking-wider">
            Statutory Transparency Disclosure under Rule 3(1) of Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021 & Consumer Protection (E-Commerce) Rules, 2020
          </p>
        </div>

        {/* Notice Card */}
        <div className="bg-white dark:bg-dark-900 p-6 sm:p-8 rounded-3xl border border-slate-200/80 dark:border-dark-800 shadow-xs space-y-8 text-xs md:text-sm text-slate-600 dark:text-dark-300 leading-relaxed font-medium">
          
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-dark-850 border border-slate-200 dark:border-dark-800 flex items-start gap-3">
            <ShieldCheck className="text-brand-600 dark:text-brand-400 shrink-0 mt-0.5" size={20} />
            <div className="text-xs">
              <span className="font-bold text-slate-900 dark:text-white block mb-0.5">Platform & Application Identity</span>
              This page publishes verified application details and official support contact channels for {BRAND.name} (KrishiMitra AI).
            </div>
          </div>

          {/* Section 1: Application & Brand Profile */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 dark:text-brand-400 font-extrabold text-base border-b border-slate-100 dark:border-dark-800 pb-2">
              <Building2 size={18} />
              <h2>1. Platform & Brand Details</h2>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 bg-slate-50 dark:bg-dark-850 rounded-2xl border border-slate-200/80 dark:border-dark-800">
                <span className="text-[11px] font-bold text-slate-500 dark:text-dark-400 block uppercase">Trade / Brand Name</span>
                <span className="text-sm font-extrabold text-slate-900 dark:text-white">{BRAND.name} (KrishiMitra AI)</span>
              </div>
              <div className="p-3.5 bg-slate-50 dark:bg-dark-850 rounded-2xl border border-slate-200/80 dark:border-dark-800">
                <span className="text-[11px] font-bold text-slate-500 dark:text-dark-400 block uppercase">Android Package ID</span>
                <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">com.thekhedut.app</span>
              </div>
              <div className="p-3.5 bg-slate-50 dark:bg-dark-850 rounded-2xl border border-slate-200/80 dark:border-dark-800">
                <span className="text-[11px] font-bold text-slate-500 dark:text-dark-400 block uppercase">Primary Region Served</span>
                <span className="text-xs font-bold text-slate-900 dark:text-white">India (Multilingual Agricultural Platform)</span>
              </div>
              <div className="p-3.5 bg-slate-50 dark:bg-dark-850 rounded-2xl border border-slate-200/80 dark:border-dark-800">
                <span className="text-[11px] font-bold text-slate-500 dark:text-dark-400 block uppercase">Support Channel</span>
                <a href={`mailto:${BRAND.supportEmail}`} className="font-semibold text-brand-700 dark:text-brand-400 underline break-all">
                  {BRAND.supportEmail}
                </a>
              </div>
            </div>
          </section>

          {/* Section 2: Contact & Support */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 dark:text-brand-400 font-extrabold text-base border-b border-slate-100 dark:border-dark-800 pb-2">
              <Mail size={18} />
              <h2>2. Official Contact Channels</h2>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 bg-slate-50 dark:bg-dark-850 rounded-2xl border border-slate-200/80 dark:border-dark-800 space-y-1">
                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-bold">
                  <Mail size={14} className="text-brand-600" /> Official Support Email
                </div>
                <a href={`mailto:${BRAND.supportEmail}`} className="inline-block font-semibold text-brand-700 dark:text-brand-400 underline break-all">
                  {BRAND.supportEmail}
                </a>
              </div>
              <div className="p-3.5 bg-slate-50 dark:bg-dark-850 rounded-2xl border border-slate-200/80 dark:border-dark-800 space-y-1">
                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-bold">
                  <FileCheck size={14} className="text-brand-600" /> User Self-Service Portals
                </div>
                <div className="flex flex-wrap gap-3 pt-0.5">
                  <NavLink to="/contact" className="text-brand-700 dark:text-brand-400 font-semibold underline">Contact Form</NavLink>
                  <NavLink to="/support" className="text-brand-700 dark:text-brand-400 font-semibold underline">Support FAQ</NavLink>
                  <NavLink to="/data-deletion" className="text-brand-700 dark:text-brand-400 font-semibold underline">Data Deletion</NavLink>
                </div>
              </div>
            </div>
          </section>

          {/* Section 3: Privacy & Grievance Inquiries */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-brand-700 dark:text-brand-400 font-extrabold text-base border-b border-slate-100 dark:border-dark-800 pb-2">
              <UserCheck size={18} />
              <h2>3. Privacy, Account & Grievance Contact</h2>
            </div>
            <p>
              For account, privacy, billing, or data-deletion inquiries under applicable Indian privacy and intermediary guidelines, please contact us via email:
            </p>
            <div className="p-4 bg-slate-50 dark:bg-dark-850 rounded-2xl border border-slate-200/80 dark:border-dark-800 text-xs space-y-1.5">
              <div><strong>Platform Name:</strong> {BRAND.name} (KrishiMitra AI)</div>
              <div>
                <strong>Email Address:</strong>{' '}
                <a href={`mailto:${BRAND.supportEmail}`} className="font-semibold text-brand-700 dark:text-brand-400 underline break-all">
                  {BRAND.supportEmail}
                </a>
              </div>
              <div>
                <strong>Related Policies:</strong>{' '}
                <NavLink to="/privacy" className="text-brand-700 dark:text-brand-400 font-semibold underline">Privacy Policy</NavLink>
                {' · '}
                <NavLink to="/terms" className="text-brand-700 dark:text-brand-400 font-semibold underline">Terms of Service</NavLink>
                {' · '}
                <NavLink to="/refund-policy" className="text-brand-700 dark:text-brand-400 font-semibold underline">Refund Policy</NavLink>
              </div>
            </div>
          </section>

        </div>
      </main>

      {/* Footer */}
      <footer className="bg-slate-900 text-slate-400 py-6 text-center text-[11px] border-t border-slate-800">
        <p className="font-medium text-slate-300">
          {BRAND.copyright} Designed for the Indian Agricultural Community.
        </p>
        <div className="flex flex-wrap justify-center gap-4 mt-2 text-slate-500">
          <NavLink to="/privacy" className="hover:text-slate-300">Privacy Policy</NavLink>
          <span>•</span>
          <NavLink to="/terms" className="hover:text-slate-300">Terms of Service</NavLink>
          <span>•</span>
          <NavLink to="/refund-policy" className="hover:text-slate-300">Refund Policy</NavLink>
          <span>•</span>
          <NavLink to="/cookie-policy" className="hover:text-slate-300">Cookie Policy</NavLink>
          <span>•</span>
          <NavLink to="/accessibility" className="hover:text-slate-300">Accessibility</NavLink>
          <span>•</span>
          <NavLink to="/business-information" className="hover:text-slate-300">Business Information</NavLink>
        </div>
      </footer>

    </div>
  );
};

export default BusinessInformation;
