import React, { useState, useEffect } from 'react';
import { api, getApiBaseUrl } from '../services/api';
import { 
  Upload, 
  ShieldAlert, 
  CheckCircle2, 
  AlertTriangle, 
  Download, 
  Sparkles, 
  RefreshCw, 
  Volume2, 
  VolumeX,
  Copy, 
  Share2, 
  Printer, 
  Check, 
  FileText,
  ScanEye,
  Calendar,
  MessageSquare,
  Clock,
  History,
  Activity,
  ChevronRight,
  Info,
  Camera as CameraIcon,
  Image as ImageIcon
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { useNavigate } from 'react-router-dom';
import { VoiceInputButton } from '../components/voice/VoiceInputButton';
import { ReportPreviewModal } from '../components/ReportPreviewModal';
import { captureOrPickPhoto, downloadOrSharePdf } from '../services/native';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Clipboard } from '@capacitor/clipboard';

export const DiseaseDetection: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { token, user } = useAuth();
  const { notify } = useNotification();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<'scan' | 'history'>('scan');

  // Input states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFarmId, setSelectedFarmId] = useState<string>('');
  const [selectedCrop, setSelectedCrop] = useState<string>('');
  const [variety, setVariety] = useState<string>('');
  const [growthStage, setGrowthStage] = useState<string>('');
  const [farmerNotes, setFarmerNotes] = useState<string>('');

  // Farms list for dropdown
  const [farms, setFarms] = useState<any[]>([]);
  
  // Execution states
  const [loading, setLoading] = useState<boolean>(false);
  const [assessment, setAssessment] = useState<any>(null);
  const [error, setError] = useState<string>('');
  const [validationMessage, setValidationMessage] = useState<string>('');
  const [generatingPdf, setGeneratingPdf] = useState<boolean>(false);
  const [previewReport, setPreviewReport] = useState<any | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);
  
  // Audio & Utilities
  const [speaking, setSpeaking] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  // Follow-up modal
  const [showFollowUpModal, setShowFollowUpModal] = useState<boolean>(false);
  const [followUpDays, setFollowUpDays] = useState<number>(5);
  const [followUpNotesInput, setFollowUpNotesInput] = useState<string>('');
  const [schedulingFollowUp, setSchedulingFollowUp] = useState<boolean>(false);

  // History list
  const [historyList, setHistoryList] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Load user's farms if authenticated
  useEffect(() => {
    if (token) {
      api.get('/farms')
        .then(res => {
          if (res.data?.success && Array.isArray(res.data.farms)) {
            setFarms(res.data.farms);
            if (res.data.farms.length > 0) {
              setSelectedFarmId(res.data.farms[0]._id);
              if (res.data.farms[0].currentCrops && res.data.farms[0].currentCrops.length > 0) {
                setSelectedCrop(res.data.farms[0].currentCrops[0]);
              }
            }
          }
        })
        .catch(err => console.warn('Error fetching farms for disease scan:', err));
    }
  }, [token]);

  const loadHistory = async () => {
    if (!token) return;
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      const res = await api.get('/diseases/history');
      if (res.data?.success) {
        setHistoryList(Array.isArray(res.data.history) ? res.data.history : []);
      } else {
        setHistoryError(res.data?.message || 'Unable to load scan history.');
      }
    } catch (err: any) {
      setHistoryError(err?.response?.data?.message || 'Failed to load disease scan history from backend.');
    } finally {
      setLoadingHistory(false);
    }
  };

  // Load scan history when tab switches to history
  useEffect(() => {
    if (activeTab === 'history' && token) {
      void loadHistory();
    }
  }, [activeTab, token]);

  const validateFile = (file: File): boolean => {
    setValidationMessage('');
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/jpg'];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      setValidationMessage('Please select a valid image file (JPG, PNG, WEBP, or HEIC).');
      return false;
    }
    if (file.size === 0) {
      setValidationMessage('This file appears empty. Please choose a valid leaf photo.');
      return false;
    }
    if (file.size > 10 * 1024 * 1024) {
      setValidationMessage('File size exceeds 10MB limit. Please upload a smaller leaf image.');
      return false;
    }
    return true;
  };

  const inspectClientImage = (file: File, previewHint?: string): Promise<{ ok: boolean; error?: string; url: string }> => {
    const canCreateObjectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
    const objectUrl = previewHint || (canCreateObjectUrl ? URL.createObjectURL(file) : '');
    return new Promise((resolve) => {
      if (
        !objectUrl ||
        file.type.toLowerCase() === 'image/heic' ||
        (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
      ) {
        resolve({ ok: true, url: objectUrl });
        return;
      }
      const img = new Image();
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: true, url: objectUrl });
        }
      }, 400);
      img.onload = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (img.naturalWidth < 80 || img.naturalHeight < 80) {
          resolve({
            ok: false,
            error: `Image is too small (${img.naturalWidth}x${img.naturalHeight}px). Please upload a clear plant photo at least 80x80 pixels.`,
            url: objectUrl
          });
          return;
        }
        const ratio = img.naturalWidth / img.naturalHeight;
        if (ratio > 3.2 || ratio < 0.31) {
          resolve({
            ok: false,
            error: 'Image aspect ratio looks like a banner or storyboard strip rather than a crop photo. Please upload a single leaf close-up.',
            url: objectUrl
          });
          return;
        }
        // Check whether canvas pixels are nearly solid/blank
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 32;
          canvas.height = 32;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, 32, 32);
            const data = ctx.getImageData(0, 0, 32, 32).data;
            let sum = 0;
            let sumSq = 0;
            const n = data.length / 4;
            for (let i = 0; i < data.length; i += 4) {
              const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
              sum += lum;
              sumSq += lum * lum;
            }
            const mean = sum / n;
            const variance = sumSq / n - mean * mean;
            if (variance < 3) {
              resolve({
                ok: false,
                error: 'Uploaded image appears blank or solid-colored. Please capture a clear photo showing plant leaves.',
                url: objectUrl
              });
              return;
            }
          }
        } catch {
          // Canvas security fallback — server still validates
        }
        resolve({ ok: true, url: objectUrl });
      };
      img.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          ok: false,
          error: 'Could not decode image file. It may be corrupted or an invalid format.',
          url: objectUrl
        });
      };
      img.src = objectUrl;
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!validateFile(file)) return;
      const check = await inspectClientImage(file);
      if (!check.ok) {
        URL.revokeObjectURL(check.url);
        setValidationMessage(check.error || 'Unsuitable image selected.');
        setSelectedFile(null);
        setPreviewUrl(null);
        return;
      }
      setSelectedFile(file);
      setPreviewUrl(check.url);
      setAssessment(null);
      setError('');
      setSpeaking(false);
    }
  };

  const handleNativeCapture = async (source: 'camera' | 'photos' | 'prompt') => {
    try {
      const res = await captureOrPickPhoto({ source });
      if (res.cancelled) return;
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.file) {
        if (!validateFile(res.file)) return;
        const check = await inspectClientImage(res.file, res.previewUrl);
        if (!check.ok) {
          if (check.url && check.url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') {
            URL.revokeObjectURL(check.url);
          }
          setValidationMessage(check.error || 'Unsuitable image selected.');
          return;
        }
        setSelectedFile(res.file);
        setPreviewUrl(res.previewUrl || check.url);
        setAssessment(null);
        setError('');
        setSpeaking(false);
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to capture or select photo.');
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please select a leaf photo to analyze.');
      return;
    }

    if (!validateFile(selectedFile)) return;

    setError('');
    setLoading(true);

    const formData = new FormData();
    formData.append('image', selectedFile);
    if (selectedFarmId) formData.append('farmId', selectedFarmId);
    if (selectedCrop) formData.append('crop', selectedCrop);
    if (variety) formData.append('variety', variety);
    if (growthStage) formData.append('growthStage', growthStage);
    if (farmerNotes) formData.append('farmerNotes', farmerNotes);

    try {
      const res = await api.post(`/diseases/analyze?lang=${i18n.language}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (res.data && res.data.success) {
        setAssessment(res.data.assessment);
      } else {
        setError(res.data?.message || 'Failed to complete disease analysis.');
      }
    } catch (err: any) {
      console.error('Disease scan error:', err);
      setError(err.response?.data?.message || 'Failed to analyze crop image.');
    } finally {
      setLoading(false);
    }
  };

  const handleScheduleFollowUp = async () => {
    if (!assessment?.id) return;
    setSchedulingFollowUp(true);
    try {
      const res = await api.post(`/diseases/${assessment.id}/follow-up`, {
        days: followUpDays,
        notes: followUpNotesInput
      });
      if (res.data?.success) {
        setAssessment((prev: any) => ({
          ...prev,
          followUpStatus: 'scheduled',
          followUpDate: res.data.scan?.followUpDate
        }));
        setShowFollowUpModal(false);
        alert(`Follow-up successfully scheduled in ${followUpDays} days!`);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to schedule follow-up.');
    } finally {
      setSchedulingFollowUp(false);
    }
  };

  const handleAskExpert = () => {
    if (!assessment) return;
    navigate('/experts', {
      state: {
        prefill: {
          crop: assessment.crop,
          diseaseName: assessment.diseaseName,
          severity: assessment.severity,
          symptoms: assessment.symptoms?.join(', '),
          imageUrl: assessment.imageUri,
          scanDate: assessment.analyzedAt
        }
      }
    });
  };

  const handleReadAloud = () => {
    if (!assessment) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      notify.warning(t('voice.tts_unsupported', 'Speech synthesis is not supported on this device.'), 'Voice');
      return;
    }

    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    window.speechSynthesis.cancel();

    const cropName = selectedCrop || assessment.crop || 'Crop';
    const localizedDisease = assessment.diseaseName || '';
    const localizedSeverity = assessment.severity || '';
    const localizedSymptoms = assessment.symptoms?.length ? assessment.symptoms.slice(0, 3).join(', ') : '';
    const immediateAction = assessment.recommendedActions?.[0]?.title || assessment.organicTreatment?.[0] || '';

    let summaryText = '';
    if (i18n.language === 'hi') {
      summaryText = `${cropName} फसल स्वास्थ्य जांच: पहचाना गया रोग ${localizedDisease} है। रोग की गंभीरता ${localizedSeverity} है। मुख्य लक्षण: ${localizedSymptoms}। अनुशंसित प्राथमिक उपाय: ${immediateAction}।`;
    } else if (i18n.language === 'gu') {
      summaryText = `${cropName} પાક સ્વાસ્થ્ય તપાસ: નિદાન થયેલ રોગ ${localizedDisease} છે. તીવ્રતા ${localizedSeverity} છે. મુખ્ય લક્ષણો: ${localizedSymptoms}. ભલામણ કરેલ પગલાં: ${immediateAction}.`;
    } else {
      summaryText = `The Khedut Crop Health Check: Diagnosed condition for ${cropName} is ${localizedDisease}. Severity level is ${localizedSeverity}. Observed symptoms: ${localizedSymptoms}. Immediate recommended action: ${immediateAction}.`;
    }

    const utterance = new SpeechSynthesisUtterance(summaryText);
    const localeMap: Record<string, string> = {
      en: 'en-IN', hi: 'hi-IN', gu: 'gu-IN', mr: 'mr-IN', pa: 'pa-IN',
      bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', kn: 'kn-IN', ml: 'ml-IN'
    };
    utterance.lang = localeMap[i18n.language] || 'en-IN';
    utterance.rate = 0.95;

    const setVoiceAndSpeak = () => {
      try {
        const voices = window.speechSynthesis.getVoices();
        if (voices && voices.length > 0) {
          const matched = voices.find(v => v.lang.toLowerCase().replace('_', '-').startsWith(i18n.language.toLowerCase()))
            || voices.find(v => v.lang.toLowerCase().includes(utterance.lang.toLowerCase()));
          if (matched) utterance.voice = matched;
        }
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = (e) => {
          console.warn('Speech synthesis error:', e);
          setSpeaking(false);
        };
        setSpeaking(true);
        window.speechSynthesis.speak(utterance);
      } catch (speechErr) {
        console.warn('Speech execution error:', speechErr);
        setSpeaking(false);
      }
    };

    const currentVoices = window.speechSynthesis.getVoices();
    if (!currentVoices || currentVoices.length === 0) {
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.onvoiceschanged = null;
        setVoiceAndSpeak();
      };
      setTimeout(setVoiceAndSpeak, 250);
    } else {
      setVoiceAndSpeak();
    }
  };

  const handleCopyText = async () => {
    if (!assessment) return;
    const cropName = selectedCrop || assessment.crop || 'Crop';
    const txt = `THE KHEDUT - Crop Health Assessment\n-----------------------------\nCrop: ${cropName}\nCondition: ${assessment.condition || 'DIAGNOSED'}\nDisease: ${assessment.diseaseName}${assessment.scientificName ? ` (${assessment.scientificName})` : ''}\nSeverity: ${assessment.severity}\nSymptoms: ${assessment.symptoms?.join(', ') || 'N/A'}\nAction Plan: ${assessment.recommendedActions?.map((a: any) => a.title || a).join(' | ') || assessment.organicTreatment?.[0] || 'Consult agronomist'}\n\nGenerated via The Khedut: https://thekhedut.ai`;

    let copiedSuccessfully = false;

    // 1. Try Native Capacitor Clipboard
    if (Capacitor.isNativePlatform()) {
      try {
        await Clipboard.write({ string: txt });
        copiedSuccessfully = true;
      } catch (clipErr) {
        console.warn('[Native Clipboard Warning]', clipErr);
      }
    }

    // 2. Try Browser Clipboard API
    if (!copiedSuccessfully && navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(txt);
        copiedSuccessfully = true;
      } catch (err) {
        console.warn('Clipboard writeText failed, falling back:', err);
      }
    }

    // 3. Fallback textarea copy
    if (!copiedSuccessfully) {
      try {
        const textArea = document.createElement('textarea');
        textArea.value = txt;
        textArea.style.position = 'fixed';
        textArea.style.left = '-9999px';
        textArea.style.top = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        copiedSuccessfully = document.execCommand('copy');
        document.body.removeChild(textArea);
      } catch (fallbackErr) {
        console.error('Fallback copy failed:', fallbackErr);
      }
    }

    if (copiedSuccessfully) {
      setCopied(true);
      notify.success(t('common.copied') || 'Assessment summary copied to clipboard!', t('common.copied') || 'Copied');
      setTimeout(() => setCopied(false), 2000);
    } else {
      notify.warning(txt, t('common.copy') || 'Copy');
    }
  };

  const handleShare = async () => {
    if (!assessment) return;
    const cropName = selectedCrop || assessment.crop || 'Crop';
    const txt = `THE KHEDUT Crop Health Assessment:\nCrop: ${cropName}\nDisease: ${assessment.diseaseName}\nCondition: ${assessment.condition || 'DIAGNOSED'}\nSeverity: ${assessment.severity}\nRecommended Action: ${assessment.recommendedActions?.[0]?.title || assessment.organicTreatment?.[0] || 'Consult agronomist'}\n\nVerified by The Khedut: https://thekhedut.ai`;
    const shareTitle = `${assessment.diseaseName} - The Khedut Diagnosis`;

    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: shareTitle,
          text: txt,
          dialogTitle: t('common.share') || 'Share Diagnosis',
        });
        return;
      } catch (capErr: any) {
        if (capErr?.message?.includes('canceled') || capErr?.message?.includes('dismissed') || capErr?.code === '10') {
          return; // User dismissed share dialog
        }
        console.warn('[Native Share Warning]', capErr);
      }
    }

    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: txt,
        });
        return;
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.warn('Web Share API error:', err);
        } else {
          return; // User canceled
        }
      }
    }

    await handleCopyText();
  };

  const handleDownloadPdf = async () => {
    if (!assessment) return;
    if (!token) {
      notify.warning('Please create an account or sign in to export official PDF diagnosis statements.', 'Sign In Required');
      navigate('/register');
      return;
    }

    if (generatingPdf) return;

    setGeneratingPdf(true);
    notify.info('Generating official The Khedut pathology diagnostic statement...', 'Processing PDF');

    try {
      // 1. Generate & persist report in MongoDB & storage
      const genRes = await api.post('/reports/generate', {
        type: 'disease',
        scanId: assessment._id,
        diseaseName: assessment.diseaseName,
        lang: i18n.language
      });

      if (genRes.data?.success && genRes.data.report) {
        const rep = genRes.data.report;
        notify.success('Diagnostic statement generated & archived!', 'Report Ready');

        // 2. Fetch preview blob
        const prevRes = await api.get(`/reports/${rep.reportId || rep.id}/preview`, {
          responseType: 'blob'
        });

        if (prevRes.data) {
          const blob = new Blob([prevRes.data], { type: 'application/pdf' });
          const blobUrl = URL.createObjectURL(blob);
          setPreviewBlobUrl(blobUrl);
          setPreviewReport(rep);
          setIsPreviewOpen(true);
        }
      } else {
        throw new Error(genRes.data?.message || 'Report generation failed');
      }
    } catch (err: any) {
      console.error('PDF Preview generation error:', err);
      notify.error(err.response?.data?.message || err.message || t('disease.pdf_error', 'Unable to generate report. Please try again.'), 'Generation Failed');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadFromPreview = async () => {
    if (!previewReport?.reportId && !previewReport?.id) return;
    const repId = previewReport.reportId || previewReport.id;
    try {
      const res = await api.get(`/reports/${repId}/download`, {
        responseType: 'blob'
      });
      if (res.data) {
        const filename = `TheKhedut_Disease_${assessment?.crop || 'Leaf'}.pdf`;
        await downloadOrSharePdf(res.data, filename, {
          title: `The Khedut Disease Diagnosis - ${assessment?.diseaseName || 'Crop Report'}`,
          text: `The Khedut Pathology Diagnosis: ${assessment?.diseaseName || ''}`
        });
        notify.success('Pathology PDF ready!', 'Download Complete');
      }
    } catch (err) {
      notify.error('Download failed. Please try again.', 'Download Error');
    }
  };

  const handleReset = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setAssessment(null);
    setError('');
    setValidationMessage('');
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
  };

  const getConditionBadgeStyle = (condition: string) => {
    switch (condition) {
      case 'HEALTHY':
        return 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200';
      case 'POSSIBLE_DISEASE':
        return 'bg-red-100 dark:bg-red-950/40 text-red-800 dark:text-red-300 border-red-200';
      case 'POSSIBLE_PEST_DAMAGE':
        return 'bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200';
      case 'NUTRIENT_RELATED_SYMPTOMS':
      case 'ENVIRONMENTAL_STRESS':
        return 'bg-blue-100 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border-blue-200';
      default:
        return 'bg-gray-100 dark:bg-dark-800 text-gray-700 dark:text-dark-300 border-gray-200';
    }
  };

  const getSeverityBadgeStyle = (severity: string) => {
    switch (severity) {
      case 'high':
        return 'bg-red-500 text-white font-bold';
      case 'moderate':
        return 'bg-amber-500 text-white font-bold';
      case 'low':
        return 'bg-emerald-500 text-white font-bold';
      default:
        return 'bg-gray-500 text-white font-bold';
    }
  };

  return (
    <div className="space-y-6 pb-12 print:p-0 print:bg-white print:text-black text-left">
      {/* Page Header */}
      <div className="bg-gradient-to-r from-emerald-600 to-teal-800 text-white p-6 rounded-3xl shadow-lg print:hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ScanEye size={24} className="text-emerald-300" />
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">{t('disease.title')}</h1>
          </div>
          <p className="text-emerald-100 text-xs md:text-sm mt-1 font-medium max-w-2xl">
            {t('disease.subtitle')}
          </p>
        </div>

        {/* Navigation Tabs */}
        {token && (
          <div className="flex items-center gap-1.5 bg-black/20 p-1.5 rounded-2xl backdrop-blur-sm self-stretch md:self-auto justify-center">
            <button
              onClick={() => setActiveTab('scan')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'scan' ? 'bg-white text-emerald-800 shadow-sm' : 'text-emerald-100 hover:text-white'
              }`}
            >
              <ScanEye size={14} /> {t('disease.tabs.scan')}
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'history' ? 'bg-white text-emerald-800 shadow-sm' : 'text-emerald-100 hover:text-white'
              }`}
            >
              <History size={14} /> {t('disease.tabs.history')}
            </button>
          </div>
        )}
      </div>

      {activeTab === 'scan' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Scanner Controls (5 cols) */}
          <div className="lg:col-span-5 bg-white dark:bg-dark-900 rounded-3xl p-6 border border-gray-100 dark:border-dark-800/30 shadow-sm print:hidden space-y-4">
            <h3 className="font-extrabold text-base text-gray-800 dark:text-dark-100 pb-2 border-b border-gray-50 dark:border-dark-850 flex items-center justify-between">
              <span>{t('disease.uploader.title')}</span>
              <span className="text-[10px] text-brand-600 dark:text-brand-400 font-bold uppercase bg-brand-50 dark:bg-brand-950/40 px-2 py-0.5 rounded-md">
                AI Leaf Diagnosis
              </span>
            </h3>

            {/* Farm & Crop Context Selectors */}
            {user && (
              <div className="space-y-3 bg-gray-50/70 dark:bg-dark-950/40 p-3.5 rounded-2xl border border-gray-100 dark:border-dark-800/40">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">{t('disease.uploader.context_title')}</span>
                
                {farms.length > 0 && (
                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 dark:text-dark-300 block mb-1">{t('disease.uploader.target_farm')}</label>
                    <select
                      value={selectedFarmId}
                      onChange={(e) => {
                        setSelectedFarmId(e.target.value);
                        const found = farms.find(f => f._id === e.target.value);
                        if (found && found.currentCrops?.length > 0) {
                          setSelectedCrop(found.currentCrops[0]);
                        }
                      }}
                      className="w-full text-xs font-medium bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-800 rounded-xl p-2 text-gray-800 dark:text-dark-100"
                    >
                      {farms.map((f: any) => (
                        <option key={f._id} value={f._id}>{f.name} ({f.village || f.district || 'Farm'})</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 dark:text-dark-300 block mb-1">{t('disease.uploader.crop_type')}</label>
                    <input
                      type="text"
                      placeholder="e.g. Tomato, Wheat"
                      value={selectedCrop}
                      onChange={(e) => setSelectedCrop(e.target.value)}
                      className="w-full text-xs font-medium bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-800 rounded-xl p-2 text-gray-800 dark:text-dark-100"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 dark:text-dark-300 block mb-1">{t('disease.uploader.growth_stage')}</label>
                    <input
                      type="text"
                      placeholder="e.g. Flowering, Seedling"
                      value={growthStage}
                      onChange={(e) => setGrowthStage(e.target.value)}
                      className="w-full text-xs font-medium bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-800 rounded-xl p-2 text-gray-800 dark:text-dark-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-gray-600 dark:text-dark-300 block mb-1">
                    {t('disease.uploader.farmer_notes') || 'Farmer Notes / Observations'}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      placeholder={t('disease.uploader.farmer_notes_placeholder') || "e.g. Yellow spots appeared 2 days ago after rain"}
                      value={farmerNotes}
                      onChange={(e) => setFarmerNotes(e.target.value)}
                      className="w-full text-xs font-medium bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-800 rounded-xl p-2 pr-12 text-gray-800 dark:text-dark-100"
                    />
                    <div className="absolute right-1 top-1">
                      <VoiceInputButton
                        onTranscript={(text) => setFarmerNotes(prev => (prev ? `${prev} ${text}` : text))}
                        lang={i18n.language}
                        size="sm"
                        showTextFeedback
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {validationMessage && (
              <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 rounded-xl text-xs text-amber-700 dark:text-amber-300">
                <Info size={16} className="shrink-0 mt-0.5" />
                <span>{validationMessage}</span>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2.5 p-3.5 bg-red-50 dark:bg-red-950/20 border border-red-200/50 dark:border-red-900/30 rounded-xl text-xs md:text-sm text-red-600 dark:text-red-400">
                <ShieldAlert size={18} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {!previewUrl ? (
              <div className="space-y-3">
                <div 
                  onClick={() => {
                    if (Capacitor.isNativePlatform()) {
                      handleNativeCapture('prompt');
                    }
                  }}
                  className="border-2 border-dashed border-gray-200 dark:border-dark-850 hover:border-brand-500 rounded-3xl flex flex-col items-center justify-center p-6 cursor-pointer transition-all duration-200 group bg-gray-50/50 dark:bg-dark-950/25 text-center relative"
                >
                  <Upload className="w-10 h-10 text-gray-400 group-hover:text-brand-500 transition-colors duration-150 mb-2" />
                  <span className="font-bold text-sm text-gray-700 dark:text-dark-200">{t('disease.uploader.drag_drop')}</span>
                  <span className="text-[10px] text-gray-400 dark:text-dark-500 mt-1 font-semibold uppercase">{t('disease.uploader.file_limits')}</span>
                  
                  {!Capacitor.isNativePlatform() && (
                    <input type="file" onChange={handleFileChange} className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" accept="image/*" />
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleNativeCapture('camera')}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-2xl text-xs font-bold transition-all shadow-sm active:scale-95"
                  >
                    <CameraIcon size={16} className="text-emerald-600 dark:text-emerald-400" />
                    <span>Take Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNativeCapture('photos')}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 rounded-2xl text-xs font-bold transition-all shadow-sm active:scale-95"
                  >
                    <ImageIcon size={16} className="text-blue-600 dark:text-blue-400" />
                    <span>Open Gallery</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative rounded-2xl overflow-hidden shadow-inner border border-gray-100 dark:border-dark-800/50 aspect-video bg-gray-50 dark:bg-dark-950">
                  <img src={previewUrl} alt="Leaf preview" className="w-full h-full object-cover" />
                  {!assessment && !loading && (
                    <button 
                      onClick={handleReset}
                      className="absolute top-3 right-3 px-3 py-1 bg-black/60 backdrop-blur-sm text-white text-[10px] font-bold rounded-lg hover:bg-black/80 transition-colors min-h-[30px]"
                    >
                      {t('common.cancel')}
                    </button>
                  )}
                </div>

                {!assessment && (
                  <button
                    onClick={handleUpload}
                    disabled={loading}
                    className="btn-primary w-full py-3.5 min-h-[44px]"
                  >
                    {loading ? (
                      <>
                        <RefreshCw className="animate-spin" size={16} />
                        <span>{t('disease.uploader.btn_scanning')}</span>
                      </>
                    ) : (
                      <span>{t('disease.uploader.btn_scan')}</span>
                    )}
                  </button>
                )}

                {assessment && (
                  <button
                    onClick={handleReset}
                    className="btn-secondary w-full py-3 min-h-[44px]"
                  >
                    {t('disease.uploader.btn_another')}
                  </button>
                )}
              </div>
            )}


          </div>

          {/* Assessment Results Display (7 cols) */}
          <div className="lg:col-span-7 bg-white dark:bg-dark-900 rounded-3xl p-6 border border-gray-100 dark:border-dark-800/30 shadow-sm min-h-[300px]">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-20 text-brand-600 gap-3">
                <div className="w-10 h-10 border-4 border-t-transparent border-brand-500 rounded-full animate-spin"></div>
                <p className="text-xs text-gray-400 font-semibold uppercase animate-pulse">Evaluating visual symptoms & environmental risk signals...</p>
              </div>
            ) : assessment ? (
              <div className="space-y-6 text-left">
                {/* Actions Toolbar */}
                <div className="flex flex-wrap gap-2 justify-end border-b border-gray-50 dark:border-dark-850 pb-3.5 print:hidden">
                  <button
                    onClick={handleReadAloud}
                    className={`p-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 min-h-[38px] ${
                      speaking 
                        ? 'bg-amber-50 border-amber-200 text-amber-600 dark:bg-amber-950/20' 
                        : 'bg-white dark:bg-dark-900 border-gray-200 dark:border-dark-800 text-gray-600 hover:text-brand-600'
                    }`}
                  >
                    {speaking ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    <span>{speaking ? t('common.stop') : t('common.read_aloud')}</span>
                  </button>
                  <button
                    onClick={handleCopyText}
                    className="p-2 bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-800 rounded-xl text-gray-600 hover:text-brand-600 text-xs font-bold flex items-center gap-1.5 min-h-[38px]"
                  >
                    {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                    <span>{copied ? t('common.copied') : t('common.copy')}</span>
                  </button>
                  <button
                    onClick={handleShare}
                    className="p-2 bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-800 rounded-xl text-gray-600 hover:text-brand-600 text-xs font-bold flex items-center gap-1.5 min-h-[38px]"
                  >
                    <Share2 size={14} />
                    <span>{t('common.share')}</span>
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="p-2 bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-800 rounded-xl text-gray-600 hover:text-brand-600 text-xs font-bold flex items-center gap-1.5 min-h-[38px]"
                  >
                    <Printer size={14} />
                    <span>{t('common.print')}</span>
                  </button>
                </div>

                {/* Condition Status & Disease Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100 dark:border-dark-800">
                  <div className="space-y-1">
                    <div className="flex flex-wrap gap-2 items-center">
                      <span className={`text-[10px] font-extrabold px-3 py-0.5 rounded-full uppercase border ${getConditionBadgeStyle(assessment.condition)}`}>
                        {t(`disease.condition.${assessment.condition}`, { defaultValue: assessment.condition.replace(/_/g, ' ') })}
                      </span>
                      <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase ${getSeverityBadgeStyle(assessment.severity)}`}>
                        {t(`disease.severity.${assessment.severity}`, { defaultValue: assessment.severity })}
                      </span>
                      <span className="text-[10px] font-bold bg-gray-100 dark:bg-dark-800 text-gray-600 dark:text-dark-300 px-2 py-0.5 rounded-full uppercase">
                        {t(`disease.confidence.${assessment.confidence}`, { defaultValue: assessment.confidence })} ({(assessment.confidenceScore * 100).toFixed(0)}%)
                      </span>
                    </div>
                    
                    <h3 className="font-extrabold text-xl md:text-2xl text-gray-800 dark:text-dark-100 pt-1 leading-tight">
                      {assessment.diseaseName}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-dark-400 font-semibold italic">
                      Crop: <span className="text-brand-600 dark:text-brand-400 font-bold">{assessment.crop}</span> | Scientific: {assessment.scientificName} | Local: {assessment.localName}
                    </p>
                  </div>
                  {(previewUrl || (assessment.imageUri && !assessment.imageUri.includes('unsplash.com'))) && (
                    <div className="shrink-0">
                      <img
                        src={
                          previewUrl ||
                          (assessment.imageUri?.startsWith('/api/')
                            ? `${getApiBaseUrl().replace(/\/api$/, '')}${assessment.imageUri}`
                            : assessment.imageUri)
                        }
                        alt="Analyzed crop upload"
                        className="w-20 h-20 rounded-2xl object-cover border border-gray-200 dark:border-dark-700 shadow-xs"
                      />
                    </div>
                  )}
                </div>

                {/* Clear separation: Visual Image Evidence vs Farmer Observations */}
                {(assessment.visualObservations?.length > 0 || assessment.farmerObservations || assessment.farmerNotes) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-dark-850 border border-slate-200/70 dark:border-dark-800">
                      <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-dark-300 mb-1.5">
                        Visual Image Findings
                      </h4>
                      {assessment.visualObservations?.length > 0 ? (
                        <ul className="space-y-1 text-xs text-slate-700 dark:text-dark-200">
                          {assessment.visualObservations.map((obs: string, idx: number) => (
                            <li key={idx}>• {obs}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-500 italic">No clear disease pattern confirmed visually from the image.</p>
                      )}
                    </div>
                    <div className="p-3.5 rounded-2xl bg-amber-50/50 dark:bg-amber-950/10 border border-amber-200/60 dark:border-amber-900/30">
                      <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300 mb-1.5">
                        Farmer Notes (Secondary Context)
                      </h4>
                      <p className="text-xs text-slate-700 dark:text-dark-200">
                        {assessment.farmerObservations || assessment.farmerNotes || 'No additional written farmer observations provided.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Progression Note */}
                {assessment.progressionNote && (
                  <div className="p-3 bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/60 dark:border-blue-900/30 rounded-2xl text-xs text-blue-700 dark:text-blue-300 flex items-start gap-2">
                    <History size={16} className="shrink-0 mt-0.5" />
                    <span>{assessment.progressionNote}</span>
                  </div>
                )}

                {/* Environmental Context Box (Step 17 + Step 18 Integration) */}
                {assessment.environmentalContext && (
                  <div className="bg-emerald-50/30 dark:bg-emerald-950/10 border border-emerald-100 dark:border-emerald-900/20 p-4 rounded-2xl space-y-2">
                    <h4 className="font-bold text-xs md:text-sm text-emerald-800 dark:text-emerald-400 flex items-center gap-1.5">
                      <Activity size={16} /> {t('disease.sections.env_context')}
                    </h4>
                    <p className="text-xs text-gray-600 dark:text-dark-300 leading-relaxed">
                      {assessment.environmentalContext.favorabilityNote}
                    </p>
                    <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-gray-500 dark:text-dark-400 font-medium">
                      {typeof assessment.environmentalContext.temperature === 'number' && (
                        <span>Temp: <strong>{assessment.environmentalContext.temperature}°C</strong></span>
                      )}
                      {typeof assessment.environmentalContext.humidity === 'number' && (
                        <span>Humidity: <strong>{assessment.environmentalContext.humidity}%</strong></span>
                      )}
                      {typeof assessment.environmentalContext.rainProb === 'number' && (
                        <span>Rain Chance: <strong>{assessment.environmentalContext.rainProb}%</strong></span>
                      )}
                      {typeof assessment.environmentalContext.soilMoisture === 'number' && (
                        <span>Soil Moisture: <strong>{assessment.environmentalContext.soilMoisture}%</strong></span>
                      )}
                    </div>
                  </div>
                )}

                {/* Observed Symptoms & Evidence */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <h4 className="font-bold text-xs md:text-sm text-gray-800 dark:text-dark-200 flex items-center gap-1.5 mb-2">
                      <AlertTriangle className="text-amber-500" size={16} /> {t('disease.sections.symptoms')}
                    </h4>
                    <ul className="space-y-1 bg-gray-50/50 dark:bg-dark-850/30 p-3 rounded-2xl border border-gray-150 dark:border-dark-800/20">
                      {assessment.symptoms?.map((sym: string, sIdx: number) => (
                        <li key={sIdx} className="text-xs text-gray-600 dark:text-dark-350 flex items-start gap-1">
                          <span className="text-amber-500 font-bold">•</span>
                          <span>{sym}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="font-bold text-xs md:text-sm text-gray-800 dark:text-dark-200 flex items-center gap-1.5 mb-2">
                      <AlertTriangle className="text-red-500" size={16} /> {t('disease.sections.causes')}
                    </h4>
                    <ul className="space-y-1 bg-gray-50/50 dark:bg-dark-850/30 p-3 rounded-2xl border border-gray-150 dark:border-dark-800/20">
                      {assessment.possibleCauses?.map((cause: string, idx: number) => (
                        <li key={idx} className="text-xs text-gray-600 dark:text-dark-350 flex items-start gap-1">
                          <span className="text-red-500 font-bold">•</span>
                          <span>{cause}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Structured Action Plan */}
                {assessment.recommendedActions && assessment.recommendedActions.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="font-extrabold text-xs md:text-sm text-gray-800 dark:text-dark-200 flex items-center gap-1.5">
                      <Sparkles size={16} className="text-brand-600" /> {t('disease.sections.action_plan')}
                    </h4>
                    <div className="grid grid-cols-1 gap-2.5">
                      {assessment.recommendedActions.map((act: any, aIdx: number) => (
                        <div key={aIdx} className="p-3 bg-gray-50 dark:bg-dark-850 rounded-2xl border border-gray-100 dark:border-dark-800/50 flex items-start gap-3">
                          <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded uppercase shrink-0 ${
                            act.actionType === 'IMMEDIATE_CHECK' ? 'bg-red-100 text-red-700' :
                            act.actionType === 'MONITOR' ? 'bg-amber-100 text-amber-700' :
                            act.actionType === 'PREVENTION' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                          }`}>
                            {act.actionType.replace('_', ' ')}
                          </span>
                          <div>
                            <h5 className="font-bold text-xs text-gray-800 dark:text-dark-100">{act.title}</h5>
                            <p className="text-[11px] text-gray-500 dark:text-dark-400 mt-0.5">{act.details}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Safe Pesticide Medicine Details */}
                {assessment.pesticideDetails && (
                  <div className="bg-brand-50/20 dark:bg-brand-950/5 border border-brand-100/50 dark:border-brand-900/10 p-4 rounded-3xl space-y-3">
                    <h4 className="font-extrabold text-sm text-brand-800 dark:text-brand-400 flex items-center gap-1.5 border-b border-brand-100 dark:border-brand-900/25 pb-2">
                      <Sparkles size={16} /> {t('disease.sections.treatment')}
                    </h4>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs md:text-sm">
                      <div>
                        <span className="font-bold text-gray-400 block text-[10px] uppercase">{t('disease.sections.active_ingredient')}</span>
                        <span className="font-bold text-gray-800 dark:text-dark-200">{assessment.pesticideDetails.localName} ({assessment.pesticideDetails.englishName})</span>
                      </div>
                      <div>
                        <span className="font-bold text-gray-400 block text-[10px] uppercase">{t('disease.sections.formulations')}</span>
                        <span className="font-medium text-gray-800 dark:text-dark-300">{assessment.pesticideDetails.brands?.join(', ')}</span>
                      </div>
                    </div>

                    <div className="text-xs text-red-600 dark:text-red-400 bg-red-50/60 dark:bg-red-950/20 p-2.5 rounded-xl border border-red-100 dark:border-red-900/20 flex items-start gap-2">
                      <ShieldAlert size={14} className="shrink-0 mt-0.5" />
                      <span>{assessment.chemicalSafetyNotice}</span>
                    </div>
                  </div>
                )}

                {/* Organic vs Chemical Treatments */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-emerald-50/20 dark:bg-emerald-950/5 border border-emerald-100/50 dark:border-emerald-900/10 p-4 rounded-2xl">
                    <h4 className="font-bold text-xs md:text-sm text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 mb-2.5">
                      <CheckCircle2 size={16} /> {t('disease.sections.organic')}
                    </h4>
                    <ul className="space-y-1.5">
                      {assessment.organicTreatment?.map((item: string, idx: number) => (
                        <li key={idx} className="text-xs text-gray-600 dark:text-dark-300 flex items-start gap-1">
                          <span className="text-emerald-500 font-bold shrink-0">✓</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="bg-red-50/20 dark:bg-red-950/5 border border-red-100/50 dark:border-red-900/10 p-4 rounded-2xl">
                    <h4 className="font-bold text-xs md:text-sm text-red-600 dark:text-red-400 flex items-center gap-1.5 mb-2.5">
                      <ShieldAlert size={16} /> {t('disease.sections.chemical')}
                    </h4>
                    <ul className="space-y-1.5">
                      {assessment.chemicalTreatment?.map((item: string, idx: number) => (
                        <li key={idx} className="text-xs text-gray-600 dark:text-dark-300 flex items-start gap-1">
                          <span className="text-red-500 font-bold shrink-0">⚠</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Limitations */}
                <p className="text-[11px] text-gray-400 dark:text-dark-500 italic bg-gray-50 dark:bg-dark-950/30 p-3 rounded-xl border border-gray-100 dark:border-dark-850">
                  Note: {assessment.limitations}
                </p>

                {/* Primary Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-50 dark:border-dark-850 pt-4 print:hidden">
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={handleAskExpert}
                      className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm min-h-[40px] transition-colors"
                    >
                      <MessageSquare size={14} /> {t('disease.actions.ask_expert')}
                    </button>
                    {user && (
                      <button
                        onClick={() => setShowFollowUpModal(true)}
                        className="px-4 py-2.5 bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300 font-bold rounded-xl text-xs flex items-center gap-1.5 border border-brand-200/50 min-h-[40px] transition-colors"
                      >
                        <Calendar size={14} /> 
                        {assessment.followUpStatus === 'scheduled' ? t('disease.actions.recheck_scheduled') : t('disease.actions.schedule_recheck')}
                      </button>
                    )}
                  </div>

                  <button
                    onClick={handleDownloadPdf}
                    disabled={generatingPdf}
                    className="px-4 py-2.5 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm min-h-[40px] transition-colors"
                  >
                    {generatingPdf ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" />
                        <span>{t('disease.generating_pdf', 'Generating report...')}</span>
                      </>
                    ) : (
                      <>
                        <FileText size={14} />
                        <span>{t('disease.actions.download_pdf')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-20 text-gray-400">
                <FileText size={48} className="text-gray-300 dark:text-dark-800 mb-3" />
                <p className="font-bold text-sm text-gray-700 dark:text-dark-300">{t('disease.empty.title')}</p>
                <p className="text-[11px] text-gray-400 mt-0.5 max-w-sm text-center">
                  {t('disease.empty.desc')}
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* History Timeline Tab */
        <div className="bg-white dark:bg-dark-900 rounded-3xl p-6 border border-gray-100 dark:border-dark-800/30 shadow-sm space-y-4">
          <div className="pb-2 border-b border-gray-50 dark:border-dark-850 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-base text-gray-800 dark:text-dark-100">
                Scan History & Re-check Timeline
              </h3>
              <p className="text-[11px] text-gray-400">
                Verified diagnoses are stored privately for up to 7 days (newest first) and expired scans are removed automatically.
              </p>
            </div>
            <span className="text-xs font-semibold text-gray-400 shrink-0">{historyList.length} Scans Logged</span>
          </div>

          {historyError ? (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between">
              <span>{historyError}</span>
              <button type="button" onClick={loadHistory} className="underline font-bold">Retry</button>
            </div>
          ) : loadingHistory ? (
            <div className="py-12 text-center text-gray-400">
              <div className="w-8 h-8 border-3 border-t-transparent border-brand-500 rounded-full animate-spin mx-auto mb-2"></div>
              <p className="text-xs font-semibold">Loading scan history log...</p>
            </div>
          ) : historyList.length === 0 ? (
            <div className="py-16 text-center text-gray-400 space-y-2">
              <History size={40} className="mx-auto text-gray-300 dark:text-dark-800" />
              <p className="font-bold text-sm">No historical leaf scans found</p>
              <p className="text-xs text-gray-400">Run a scan on your crop to build a health timeline.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {historyList.map((item: any) => (
                <div 
                  key={item._id}
                  className="p-4 bg-gray-50/70 dark:bg-dark-950/40 rounded-2xl border border-gray-100 dark:border-dark-800/40 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3">
                    {item.imageUri && !item.imageUri.includes('unsplash.com') ? (
                      <img
                        src={
                          item.imageUri.startsWith('/api/')
                            ? `${getApiBaseUrl().replace(/\/api$/, '')}${item.imageUri}`
                            : item.imageUri
                        }
                        alt="Scan"
                        className="w-14 h-14 rounded-xl object-cover shrink-0 border border-gray-200 dark:border-dark-800"
                      />
                    ) : (
                      <div className="w-14 h-14 bg-gray-200 dark:bg-dark-800 rounded-xl flex items-center justify-center shrink-0 text-gray-400">
                        <ScanEye size={20} />
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`text-[9px] font-extrabold px-2.5 py-0.5 rounded-full uppercase border ${getConditionBadgeStyle(item.condition || 'POSSIBLE_DISEASE')}`}>
                          {item.condition ? item.condition.replace(/_/g, ' ') : 'DISEASE'}
                        </span>
                        <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded-full uppercase ${getSeverityBadgeStyle(item.severity || 'moderate')}`}>
                          {item.severity || 'moderate'}
                        </span>
                      </div>
                      <h4 className="font-bold text-sm text-gray-800 dark:text-dark-100 mt-1">{item.diseaseName}</h4>
                      <p className="text-[11px] text-gray-500 dark:text-dark-400">
                        Crop: <strong>{item.crop || 'Crop'}</strong> • Scanned on {new Date(item.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end md:self-auto">
                    {item.followUpDate && (
                      <span className="text-[10px] font-semibold text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950/40 px-2.5 py-1 rounded-lg border border-brand-100 dark:border-brand-900/20 flex items-center gap-1">
                        <Clock size={12} /> Follow-up: {new Date(item.followUpDate).toLocaleDateString()}
                      </span>
                    )}
                    <button
                      onClick={() => {
                        setAssessment(item);
                        setActiveTab('scan');
                      }}
                      className="px-3 py-1.5 bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-800 rounded-xl text-xs font-bold text-gray-700 dark:text-dark-200 hover:text-brand-600 flex items-center gap-1"
                    >
                      <span>View Report</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Schedule Follow-up Modal */}
      {showFollowUpModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-900 rounded-3xl max-w-md w-full p-6 space-y-4 border border-gray-100 dark:border-dark-800 shadow-xl text-left">
            <h3 className="font-extrabold text-base text-gray-800 dark:text-dark-100 flex items-center gap-2">
              <Calendar size={18} className="text-brand-600" /> Schedule Pathology Re-check
            </h3>
            <p className="text-xs text-gray-500 leading-relaxed">
              Set a follow-up reminder to evaluate symptom progression on <strong>{assessment?.crop}</strong>.
            </p>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-gray-700 dark:text-dark-200 block mb-1">Re-check Schedule</label>
                <div className="grid grid-cols-3 gap-2">
                  {[2, 5, 7].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setFollowUpDays(d)}
                      className={`py-2 rounded-xl text-xs font-bold border transition-all ${
                        followUpDays === d 
                          ? 'bg-brand-500 text-white border-brand-500' 
                          : 'bg-gray-50 dark:bg-dark-850 text-gray-700 dark:text-dark-300 border-gray-200 dark:border-dark-800'
                      }`}
                    >
                      In {d} Days
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 dark:text-dark-200 block mb-1">Follow-up Reminder Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Check if leaf spots have spread or faded"
                  value={followUpNotesInput}
                  onChange={(e) => setFollowUpNotesInput(e.target.value)}
                  className="w-full text-xs bg-gray-50 dark:bg-dark-850 border border-gray-200 dark:border-dark-800 rounded-xl p-2.5 text-gray-800 dark:text-dark-100"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2 justify-end">
              <button
                onClick={() => setShowFollowUpModal(false)}
                className="btn-secondary py-2 px-4 text-xs min-h-[38px]"
              >
                Cancel
              </button>
              <button
                onClick={handleScheduleFollowUp}
                disabled={schedulingFollowUp}
                className="btn-primary py-2 px-4 text-xs min-h-[38px]"
              >
                {schedulingFollowUp ? 'Scheduling...' : 'Set Reminder'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* THE KHEDUT DIAGNOSTIC REPORT PREVIEW MODAL */}
      <ReportPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => {
          setIsPreviewOpen(false);
          setPreviewBlobUrl(null);
        }}
        report={previewReport}
        pdfBlobUrl={previewBlobUrl}
        onDownload={handleDownloadFromPreview}
        showViewMyReports={true}
      />
    </div>
  );
};
