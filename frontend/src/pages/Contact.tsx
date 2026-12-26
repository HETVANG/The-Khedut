import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Mail,
  HelpCircle,
  Send,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw
} from 'lucide-react';
import { BRAND } from '../config/brand';
import { BrandLogo } from '../components/BrandLogo';
import { api } from '../services/api';

export const Contact: React.FC = () => {
  const { t } = useTranslation();
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    category: 'General Support',
    message: '',
    website: '' // Honeypot field
  });
  const [submitting, setSubmitting] = useState(false);
  const [deliveryStatus, setDeliveryStatus] = useState<{
    type: 'success' | 'error';
    message: string;
    messageId?: string;
  } | null>(null);
  const [mailtoDraft, setMailtoDraft] = useState<string | null>(null);

  const buildMailtoHref = () => {
    const name = formData.name.trim() || 'The Khedut User';
    const email = formData.email.trim();
    const message = formData.message.trim();
    const subject = encodeURIComponent(`[The Khedut Support] ${formData.category} from ${name}`);
    const body = encodeURIComponent(
      `Name: ${name}\nReply Email: ${email}\nCategory: ${formData.category}\n\nMessage:\n${message}`
    );
    return `mailto:${BRAND.supportEmail}?subject=${subject}&body=${body}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const name = formData.name.trim();
    const email = formData.email.trim();
    const message = formData.message.trim();
    if (!name || !email || !message) return;

    setSubmitting(true);
    setDeliveryStatus(null);
    const fallbackHref = buildMailtoHref();
    setMailtoDraft(fallbackHref);

    try {
      const res = await api.post('/support/contact', {
        name,
        email,
        category: formData.category,
        subject: `[The Khedut Support] ${formData.category} from ${name}`,
        message,
        website: formData.website
      });

      if (res.data?.success && res.data?.delivered) {
        setDeliveryStatus({
          type: 'success',
          message:
            res.data.message ||
            `Your message was delivered to ${BRAND.supportEmail}. We will reply to ${email}.`,
          messageId: res.data.messageId
        });
        setFormData({ name: '', email: '', category: 'General Support', message: '', website: '' });
      } else {
        setDeliveryStatus({
          type: 'error',
          message:
            res.data?.message ||
            `Direct email delivery was not confirmed. Please click the email link below to send via your email app to ${BRAND.supportEmail}.`
        });
      }
    } catch (err: any) {
      const backendMsg = err?.response?.data?.message;
      setDeliveryStatus({
        type: 'error',
        message:
          backendMsg ||
          `Unable to reach the mail server right now. Use your email app below to send directly to ${BRAND.supportEmail}.`
      });
    } finally {
      setSubmitting(false);
    }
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
          <h1 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
            {t('contact.title') || 'Contact Support'}
          </h1>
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
                <a
                  href={`mailto:${BRAND.supportEmail}?subject=${encodeURIComponent('[The Khedut Support] Help Inquiry')}`}
                  className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline break-all"
                >
                  {BRAND.supportEmail}
                </a>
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

          {deliveryStatus?.type === 'success' && (
            <div role="status" className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-start gap-3 text-xs text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold">{deliveryStatus.message}</p>
                {deliveryStatus.messageId && (
                  <p className="text-[11px] opacity-80">Reference ID: {deliveryStatus.messageId}</p>
                )}
              </div>
            </div>
          )}

          {deliveryStatus?.type === 'error' && (
            <div role="alert" className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-2 min-w-0">
                <p className="font-semibold">{deliveryStatus.message}</p>
                {mailtoDraft && (
                  <a
                    href={mailtoDraft}
                    className="inline-flex items-center gap-1.5 font-extrabold underline text-emerald-700 dark:text-emerald-300"
                  >
                    <Mail size={13} /> Open Email App to Send to {BRAND.supportEmail}
                  </a>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Hidden anti-spam honeypot */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={formData.website}
              onChange={(e) => setFormData({ ...formData, website: e.target.value })}
              className="hidden"
              aria-hidden="true"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-dark-300 uppercase mb-1.5">
                  {t('contact.name_label') || 'Your Full Name'}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ramesh Patel"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-dark-750 bg-slate-50 dark:bg-dark-850 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 min-h-[42px]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-dark-300 uppercase mb-1.5">
                  Topic / Category
                </label>
                <select
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-dark-750 bg-slate-50 dark:bg-dark-850 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 min-h-[42px]"
                >
                  <option value="General Support">General Support</option>
                  <option value="Technical Issue">Technical Issue / Bug</option>
                  <option value="Account & Billing">Account & Subscription</option>
                  <option value="Agronomy Feedback">Agronomy & Crop Feedback</option>
                </select>
              </div>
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
                minLength={10}
                value={formData.message}
                onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                placeholder="Please describe your crop or platform query..."
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-dark-750 bg-slate-50 dark:bg-dark-850 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-brand-700 hover:bg-brand-800 disabled:opacity-60 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 min-h-[44px]"
            >
              {submitting ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
              <span>{submitting ? 'Sending...' : (t('contact.send_button') || 'Send Message')}</span>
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
