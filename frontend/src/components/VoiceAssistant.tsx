import React, { useState, useEffect, useRef } from 'react';
import { Mic, VolumeX, Loader2, Square, X } from 'lucide-react';
import { api, extractApiError } from '../services/api';
import { useTranslation } from 'react-i18next';

export interface VoiceAssistantProps {
  variant?: 'floating' | 'inline';
  className?: string;
}

export const VoiceAssistant: React.FC<VoiceAssistantProps> = ({
  variant = 'floating',
  className = ''
}) => {
  const { t, i18n } = useTranslation();
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const isCanceledRef = useRef<boolean>(false);

  const getLanguageLocale = (lang: string): string => {
    const localeMap: Record<string, string> = {
      en: 'en-US', hi: 'hi-IN', gu: 'gu-IN', mr: 'mr-IN', pa: 'pa-IN',
      bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', kn: 'kn-IN', ml: 'ml-IN',
      or: 'or-IN', as: 'as-IN'
    };
    return localeMap[lang] || 'en-US';
  };

  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = getLanguageLocale(i18n.language);

      rec.onstart = () => {
        setIsListening(true);
        setTranscript('');
        setErrorMsg(null);
      };

      rec.onresult = async (event: any) => {
        const text = event.results?.[0]?.[0]?.transcript || '';
        setTranscript(text);
        setIsListening(false);
        if (text.trim()) {
          await processVoiceCommand(text);
        }
      };

      rec.onerror = (err: any) => {
        setIsListening(false);
        handleSpeechError(err);
      };

      rec.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = rec;
    }

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore cleanup errors
        }
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [i18n.language]);

  useEffect(() => {
    if (recognitionRef.current) {
      recognitionRef.current.lang = getLanguageLocale(i18n.language);
    }
  }, [i18n.language]);

  const handleSpeechError = (err: any) => {
    const errorType = err?.error || err?.name;

    switch (errorType) {
      case 'not-allowed':
      case 'PermissionDeniedError':
      case 'NotAllowedError':
        setErrorMsg(t('voice.permission_denied', 'Microphone access blocked. Please enable microphone permissions in your browser settings.'));
        break;
      case 'no-speech':
        setErrorMsg(t('voice.no_speech', 'No speech detected. Please try speaking again.'));
        break;
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        setErrorMsg(t('voice.no_mic', 'No microphone detected. Please connect a microphone and try again.'));
        break;
      case 'NotReadableError':
      case 'TrackStartError':
        setErrorMsg(t('voice.mic_busy', 'Microphone is busy. Please close other apps using the microphone.'));
        break;
      case 'network':
        setErrorMsg(t('voice.network_error', 'Network error. Please check your internet connection.'));
        break;
      case 'aborted':
        break;
      default:
        setErrorMsg(t('voice.generic_error', 'Voice recognition failed. Please try again.'));
    }
  };

  const startRecording = async () => {
    setErrorMsg(null);
    setTranscript('');
    isCanceledRef.current = false;

    if (isSpeaking && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.start();
        return;
      } catch {
        // Fallback to MediaRecorder
      }
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg(t('voice.not_supported', 'Voice input is not supported in this browser.'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const mediaRecorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.onstart = () => {
        setIsListening(true);
      };

      mediaRecorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        setIsListening(false);
        cleanupAudioTracks();

        if (isCanceledRef.current) {
          isCanceledRef.current = false;
          return;
        }

        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
        if (audioBlob.size < 2000) {
          setErrorMsg(t('voice.no_speech', 'No speech detected. Please speak louder or longer.'));
          return;
        }

        await uploadAudioBlob(audioBlob);
      };

      mediaRecorder.start();
    } catch (err: any) {
      handleSpeechError(err);
    }
  };

  const stopRecording = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
  };

  const cancelRecording = () => {
    isCanceledRef.current = true;
    stopRecording();
    setErrorMsg(null);
    setTranscript('');
  };

  const cleanupAudioTracks = () => {
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
    }
  };

  const uploadAudioBlob = async (blob: Blob) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append('audio', blob, 'recording.webm');

      const res = await api.post(`/chatbot/audio?language=${i18n.language}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (res.data && res.data.success) {
        const { transcript: userQuestion, reply } = res.data;
        setTranscript(`${userQuestion}\n\n${reply}`);
        speakAloud(reply);
      }
    } catch (err: any) {
      setErrorMsg(extractApiError(err, t('voice.server_error', 'Server connection error during voice sync.')));
    } finally {
      setLoading(false);
    }
  };

  const processVoiceCommand = async (text: string) => {
    setLoading(true);
    try {
      const res = await api.post('/chatbot/message', {
        message: text,
        history: [],
        language: i18n.language
      });

      if (res.data && res.data.success) {
        const reply = res.data.reply;
        setTranscript(`${text}\n\n${reply}`);
        speakAloud(reply);
      }
    } catch (err: any) {
      setErrorMsg(extractApiError(err, t('voice.server_error', 'Server connection error.')));
    } finally {
      setLoading(false);
    }
  };

  const speakAloud = (text: string) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();

      const cleanText = text.replace(/[*#`_\-]/g, '').trim();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = getLanguageLocale(i18n.language);

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);

      const voices = window.speechSynthesis.getVoices();
      const targetPrefix = i18n.language;
      const matchedVoice = voices.find(v => v.lang.startsWith(targetPrefix));
      if (matchedVoice) utterance.voice = matchedVoice;

      window.speechSynthesis.speak(utterance);
    }
  };

  const toggleListen = () => {
    if (isSpeaking && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }

    if (isListening) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  const buttonLabel = isSpeaking
    ? t('voice.stop_speaking', 'Stop Speaking')
    : isListening
    ? t('voice.stop_recording', 'Stop Recording')
    : t('voice.assistant_title', 'Voice Assistant');

  if (variant === 'inline') {
    return (
      <div className={`relative inline-flex items-center gap-2 voice-assistant-inline ${className}`}>
        {isListening && (
          <button
            type="button"
            onClick={cancelRecording}
            aria-label={t('voice.cancel_recording', 'Cancel Recording')}
            title={t('voice.cancel_recording', 'Cancel Recording')}
            className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-dark-800 dark:hover:bg-dark-700 text-gray-600 dark:text-dark-200 flex items-center justify-center transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500"
          >
            <X size={15} />
          </button>
        )}

        <button
          type="button"
          onClick={toggleListen}
          aria-label={buttonLabel}
          title={buttonLabel}
          className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all shadow-xs focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
            isListening
              ? 'bg-red-500 hover:bg-red-600 text-white'
              : isSpeaking
              ? 'bg-amber-500 hover:bg-amber-600 text-white'
              : 'bg-white/15 hover:bg-white/25 text-white border border-white/25'
          }`}
        >
          {loading ? (
            <Loader2 size={16} className="animate-spin" />
          ) : isSpeaking ? (
            <VolumeX size={16} />
          ) : isListening ? (
            <Square size={14} className="fill-white" />
          ) : (
            <Mic size={16} />
          )}
          <span className="whitespace-nowrap">
            {isListening
              ? t('voice.recording', 'Recording...')
              : isSpeaking
              ? t('voice.stop_speaking', 'Stop Speaking')
              : t('voice.assistant_btn', 'Voice Mode')}
          </span>
        </button>

        {(transcript || errorMsg) && (
          <div className="absolute right-0 top-full mt-2 z-50 w-72 sm:w-80 space-y-2">
            {errorMsg && (
              <div className="px-3.5 py-2.5 bg-red-50 dark:bg-red-950/90 border border-red-200 dark:border-red-800 shadow-xl rounded-2xl text-[11px] text-red-700 dark:text-red-300 font-semibold flex items-center justify-between gap-2">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  aria-label={t('common.dismiss', 'Dismiss')}
                  className="text-red-500 hover:text-red-700 shrink-0"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            {transcript && (
              <div className="px-4 py-3 bg-white dark:bg-dark-900 border border-gray-200 dark:border-dark-700 shadow-xl rounded-2xl text-xs text-gray-700 dark:text-dark-200">
                <div className="flex items-center justify-between mb-1">
                  <p className="font-bold text-[10px] text-brand-600 dark:text-brand-400 uppercase tracking-wider">
                    {t('voice.assistant_title', 'Voice Assistant')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setTranscript('')}
                    aria-label={t('common.close', 'Close')}
                    className="text-gray-400 hover:text-gray-600"
                  >
                    <X size={12} />
                  </button>
                </div>
                <p className="whitespace-pre-line leading-relaxed max-h-[150px] overflow-y-auto pr-1">{transcript}</p>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="floating-voice-assistant"
      className={`fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 right-3 sm:right-5 z-30 flex flex-col items-end gap-2.5 pointer-events-none voice-assistant-overlay ${className}`}
    >
      {transcript && (
        <div className="max-w-xs md:max-w-sm px-4 py-3 bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800 shadow-xl rounded-2xl rounded-br-none text-xs md:text-sm text-gray-700 dark:text-dark-200 animate-slide-up pointer-events-auto">
          <div className="flex items-center justify-between gap-3 mb-1">
            <p className="font-bold text-[10px] text-brand-600 dark:text-brand-400 uppercase tracking-wider">
              {t('voice.assistant_title', 'Voice Assistant')}
            </p>
            <button
              type="button"
              onClick={() => setTranscript('')}
              aria-label={t('common.close', 'Close')}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-dark-200"
            >
              <X size={12} />
            </button>
          </div>
          <p className="whitespace-pre-line leading-relaxed max-h-[150px] overflow-y-auto pr-1">{transcript}</p>
        </div>
      )}

      {errorMsg && (
        <div className="max-w-xs px-4 py-3 bg-red-50 dark:bg-red-950/90 border border-red-200 dark:border-red-900/30 shadow-xl rounded-2xl rounded-br-none text-[11px] text-red-600 dark:text-red-400 font-semibold pointer-events-auto flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label={t('common.dismiss', 'Dismiss')}
            className="text-red-400 hover:text-red-600 transition-colors"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {isListening && (
        <div className="flex items-center gap-2 pointer-events-auto animate-slide-up">
          <button
            type="button"
            onClick={cancelRecording}
            aria-label={t('voice.cancel_recording', 'Cancel Recording')}
            className="w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 dark:bg-dark-800 dark:hover:bg-dark-700 text-gray-500 hover:text-gray-700 flex items-center justify-center transition-colors shadow-md focus:outline-none focus:ring-2 focus:ring-brand-500"
            title={t('voice.cancel_recording', 'Cancel Recording')}
          >
            <X size={16} />
          </button>

          <div className="flex items-center gap-1 bg-red-50 dark:bg-red-950/90 border border-red-100 dark:border-red-900/30 px-3.5 py-2 rounded-2xl text-[10px] text-red-600 dark:text-red-400 font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping"></span>
            <span>{t('voice.recording', 'Recording...')}</span>
            <div className="flex gap-0.5 ml-1.5 items-end h-3">
              <span className="w-0.5 bg-red-400 animate-bar-wave-1 rounded-full"></span>
              <span className="w-0.5 bg-red-400 animate-bar-wave-2 rounded-full"></span>
              <span className="w-0.5 bg-red-400 animate-bar-wave-3 rounded-full"></span>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={toggleListen}
        aria-label={buttonLabel}
        className={`w-14 h-14 rounded-full flex items-center justify-center text-white shadow-lg pointer-events-auto transition-transform duration-200 hover:scale-105 active:scale-95 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:ring-offset-2 ${
          isListening
            ? 'bg-red-500 hover:bg-red-600 shadow-red-500/20'
            : isSpeaking
            ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/20'
            : 'bg-brand-600 hover:bg-brand-700 shadow-brand-600/20'
        }`}
        title={buttonLabel}
      >
        {loading ? (
          <Loader2 size={24} className="animate-spin" />
        ) : isSpeaking ? (
          <VolumeX size={24} />
        ) : isListening ? (
          <Square size={20} className="fill-white" />
        ) : (
          <Mic size={24} />
        )}
      </button>
    </div>
  );
};
