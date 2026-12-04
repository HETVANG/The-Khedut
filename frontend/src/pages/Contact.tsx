import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Mail, HelpCircle, Send, Trash2, CheckCircle2 } from 'lucide-react';
import { BRAND } from '../config/brand';
import { BrandLogo } from '../components/BrandLogo';

export const Contact: React.FC = () => {
  const { t } = useTranslation();
  const [formData, setFormData] = useState({ name: '', email: '', message: '' });
  const [mailtoDraft, setMailtoDraft] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = formData.name.trim();
    const email = formData.email.trim();
    const message = formData.message.trim();
    if (!name || !email || !message) return;

    const subject = encodeURIComponent(`[The Khedut Support] Inquiry from ${name}`);
    const body = encodeURIComponent(
      `Name: ${name}\nReply Email: ${email}\n\nMessage:\n${message}`
    );
    const href = `mailto:${BRAND.supportEmail}?subject=${subject}&body=${body}`;
    setMailtoDraft(href);
    window.location.href = href;
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-dark-950 text-slate-900 dark:text-dark-50 transition-colors duration-200 text-left">
      
      {/* Header */}
      <header className="bg-white dark:bg-dark-900 border-b border-slate-200/80 dark:border-dark-850 px-4 md:px-8 py-3.5 flex items-center justify-between">
        <NavLink to="/" className="flex items-center gap-2 text-brand-700 dark:text-brand-400 font-extrabold text-xs hover:underline">
          <ArrowLeft size={16} /> <span>{t('contact.back_to_home') || 'Back to Home'}</span>
        </NavLink>
        <BrandLogo variant="horizontal" size="sm" />
      </header>

      {/* Main Content */}
      <main className="flex-grow max-w-4xl mx-auto px-4 py-8 sm:py-12 grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start">
        
        {/* Contact Info (5 cols) */}
        <div className="md:col-span-5 bg-white dark:bg-dark-900 p-5 sm:p-7 rounded-2xl border border-slate-200/80 dark:border-dark-800/50 shadow-xs space-y-6">
          <h2 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
            {t('contact.title') || 'Contact Support'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-dark-400 leading-relaxed font-medium">
            {t('contact.subtitle') || 'Have questions about your subscription, technical issues, or agronomy recommendations? Reach out to our expert desk.'}
          </p>

          <div className="space-y-4 pt-2">
            <div className="flex items-start gap-3 text-xs">
              <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 rounded-xl shrink-0">
                <Mail size={16} />
              </div>
              <div className="min-w-0">
                <span className="font-bold block text-slate-400 uppercase text-[9px]">{t('contact.email_label') || 'Email Address'}</span>
                <a href={`mailto:${BRAND.supportEmail}`} className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline break-all">{BRAND.supportEmail}</a>
              </div>
            </div>

            <div className="flex items-start gap-3 text-xs">
              <div className="p-2.5 bg-brand-50 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300 rounded-xl shrink-0">
                <HelpCircle size={16} />
              </div>
              <div className="min-w-0">
                <span className="font-bold block text-slate-400 uppercase text-[9px]">Help Center</span>
                <NavLink to="/support" className="font-semibold text-brand-700 dark:text-brand-400 hover:underline block">
                  Browse Support FAQ
                </NavLink>
              </div>
            </div>

            <div className="flex items-start gap-3 text-xs">
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/30 text-rose-600 rounded-xl shrink-0">
                <Trash2 size={16} />
              </div>
              <div className="min-w-0">
                <span className="font-bold block text-slate-400 uppercase text-[9px]">Account & Privacy</span>
                <NavLink to="/data-deletion" className="font-semibold text-slate-800 dark:text-dark-200 hover:underline block">
                  Account & Data Deletion Request
                </NavLink>
              </div>
            </div>
          </div>
        </div>

        {/* Contact Form (7 cols) */}
        <div className="md:col-span-7 bg-white dark:bg-dark-900 p-5 sm:p-7 rounded-2xl border border-slate-200/80 dark:border-dark-800/50 shadow-xs space-y-5">
          <h3 className="text-lg font-black text-slate-900 dark:text-white">
            {t('contact.send_button') || 'Send Us a Direct Message'}
          </h3>

          {mailtoDraft && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-start gap-3 text-xs text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5 min-w-0">
                <p className="font-semibold">
                  Your email draft for <span className="font-extrabold break-all">{BRAND.supportEmail}</span> is ready in your email app.
                </p>
                <a
                  href={mailtoDraft}
                  className="inline-flex items-center gap-1.5 font-extrabold underline text-emerald-700 dark:text-emerald-300"
                >
                  <Mail size={13} /> Open Email App Again
                </a>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-dark-300 uppercase mb-1.5">
                {t('contact.name_label') || 'Your Full Name'}
              </label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Ramesh Patel"
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-dark-750 bg-slate-50 dark:bg-dark-850 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-dark-300 uppercase mb-1.5">
                {t('contact.email_label') || 'Email Address'}
              </label>
              <input
                type="email"
                required
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-dark-750 bg-slate-50 dark:bg-dark-850 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-dark-300 uppercase mb-1.5">
                {t('contact.message_label') || 'Message / Inquiry'}
              </label>
              <textarea
                rows={4}
                required
                value={formData.message}
                onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                placeholder="Please describe your crop or platform query..."
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-dark-750 bg-slate-50 dark:bg-dark-850 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-brand-700 hover:bg-brand-800 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 min-h-[44px]"
            >
              <Send size={14} /> <span>{t('contact.send_button') || 'Send Message'}</span>
            </button>
          </form>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-slate-900 text-slate-400 py-6 text-center text-[10px] border-t border-slate-800">
        {BRAND.copyright} Designed for the Indian Agricultural Community.
      </footer>

    </div>
  );
};

export default Contact;
