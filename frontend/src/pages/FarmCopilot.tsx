import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api, getBackendOrigin } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from 'react-i18next';
import { 
  Bot, 
  Send, 
  Loader2, 
  Sparkles, 
  MapPin, 
  Sun, 
  Sprout, 
  CloudSun, 
  AlertTriangle, 
  CheckCircle2, 
  Calendar, 
  ListTodo, 
  ShieldAlert, 
  Compass, 
  ChevronRight, 
  PlusCircle, 
  TrendingUp,
  Brain,
  Info,
  Check,
  RefreshCw,
  X
} from 'lucide-react';
import { VoiceInputButton } from '../components/voice/VoiceInputButton';
import { VoiceAssistant } from '../components/VoiceAssistant';

interface StructuredOutput {
  answer: string;
  summary: string;
  observations: string[];
  recommendations: string[];
  actions: Array<{
    title: string;
    priority: 'high' | 'medium' | 'low';
    reason: string;
  }>;
  warnings: string[];
  requiredInformation: string[];
  confidence: number;
  sources: string[];
  generatedAt: string;
}

interface Message {
  id: string;
  role: 'user' | 'model';
  text: string;
  structured?: StructuredOutput;
  timestamp: Date;
}

interface ProactiveInsight {
  id: string;
  type: 'weather' | 'soil' | 'disease' | 'market' | 'harvest';
  severity: 'critical' | 'warning' | 'info';
  title: string;
  description: string;
  actionableStep: string;
}

interface FarmTaskItem {
  _id?: string;
  title: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  durationMinutes?: number;
  completed: boolean;
  category?: string;
}

export const FarmCopilot: React.FC = () => {
  const { user, farmLocation } = useAuth();
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<'chat' | 'daily' | 'weekly' | 'insights'>('chat');
  const [farms, setFarms] = useState<any[]>([]);
  const [selectedFarmId, setSelectedFarmId] = useState<string>('');
  const [farmContext, setFarmContext] = useState<any>(null);
  
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [contextLoading, setContextLoading] = useState(true);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [feedbackRatings, setFeedbackRatings] = useState<Record<string, { rating: 'like' | 'dislike'; reason?: string }>>({});

  // Query handoff from Global Search or external links
  useEffect(() => {
    const passedQuery = (location.state as any)?.initialQuery || searchParams.get('q');
    if (passedQuery && typeof passedQuery === 'string' && passedQuery.trim()) {
      setActiveTab('chat');
      setInput(passedQuery.trim());
      setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  }, [location.state, searchParams]);

  const handleFeedback = (msgId: string, rating: 'like' | 'dislike') => {
    setFeedbackRatings(prev => ({
      ...prev,
      [msgId]: { rating, reason: prev[msgId]?.reason }
    }));
  };

  const handleFeedbackReason = (msgId: string, reason: string) => {
    setFeedbackRatings(prev => ({
      ...prev,
      [msgId]: { rating: prev[msgId]?.rating || 'dislike', reason }
    }));
  };

  // Tab Data States
  const [dailyTasks, setDailyTasks] = useState<FarmTaskItem[]>([]);
  const [weeklyPlan, setWeeklyPlan] = useState<any[]>([]);
  const [insights, setInsights] = useState<ProactiveInsight[]>([]);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading]);

  // Load User Farms & Initial Context (keyed on user.id to avoid duplicate bursts on profile refresh)
  useEffect(() => {
    fetchFarmsAndContext();
  }, [user?.id]);

  const fetchFarmsAndContext = async () => {
    try {
      setContextLoading(true);
      // Fetch user profile or farm list
      const meRes = await api.get('/auth/me');
      const userFarms = meRes.data?.user?.farms || [];
      setFarms(userFarms);

      const targetId = selectedFarmId || (userFarms[0] ? userFarms[0]._id : undefined);
      if (targetId) {
        setSelectedFarmId(targetId);
      }

      await loadContextData(targetId);
    } catch (err) {
      console.warn('[Farm Copilot] Failed to fetch context:', err);
    } finally {
      setContextLoading(false);
    }
  };

  const loadContextData = async (fId?: string) => {
    try {
      const param = fId ? `/${fId}` : '';
      const [ctxRes, insRes, dailyRes, weeklyRes] = await Promise.all([
        api.get(`/copilot/context${param}`).catch(() => null),
        api.get(`/copilot/insights${param}`).catch(() => null),
        api.get(`/copilot/daily-plan${param}`).catch(() => null),
        api.get(`/copilot/weekly-plan${param}`).catch(() => null)
      ]);

      if (ctxRes?.data?.success) {
        setFarmContext(ctxRes.data.context);
      }
      if (insRes?.data?.success) {
        setInsights(insRes.data.insights || []);
      }
      if (dailyRes?.data?.success) {
        setDailyTasks(dailyRes.data.tasks || []);
      }
      if (weeklyRes?.data?.success) {
        setWeeklyPlan(weeklyRes.data.schedule || []);
      }

      // Add initial greeting message if empty
      if (messages.length === 0) {
        const farmName = ctxRes?.data?.context?.farm?.name || t('copilot.default_farm', 'your farm');
        const cropName = ctxRes?.data?.context?.farm?.crops?.[0]?.name || t('copilot.default_crop', 'crop');
        setMessages([
          {
            id: 'msg-init',
            role: 'model',
            text:
              t('copilot.welcome_message', {
                defaultValue: 'Welcome to your AI Farm Copilot! I have loaded live context for **{{farm}}** ({{crop}}). How can I assist your farming operations today?',
                farm: farmName,
                crop: cropName
              }) || `Welcome to your AI Farm Copilot! I have loaded live context for **${farmName}** (${cropName}).`,
            timestamp: new Date()
          }
        ]);
      }
    } catch (err) {
      console.error('[Farm Copilot] Error loading context data:', err);
    }
  };

  const handleFarmChange = async (farmId: string) => {
    setSelectedFarmId(farmId);
    setContextLoading(true);
    await loadContextData(farmId);
    setContextLoading(false);
  };

  const handleSendMessage = async (textToSend: string) => {
    if (!textToSend.trim()) return;

    const userMsg: Message = {
      id: `usr-${Date.now()}`,
      role: 'user',
      text: textToSend,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    const payload = {
      question: textToSend,
      farmId: selectedFarmId || undefined,
      conversationId: conversationId || undefined,
      language: i18n.language
    };

    const isTransientNetworkError = (error: any): boolean => {
      if (!error) return false;
      const status = error.response?.status;
      if (!error.response) return true;
      return status === 502 || status === 503 || status === 504;
    };

    try {
      let res;
      try {
        res = await api.post('/copilot/chat', payload, { timeout: 60000 });
      } catch (firstErr: any) {
        if (!isTransientNetworkError(firstErr) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          throw firstErr;
        }
        // Render / upstream cold-start wakeup ping and single automatic retry
        await api.get(`${getBackendOrigin()}/health/live`, { timeout: 30000 }).catch(() => null);
        res = await api.post('/copilot/chat', payload, { timeout: 60000 });
      }

      if (res.data && res.data.success) {
        if (res.data.conversationId) {
          setConversationId(res.data.conversationId);
        }

        const modelMsg: Message = {
          id: `mod-${Date.now()}`,
          role: 'model',
          text: res.data.structured?.answer || 'Advisory analysis complete.',
          structured: res.data.structured,
          timestamp: new Date()
        };

        setMessages(prev => [...prev, modelMsg]);
      } else {
        setMessages(prev => [...prev, {
          id: `err-${Date.now()}`,
          role: 'model',
          text: res.data?.userMessage || res.data?.message || 'AI Farm Copilot could not complete this request. Please try again.',
          timestamp: new Date()
        }]);
      }
    } catch (err: any) {
      console.error('[Farm Copilot Chat Error]', err);
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const status = err?.response?.status;
      const apiMsg = err?.response?.data?.userMessage || err?.response?.data?.message;

      let errText: string;
      if (apiMsg) {
        errText = apiMsg;
      } else if (isOffline) {
        errText = 'You appear to be offline. Please check your internet connection and try again.';
      } else if (err?.code === 'ECONNABORTED') {
        errText = 'AI Farm Copilot took too long to respond while waking up the server. Please try again.';
      } else if (status && status >= 500) {
        errText = 'AI Farm Copilot service is temporarily busy. Please try again in a moment.';
      } else {
        errText = 'Unable to reach AI Farm Copilot server right now (it may be starting up). Please retry in a few seconds.';
      }

      setMessages(prev => [...prev, {
        id: `err-${Date.now()}`,
        role: 'model',
        text: errText,
        timestamp: new Date()
      }]);
    } finally {
      setLoading(false);
    }
  };

  const toggleTaskCompletion = async (taskId?: string, index?: number) => {
    if (taskId) {
      try {
        await api.put(`/copilot/tasks/${taskId}/toggle`);
      } catch (err) {
        console.warn('Failed to persist task toggle:', err);
      }
    }
    if (index !== undefined) {
      setDailyTasks(prev => prev.map((t, i) => i === index ? { ...t, completed: !t.completed } : t));
    }
  };

  // Dynamic context-aware suggested prompts
  const getSuggestedQuestions = () => {
    const crop = farmContext?.farm?.crops?.[0]?.name;
    const farmName = farmContext?.farm?.name;

    if (i18n.language === 'gu') {
      return [
        `આજે મારા ${farmName ? `${farmName} પર` : 'ખેતરમાં'} મારે શું કરવું જોઈએ?`,
        `શું હાલના હવામાનથી ${crop ? crop : 'મારા પાકને'} જોખમ છે?`,
        `મારા પાકના પાંદડા પીળા કેમ પડી રહ્યા છે?`,
        `સિંચાઈ કરવાનો શ્રેષ્ઠ સમય કયો છે?`,
        `જમીનમાં પોષક તત્વોનું સંતુલન કેવી રીતે સુધારવું?`,
        `આજના મંડી ભાવ અને બજાર વલણ જણાવો.`
      ];
    }
    if (i18n.language === 'mr') {
      return [
        `आज माझ्या ${farmName ? `${farmName} मध्ये` : 'शेतात'} कोणती कामे करावीत?`,
        `सध्याच्या हवामानाचा ${crop ? `${crop} पिकावर` : 'माझ्या पिकावर'} काही धोका आहे का?`,
        `माझ्या पिकाची पाने पिवळी का पडत आहेत?`,
        `सिंचनासाठी सर्वात योग्य वेळ कोणती आहे?`,
        `मातीतील पोषक तत्वांचे संतुलन कसे सुधारावे?`,
        `आजचे बाजार भाव आणि कल सांगा.`
      ];
    }
    if (i18n.language === 'hi') {
      return [
        `आज मुझे अपने ${farmName ? `${farmName} में` : 'खेत में'} क्या करना चाहिए?`,
        `क्या वर्तमान मौसम से ${crop ? crop : 'मेरी फसल को'} कोई खतरा है?`,
        `मेरी फसल के पत्ते पीले क्यों पड़ रहे हैं?`,
        `सिंचाई का सबसे सही समय क्या है?`,
        `मिट्टी में पोषक तत्वों का संतुलन कैसे सुधारें?`,
        `आज के मंडी भाव और बाजार का रुझान बताओ.`
      ];
    }
    return [
      `What should I do today on ${farmName || 'my farm'}?`,
      `Is ${crop || 'my crop'} at risk from current weather?`,
      `Why are my crop leaves changing color?`,
      `When is the optimal time to irrigate?`,
      `How can I improve my soil nutrient balance?`,
      `What is the market price trend for ${crop || 'my crop'}?`
    ];
  };

  const suggestedQuestions = getSuggestedQuestions();

  return (
    <div className="space-y-6 max-w-7xl mx-auto text-left">
      {/* Top Copilot Header */}
      <div className="bg-gradient-to-r from-brand-700 via-brand-600 to-emerald-700 text-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 sm:gap-6 relative">
        <div className="space-y-1.5 sm:space-y-2 max-w-2xl z-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/10 backdrop-blur-md border border-white/20 rounded-full text-xs font-bold text-brand-100 uppercase tracking-wider">
            <Brain size={14} className="text-emerald-300" /> {t('copilot.layer_badge', 'Farm Intelligence Layer')}
          </div>
          <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold tracking-tight">
            {t('nav.copilot', 'AI Farm Copilot')}
          </h1>
          <p className="text-xs md:text-sm text-brand-100 leading-relaxed">
            {t('copilot.header_subtitle', 'Multi-factor decision engine combining live weather telemetry, soil parameters, market pricing, and leaf pathology into personalized agronomic guidance.')}
          </p>
        </div>

        {/* Farm Selector + Non-overlapping Voice Mode Control */}
        <div className="z-20 w-full md:w-auto shrink-0 flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-2.5">
          <VoiceAssistant variant="inline" />
          <div className="bg-white/10 dark:bg-dark-900/40 backdrop-blur-md p-2.5 sm:p-3 rounded-2xl border border-white/20 flex flex-col gap-1.5">
            <span className="text-[10px] uppercase font-bold text-brand-200 tracking-wider">
              {t('copilot.active_farm_context', 'Active Farm Context')}
            </span>
            {farms.length > 0 ? (
              <select
                value={selectedFarmId}
                onChange={(e) => handleFarmChange(e.target.value)}
                className="bg-white text-gray-800 dark:bg-dark-900 dark:text-dark-100 font-bold text-xs px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-800 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                {farms.map((f: any) => (
                  <option key={f._id} value={f._id}>
                    {f.name} ({f.size || 1} {t('copilot.acres_unit', 'Acres')} &bull; {f.village || t('copilot.farm_label', 'Farm')})
                  </option>
                ))}
              </select>
            ) : (
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <MapPin size={14} className="text-emerald-300" />
                <span>{farmContext?.farm?.name || t('copilot.primary_location', 'Primary Farm Location')}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Farm Context Indicator Summary Bar */}
      {contextLoading ? (
        <div className="p-4 bg-white dark:bg-dark-900 rounded-2xl border border-gray-100 dark:border-dark-800/40 flex items-center justify-center gap-2 text-xs text-gray-400">
          <Loader2 size={16} className="animate-spin text-brand-500" /> {t('copilot.loading_telemetry', 'Loading live farm telemetry...')}
        </div>
      ) : farmContext ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white dark:bg-dark-900 p-3.5 rounded-2xl border border-gray-100 dark:border-dark-800/40 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1">
              <MapPin size={12} className="text-brand-500" /> {t('copilot.stat_location', 'Location')}
            </span>
            <span className="text-xs font-bold text-gray-800 dark:text-dark-200 truncate mt-1">
              {farmContext.farm.location.district || farmContext.farm.location.address || t('copilot.location_set', 'Location Set')}
            </span>
          </div>

          <div className="bg-white dark:bg-dark-900 p-3.5 rounded-2xl border border-gray-100 dark:border-dark-800/40 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1">
              <Sprout size={12} className="text-emerald-500" /> {t('copilot.stat_crop', 'Primary Crop')}
            </span>
            <span className="text-xs font-bold text-gray-800 dark:text-dark-200 truncate mt-1">
              {farmContext.farm.crops?.[0]?.name || t('copilot.general_crop', 'General Crop')}
            </span>
          </div>

          <div className="bg-white dark:bg-dark-900 p-3.5 rounded-2xl border border-gray-100 dark:border-dark-800/40 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1">
              <Sun size={12} className="text-amber-500" /> {t('copilot.stat_weather', 'Weather')}
            </span>
            <span className="text-xs font-bold text-gray-800 dark:text-dark-200 truncate mt-1">
              {farmContext.weather?.available ? `${farmContext.weather.tempCelsius}°C (${farmContext.weather.condition})` : t('copilot.telemetry_off', 'Telemetry Off')}
            </span>
          </div>

          <div className="bg-white dark:bg-dark-900 p-3.5 rounded-2xl border border-gray-100 dark:border-dark-800/40 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1">
              <CloudSun size={12} className="text-blue-500" /> {t('copilot.stat_soil', 'Soil Testing')}
            </span>
            <span className={`text-xs font-bold truncate mt-1 ${farmContext.soil?.available ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {farmContext.soil?.available ? `pH ${farmContext.soil.ph}` : t('copilot.sample_pending', 'Sample Pending')}
            </span>
          </div>

          <div className="bg-white dark:bg-dark-900 p-3.5 rounded-2xl border border-gray-100 dark:border-dark-800/40 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1">
              <ShieldAlert size={12} className="text-purple-500" /> {t('copilot.stat_disease', 'Disease Scan')}
            </span>
            <span className="text-xs font-bold text-gray-800 dark:text-dark-200 truncate mt-1">
              {farmContext.disease?.available ? `${farmContext.disease.recentScansCount} ${t('copilot.scans_logged', 'Logged')}` : t('copilot.clean_log', 'Clean Log')}
            </span>
          </div>

          <div className="bg-white dark:bg-dark-900 p-3.5 rounded-2xl border border-gray-100 dark:border-dark-800/40 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1">
              <TrendingUp size={12} className="text-emerald-500" /> {t('copilot.stat_market', 'Market Index')}
            </span>
            <span className="text-xs font-bold text-gray-800 dark:text-dark-200 truncate mt-1">
              {farmContext.market?.available ? `₹${farmContext.market.avgPrice}/Qtl` : t('copilot.market_off', 'Agmarknet Off')}
            </span>
          </div>
        </div>
      ) : null}

      {/* Tabs Navigation */}
      <div className="flex border-b border-gray-200 dark:border-dark-800 overflow-x-auto no-scrollbar gap-1 sm:gap-2 px-1">
        <button
          onClick={() => setActiveTab('chat')}
          className={`pb-3 px-3 sm:px-4 text-xs sm:text-sm font-bold flex items-center gap-2 border-b-2 transition-all shrink-0 min-h-[44px] ${
            activeTab === 'chat'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-dark-400'
          }`}
        >
          <Bot size={16} /> {t('copilot.tab_chat', 'Live Copilot Conversation')}
        </button>

        <button
          onClick={() => setActiveTab('daily')}
          className={`pb-3 px-3 sm:px-4 text-xs sm:text-sm font-bold flex items-center gap-2 border-b-2 transition-all shrink-0 min-h-[44px] ${
            activeTab === 'daily'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-dark-400'
          }`}
        >
          <ListTodo size={16} /> {t('copilot.tab_daily', "Today's Farm Plan")}
          {dailyTasks.filter(t => !t.completed).length > 0 && (
            <span className="px-2 py-0.5 bg-brand-100 text-brand-700 text-[10px] rounded-full font-bold">
              {dailyTasks.filter(t => !t.completed).length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('weekly')}
          className={`pb-3 px-3 sm:px-4 text-xs sm:text-sm font-bold flex items-center gap-2 border-b-2 transition-all shrink-0 min-h-[44px] ${
            activeTab === 'weekly'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-dark-400'
          }`}
        >
          <Calendar size={16} /> {t('copilot.tab_weekly', 'Weekly Schedule')}
        </button>

        <button
          onClick={() => setActiveTab('insights')}
          className={`pb-3 px-3 sm:px-4 text-xs sm:text-sm font-bold flex items-center gap-2 border-b-2 transition-all shrink-0 min-h-[44px] ${
            activeTab === 'insights'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-dark-400'
          }`}
        >
          <Sparkles size={16} /> {t('copilot.tab_insights', 'Proactive Insights')}
          {insights.length > 0 && (
            <span className="px-2 py-0.5 bg-amber-100 text-amber-800 text-[10px] rounded-full font-bold">
              {insights.length}
            </span>
          )}
        </button>
      </div>

      {/* Tab 1: Live Copilot Chat Interface */}
      {activeTab === 'chat' && (
        <div className="flex flex-col min-h-[420px] h-[calc(100vh-260px)] max-h-[720px] bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800/30 rounded-2xl sm:rounded-3xl overflow-hidden shadow-sm">
          {/* Chat Messages Log */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 space-y-4 sm:space-y-6 bg-gray-50/50 dark:bg-dark-950/20">
            {messages.map((msg) => {
              const isBot = msg.role === 'model';
              const struct = msg.structured;

              return (
                <div key={msg.id} className={`flex gap-3 max-w-[95%] md:max-w-[85%] ${isBot ? 'mr-auto text-left' : 'ml-auto flex-row-reverse text-right'}`}>
                  <div className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center font-bold text-xs ${
                    isBot ? 'bg-brand-600 text-white shadow-md' : 'bg-gray-200 text-gray-700 dark:bg-dark-800 dark:text-dark-200'
                  }`}>
                    {isBot ? <Bot size={15} /> : 'ME'}
                  </div>

                  <div className="space-y-3 flex-1 text-left">
                    {/* Primary Text Message */}
                    <div className={`p-4 rounded-2xl text-xs md:text-sm leading-relaxed shadow-sm ${
                      isBot 
                        ? 'bg-white dark:bg-dark-900 text-gray-800 dark:text-dark-200 border border-gray-100 dark:border-dark-800 rounded-tl-none' 
                        : 'bg-brand-600 text-white rounded-tr-none'
                    }`}>
                      {msg.text.split('\n').map((line, idx) => (
                        <p key={idx} className={line.trim() === '' ? 'h-2' : 'mb-1'}>
                          {line}
                        </p>
                      ))}
                    </div>

                    {/* Structured AI Response Cards (If Available) */}
                    {isBot && struct && (
                      <div className="space-y-3 mt-3">
                        {/* Executive Summary Card */}
                        {struct.summary && (
                          <div className="p-3 bg-brand-50/60 dark:bg-brand-950/20 border border-brand-100/60 dark:border-brand-900/30 rounded-xl text-xs font-semibold text-brand-900 dark:text-brand-300">
                            <strong>Summary:</strong> {struct.summary}
                          </div>
                        )}

                        {/* Observations & Recommendations */}
                        {((struct.observations && struct.observations.length > 0) || (struct.recommendations && struct.recommendations.length > 0)) && (
                          <div className="p-4 bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800 rounded-2xl space-y-2">
                            {struct.observations && struct.observations.length > 0 && (
                              <div>
                                <h5 className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 mb-1">Observed Telemetry Context</h5>
                                <ul className="list-disc list-inside text-xs text-gray-600 dark:text-dark-300 space-y-1">
                                  {struct.observations.map((obs, oIdx) => (
                                    <li key={oIdx}>{obs}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {struct.recommendations && struct.recommendations.length > 0 && (
                              <div className="pt-2">
                                <h5 className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-1">Agronomic Recommendations</h5>
                                <ul className="list-disc list-inside text-xs text-gray-700 dark:text-dark-200 font-medium space-y-1">
                                  {struct.recommendations.map((rec, rIdx) => (
                                    <li key={rIdx}>{rec}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Action Items List */}
                        {struct.actions && struct.actions.length > 0 && (
                          <div className="p-4 bg-emerald-50/40 dark:bg-emerald-950/10 border border-emerald-100/50 dark:border-emerald-900/20 rounded-2xl space-y-2">
                            <h5 className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 size={12} /> Priority Action Steps
                            </h5>
                            <div className="space-y-2">
                              {struct.actions.map((act, aIdx) => (
                                <div key={aIdx} className="p-2.5 bg-white dark:bg-dark-900 rounded-xl border border-emerald-100 dark:border-dark-800 flex items-start justify-between gap-2">
                                  <div>
                                    <h6 className="text-xs font-extrabold text-gray-800 dark:text-dark-100">{act.title}</h6>
                                    <p className="text-[11px] text-gray-500 mt-0.5">{act.reason}</p>
                                  </div>
                                  <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded-full uppercase shrink-0 ${
                                    act.priority === 'high' ? 'bg-red-100 text-red-700' : 'bg-brand-100 text-brand-700'
                                  }`}>
                                    {act.priority}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Safety & Agronomic Warning */}
                        {struct.warnings && struct.warnings.length > 0 && (
                          <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                            <AlertTriangle size={14} className="shrink-0 text-amber-600 mt-0.5" />
                            <div>
                              {struct.warnings.map((warn, wIdx) => (
                                <p key={wIdx}>{warn}</p>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Sources Footer */}
                        {struct.sources && struct.sources.length > 0 && (
                          <div className="flex items-center gap-2 text-[10px] text-gray-400 font-semibold px-1">
                            <Info size={10} /> Data Sources: {struct.sources.join(' • ')}
                          </div>
                        )}
                      </div>
                    )}

                    {/* AI Message Feedback */}
                    {msg.role === 'model' && (
                      <div className="flex flex-wrap items-center gap-2 pt-2.5 mt-2 border-t border-gray-100 dark:border-dark-800/60 text-[11px]">
                        <span className="text-gray-400 font-medium">Was this helpful?</span>
                        <button
                          onClick={() => handleFeedback(msg.id, 'like')}
                          className={`px-2 py-0.5 rounded-lg border font-bold transition-all ${
                            feedbackRatings[msg.id]?.rating === 'like'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100 dark:bg-dark-800 dark:border-dark-700 dark:text-dark-300'
                          }`}
                        >
                          👍 Helpful
                        </button>
                        <button
                          onClick={() => handleFeedback(msg.id, 'dislike')}
                          className={`px-2 py-0.5 rounded-lg border font-bold transition-all ${
                            feedbackRatings[msg.id]?.rating === 'dislike'
                              ? 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950 dark:text-red-300'
                              : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100 dark:bg-dark-800 dark:border-dark-700 dark:text-dark-300'
                          }`}
                        >
                          👎 Not Helpful
                        </button>

                        {feedbackRatings[msg.id]?.rating === 'dislike' && (
                          <select
                            value={feedbackRatings[msg.id]?.reason || ''}
                            onChange={(e) => handleFeedbackReason(msg.id, e.target.value)}
                            className="text-[10px] p-1 bg-white dark:bg-dark-800 border rounded-lg text-gray-700 dark:text-dark-200"
                          >
                            <option value="">Select reason (optional)</option>
                            <option value="confusing">Confusing / Unclear</option>
                            <option value="incorrect">Incorrect details</option>
                            <option value="incomplete">Incomplete answer</option>
                            <option value="language">Language problem</option>
                          </select>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {loading && (
              <div className="flex gap-3 mr-auto items-center">
                <div className="w-8 h-8 rounded-full bg-brand-600 text-white flex items-center justify-center">
                  <Bot size={15} />
                </div>
                <div className="px-4 py-3 bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800 rounded-2xl flex items-center gap-2 text-xs text-gray-400">
                  <Loader2 size={14} className="animate-spin text-brand-500" />
                  <span>{t('copilot.synthesizing', 'Synthesizing farm telemetry & AI agronomic model...')}</span>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Compact Horizontally Scrollable Context-Aware Suggestions */}
          {suggestedQuestions.length > 0 && showSuggestions && (
            <div className="px-3 sm:px-4 py-2 bg-white/95 dark:bg-dark-900/95 border-t border-gray-100 dark:border-dark-800/50 transition-all">
              <div className="flex items-center justify-between mb-1.5 text-[10px] text-gray-400 font-bold uppercase tracking-wider">
                <span className="flex items-center gap-1 text-brand-600 dark:text-brand-400">
                  <Sparkles size={11} />
                  <span>{t('copilot.context_questions') || 'Context-Aware Suggestions'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowSuggestions(false)}
                  className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-dark-200 rounded transition-colors"
                  title={t('common.dismiss') || 'Dismiss'}
                  aria-label="Dismiss suggestions"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="flex overflow-x-auto no-scrollbar gap-2 py-0.5 scroll-smooth">
                {suggestedQuestions.map((sug, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(sug)}
                    className="px-3 py-1.5 bg-slate-50 hover:bg-brand-50 dark:bg-dark-800/60 dark:hover:bg-brand-950/30 text-slate-700 dark:text-dark-200 hover:text-brand-700 text-xs font-medium rounded-xl border border-slate-200/60 dark:border-dark-700/60 whitespace-nowrap shrink-0 transition-all text-left active:scale-95 shadow-2xs"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Input Form with Integrated Voice-to-Text & Suggestion Recall */}
          <form
            onSubmit={(e) => { e.preventDefault(); handleSendMessage(input); }}
            className="px-3 py-2.5 sm:px-4 sm:py-3 md:px-6 md:py-4 border-t border-gray-100 dark:border-dark-800/40 bg-white dark:bg-dark-900 flex gap-2 items-center"
          >
            {!showSuggestions && suggestedQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => setShowSuggestions(true)}
                className="p-2.5 text-brand-600 dark:text-brand-400 bg-brand-50 dark:bg-brand-950/40 border border-brand-200/50 dark:border-brand-800/50 rounded-xl hover:bg-brand-100 transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                title={t('copilot.show_suggestions') || 'Show Suggestions'}
                aria-label="Show Suggestions"
              >
                <Sparkles size={16} />
              </button>
            )}

            <div className="relative flex-1 flex items-center">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t('copilot.ask_placeholder') || "Ask Copilot anything about your farm, weather risk, leaf yellowing, or market prices..."}
                className="custom-input flex-1 min-h-[44px] pr-20 text-xs md:text-sm"
                disabled={loading}
              />
              <div className="absolute right-2 flex items-center gap-1">
                {input && (
                  <button
                    type="button"
                    onClick={() => setInput('')}
                    className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-dark-200 rounded"
                    title={t('common.clear') || 'Clear'}
                  >
                    <X size={15} />
                  </button>
                )}
                <VoiceInputButton
                  onTranscript={(text, isFinal) => {
                    setInput(prev => (prev ? `${prev} ${text}` : text));
                  }}
                  lang={i18n.language}
                  size="sm"
                  disabled={loading}
                  showTextFeedback
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading || !input.trim()}
              title={t('copilot.send') || 'Send Query'}
              className="p-3 bg-brand-600 hover:bg-brand-700 disabled:bg-gray-100 dark:disabled:bg-dark-800 disabled:text-gray-400 text-white rounded-xl transition-all shadow-md flex items-center justify-center shrink-0 min-w-[44px]"
            >
              <Send size={18} />
            </button>
          </form>
        </div>
      )}

      {/* Tab 2: Today's Farm Plan */}
      {activeTab === 'daily' && (
        <div className="bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800/40 rounded-3xl p-6 space-y-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-gray-100 dark:border-dark-800/40 pb-4">
            <div>
              <h3 className="font-extrabold text-base md:text-lg text-gray-800 dark:text-dark-100">Today's Prioritized Tasks</h3>
              <p className="text-xs text-gray-500 mt-0.5">Automated 1-day agronomic checklist based on weather, soil, and crop growth stage.</p>
            </div>
            <button 
              onClick={() => loadContextData(selectedFarmId)}
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-dark-800 dark:text-dark-200 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw size={12} /> Refresh Plan
            </button>
          </div>

          <div className="space-y-3">
            {dailyTasks.map((task, idx) => (
              <div 
                key={task._id || `task-${idx}`}
                onClick={() => toggleTaskCompletion(task._id, idx)}
                className={`p-4 rounded-2xl border cursor-pointer transition-all flex items-start justify-between gap-3 ${
                  task.completed 
                    ? 'bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/50 opacity-80' 
                    : 'bg-white dark:bg-dark-900 border-gray-100 dark:border-dark-800 hover:border-gray-200 dark:hover:border-dark-700 shadow-sm'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 w-5 h-5 rounded-lg border flex items-center justify-center transition-colors ${
                    task.completed 
                      ? 'bg-emerald-500 border-emerald-500 text-white' 
                      : 'border-gray-300 dark:border-dark-600 bg-gray-50 dark:bg-dark-800'
                  }`}>
                    {task.completed && <Check size={14} className="stroke-[3]" />}
                  </div>
                  <div>
                    <h4 className={`text-xs md:text-sm font-bold ${task.completed ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-800 dark:text-dark-100'}`}>
                      {task.title}
                    </h4>
                    {task.reason && (
                      <p className="text-xs text-gray-500 dark:text-dark-400 mt-0.5">{task.reason}</p>
                    )}
                  </div>
                </div>
                {task.priority && (
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 uppercase tracking-wider ${
                    task.priority === 'high' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' :
                    task.priority === 'medium' ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300' :
                    'bg-gray-100 text-gray-700 dark:bg-dark-800 dark:text-gray-300'
                  }`}>
                    {task.priority}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Weekly Schedule */}
      {activeTab === 'weekly' && (
        <div className="bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800/40 rounded-3xl p-6 space-y-6 shadow-sm">
          <div>
            <h3 className="font-extrabold text-base md:text-lg text-gray-800 dark:text-dark-100">7-Day Farm Management Plan</h3>
            <p className="text-xs text-gray-500 mt-0.5">Recommended weekly activities tailored to {farmContext?.farm?.name || 'your farm'}.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {weeklyPlan.map((dayItem, idx) => (
              <div key={idx} className="p-4 bg-gray-50/60 dark:bg-dark-950/30 rounded-2xl border border-gray-100 dark:border-dark-800/40 space-y-3">
                <div className="flex items-center justify-between border-b border-gray-200 dark:border-dark-800 pb-2">
                  <span className="font-extrabold text-xs uppercase tracking-wider text-brand-700 dark:text-brand-400">{dayItem.day}</span>
                  <span className="text-[10px] font-bold text-gray-400">Day {idx + 1}</span>
                </div>

                <div className="space-y-2">
                  {dayItem.tasks?.map((tItem: any, tIdx: number) => (
                    <div key={tIdx} className="p-3 bg-white dark:bg-dark-900 rounded-xl border border-gray-100 dark:border-dark-800 space-y-1">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-bold text-gray-800 dark:text-dark-200">{tItem.title}</h5>
                        <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          tItem.priority === 'high' ? 'bg-red-100 text-red-700' : 'bg-brand-100 text-brand-700'
                        }`}>
                          {tItem.priority}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500">{tItem.reason}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 4: Proactive Insights */}
      {activeTab === 'insights' && (
        <div className="bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800/40 rounded-3xl p-6 space-y-6 shadow-sm">
          <div>
            <h3 className="font-extrabold text-base md:text-lg text-gray-800 dark:text-dark-100">Live Proactive Insights</h3>
            <p className="text-xs text-gray-500 mt-0.5">Automated telemetry alerts generated by the Farm Context Engine.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {insights.map((ins) => (
              <div 
                key={ins.id}
                className={`p-5 rounded-2xl border flex flex-col justify-between space-y-4 ${
                  ins.severity === 'critical'
                    ? 'bg-red-50/50 dark:bg-red-950/10 border-red-200/60'
                    : ins.severity === 'warning'
                    ? 'bg-amber-50/50 dark:bg-amber-950/10 border-amber-200/60'
                    : 'bg-brand-50/50 dark:bg-brand-950/10 border-brand-200/60'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={`text-[9px] font-extrabold px-2.5 py-0.5 rounded-full uppercase ${
                      ins.severity === 'critical' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {ins.severity} Alert
                    </span>
                    <span className="text-[10px] text-gray-400 font-bold uppercase">{ins.type}</span>
                  </div>
                  <h4 className="font-extrabold text-sm text-gray-800 dark:text-dark-100">{ins.title}</h4>
                  <p className="text-xs text-gray-600 dark:text-dark-300 leading-relaxed">{ins.description}</p>
                </div>

                <div className="pt-2 border-t border-black/5 dark:border-white/5 flex items-center gap-2 text-xs font-bold text-brand-700 dark:text-brand-400">
                  <ChevronRight size={14} /> Action: {ins.actionableStep}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
