import { GoogleGenerativeAI } from '@google/generative-ai';
import fs from 'fs';
import path from 'path';

const apiKey = process.env.GEMINI_API_KEY;
const geminiModel = process.env.GEMINI_MODEL?.trim() || 'gemini-3.1-flash-lite';
let genAI: GoogleGenerativeAI | null = null;

if (apiKey) {
  try {
    genAI = new GoogleGenerativeAI(apiKey);
    console.log('[Gemini Service] Live Gemini API Client initialized successfully.');
  } catch (err) {
    console.error('[Gemini Service Initialize Error]', err);
  }
} else {
  console.log('[Gemini Service] Running in MOCK mode (No GEMINI_API_KEY configured).');
}

/**
 * Helper to call Gemini API with exponential backoff retries on transient errors (429, 500, 502, 503, 504)
 */
async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 3, initialDelayMs = 2000): Promise<T> {
  let attempt = 0;
  let delay = initialDelayMs;

  while (attempt < maxRetries) {
    try {
      return await fn();
    } catch (err: any) {
      attempt++;
      const isTransient = err?.status === 429 || err?.status === 500 || err?.status === 502 || err?.status === 503 || err?.status === 504 || (err?.message && (err.message.includes('429') || err.message.includes('503') || err.message.includes('quota') || err.message.includes('high demand') || err.message.includes('Service Unavailable')));

      console.warn(`[Gemini Retry Attempt ${attempt}/${maxRetries}] Failed with status ${err?.status || 'Error'}: ${err?.message?.split('\n')[0]}. Transient: ${isTransient}`);

      if (attempt >= maxRetries || !isTransient) {
        throw err;
      }

      await new Promise(r => setTimeout(r, delay));
      delay *= 2; // Exponential backoff
    }
  }
  throw new Error('Gemini API call failed after max retries.');
}

// Helper to fetch localized mock data from disk
export const getLocalizedMockData = (language: string): any => {
  try {
    const langCode = (language || 'en').toLowerCase().slice(0, 2);
    const mockFilePath = path.join(__dirname, '..', 'locales', 'mocks', `${langCode}.json`);
    
    if (fs.existsSync(mockFilePath)) {
      const dataStr = fs.readFileSync(mockFilePath, 'utf-8');
      return JSON.parse(dataStr);
    }
  } catch (err) {
    console.warn(`[Mock Loader Warning] Failed to load mock file for lang "${language}":`, err);
  }

  // Fallback to English mock file
  try {
    const fallbackPath = path.join(__dirname, '..', 'locales', 'mocks', 'en.json');
    if (fs.existsSync(fallbackPath)) {
      return JSON.parse(fs.readFileSync(fallbackPath, 'utf-8'));
    }
  } catch (err) {
    console.error('[Mock Loader Error] Critical - Failed to load English fallback mock:', err);
  }

  // hardcoded fallback if file reads fail completely
  return {
    disease: {
      name: "Tomato Early Blight",
      localName: "Early Blight",
      scientificName: "Alternaria solani",
      confidenceScore: 0.9,
      symptoms: ["Spots on leaves"],
      causes: ["Humidity"],
      chemicalTreatment: ["Mancozeb"],
      organicTreatment: ["Neem oil"],
      pesticideDetails: {
        localName: "Mancozeb",
        englishName: "Mancozeb",
        brands: ["Dithane M-45"],
        dosage: "2g / L",
        mixingMethod: "Mix well",
        precautions: "Wear mask",
        waitingPeriod: "7 days"
      },
      preventiveTips: ["Rotation"]
    },
    cropRecommend: [],
    soilAnalysis: { suitability: [], fertilizerPlan: [], soilImprovementSuggestions: [] },
    weatherAdvice: "Clear skies"
  };
};

// Helper utility to robustly extract and parse JSON from Gemini's response
const cleanAndParseJson = (text: string): any => {
  const trimmed = text.trim();
  
  // Try direct parsing first
  try {
    return JSON.parse(trimmed);
  } catch (err) {
    // Fallback to regex extraction
  }

  // Regex to extract JSON objects { ... } or arrays [ ... ]
  const jsonMatch = trimmed.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  if (jsonMatch) {
    try {
      return JSON.parse(jsonMatch[0]);
    } catch (parseErr) {
      console.warn('[cleanAndParseJson] Regex match parsing failed:', parseErr);
    }
  }

  throw new Error('No valid JSON structure found in response text');
};

export class GeminiService {
  /**
   * AI Chatbot support for 12 languages (returns both translated and original English)
   */
  static async getChatResponse(
    prompt: string,
    history: Array<{ role: 'user' | 'model'; parts: string }>,
    language: string
  ): Promise<{ translated: string; english: string }> {
    
    const langNames: Record<string, string> = {
      en: 'English', hi: 'Hindi', gu: 'Gujarati', mr: 'Marathi', pa: 'Punjabi',
      bn: 'Bengali', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
      or: 'Odia', as: 'Assamese'
    };

    const targetLang = langNames[language] || 'English';

    if (genAI) {
      try {
        const model = genAI.getGenerativeModel({ model: geminiModel });
        
        const systemInstruction = `You are THE KHEDUT AI, a world-class friendly and expert agronomy assistant.
        Answer the farmer's questions clearly, concisely, and practically.
        Provide your response in two languages:
        1. Translated response in: ${targetLang} (You must respond ONLY in ${targetLang} for this part).
        2. Original equivalent response in: English

        Return your output in STRICT JSON format with two keys. Do NOT include markdown code fences (e.g. \`\`\`json). Return raw JSON:
        {
          "translated": "Advisory text in ${targetLang}...",
          "english": "Advisory text in English..."
        }

        If the query is unrelated to farming, agriculture, livestock, weather, or market pricing, politely guide them back to agriculture topics.`;

        // Gemini requires the first message in history to be from 'user'
        const firstUserIdx = history.findIndex(h => h.role === 'user');
        const cleanHistory = firstUserIdx !== -1 ? history.slice(firstUserIdx) : [];

        const chat = model.startChat({
          history: cleanHistory.map(h => ({
            role: h.role === 'model' ? 'model' : 'user',
            parts: [{ text: h.parts }]
          })),
          generationConfig: {
            maxOutputTokens: 1200,
            responseMimeType: "application/json"
          }
        });

        const result = await callGeminiWithRetry(() => chat.sendMessage(`${systemInstruction}\n\nUser Question: ${prompt}`));
        const responseText = result.response.text().trim();
        console.log('[Gemini Service Chat Raw Response]', responseText);

        try {
          const parsed = cleanAndParseJson(responseText);
          return {
            translated: parsed.translated || parsed.english || responseText,
            english: parsed.english || responseText
          };
        } catch (parseErr) {
          console.warn('[Gemini Service Chat JSON Parse Warning] Falling back to raw response text:', parseErr);
          return {
            translated: responseText,
            english: responseText
          };
        }
      } catch (error) {
        console.error('[Gemini Live Chat Error]', error);
        throw error;
      }
    }

    // Mock Chat Response Engine reading from localized JSON on disk
    const mockData = getLocalizedMockData(language);
    const lowerPrompt = prompt.toLowerCase();
    
    let translated = '';
    let english = '';

    if (lowerPrompt.includes('soybean') && (lowerPrompt.includes('pesticide') || lowerPrompt.includes('recommend'))) {
      translated = language === 'hi'
        ? 'सोयाबीन के लिए अनुशंसित कीटनाशक क्लोरैंट्रानिलिप्रोल (कोराजेन) है, जो तना छेदक के लिए 150 मिलीलीटर प्रति हेक्टेयर है।'
        : language === 'gu'
        ? 'સોયાબીન માટે ભલામણ કરેલ જંતુનાશક ક્લોરેન્ટ્રાનિલિપ્રોલ (કોરાજેન) છે, જે સ્ટેમ બોરર માટે હેક્ટર દીઠ ૧૫૦ મિલી છે.'
        : 'The recommended pesticide for soybean is Chlorantraniliprole (Coragen) at 150ml/ha to control stem borers.';
      english = 'The recommended pesticide for soybean is Chlorantraniliprole (Coragen) at 150ml/ha to control stem borers.';
    } 
    
    else if (lowerPrompt.includes('soybean')) {
      translated = language === 'hi'
        ? 'सोयाबीन एक प्रमुख तिलहन फसल है जो प्रोटीन (लगभग 40%) और तेल (लगभग 20%) से भरपूर होती है।'
        : language === 'gu'
        ? 'સોયાબીન એ એક મુખ્ય તેલીબિયાં પાક છે જે પ્રોટીન (આશરે ૪૦%) અને તેલ (આશરે 20%) થી ભરપૂર છે.'
        : 'Soybean is a major oilseed crop rich in protein (about 40%) and oil (about 20%), widely grown in Kharif season.';
      english = 'Soybean is a major oilseed crop rich in protein (about 40%) and oil (about 20%), widely grown in Kharif season.';
    } 
    
    else if (lowerPrompt.includes('rose') || lowerPrompt.includes('rose plant')) {
      translated = language === 'hi'
        ? 'गुलाब उगाने के लिए, 6-8 घंटे की धूप वाली अच्छी जलनिकासी वाली मिट्टी चुनें और जैविक खाद नियमित रूप से डालें।'
        : language === 'gu'
        ? 'ગુલાબ ઉગાડવા માટે, ૬-૮ કલાકની સૂર્યપ્રકાશવાળી સારી નિકાસવાળી માટી પસંદ કરો અને નિયમિત સેન્દ્રિય ખાતર આપો.'
        : 'To grow a rose plant, choose well-drained loamy soil with 6-8 hours of direct sunlight, prune regularly, and apply organic compost.';
      english = 'To grow a rose plant, choose well-drained loamy soil with 6-8 hours of direct sunlight, prune regularly, and apply organic compost.';
    } 
    
    else if (lowerPrompt.includes('tomato') && (lowerPrompt.includes('fertilizer') || lowerPrompt.includes('npk'))) {
      translated = language === 'hi'
        ? 'टमाटर के लिए, रोपण के समय NPK 5-10-10 खाद का उपयोग करें, और फल आने पर कैल्शियम युक्त पूरक दें।'
        : language === 'gu'
        ? 'ટમેટા માટે, રોપણી સમયે NPK ૫-૧૦-૧૦ ખાતર વાપરો અને ફળ બેસવા સમયે કેલ્શિયમ પૂરક આપો.'
        : 'For tomatoes, use balanced NPK 5-10-10 fertilizer during planting and side-dress with calcium nitrate to prevent blossom end rot.';
      english = 'For tomatoes, use balanced NPK 5-10-10 fertilizer during planting and side-dress with calcium nitrate to prevent blossom end rot.';
    }
    
    else if (lowerPrompt.includes('fertilizer') || lowerPrompt.includes('npk')) {
      translated = mockData.soilAnalysis.fertilizerPlan?.join(' ') || 'Fertilizer advice';
      english = 'For healthy crop growth, apply N-P-K fertilizers based on soil tests. Urea provides nitrogen for leaves, DAP provides phosphorus for roots, and MOP provides potassium for strength.';
    } 
    
    else if (lowerPrompt.includes('pest') || lowerPrompt.includes('disease') || lowerPrompt.includes('leaf')) {
      translated = `রোগ নির্ণয়: ${mockData.disease.name}. চিকিৎসা: ${mockData.disease.pesticideDetails.localName}. ${mockData.disease.pesticideDetails.mixingMethod}`;
      if (language === 'hi') {
        translated = `पहचाना गया रोग: ${mockData.disease.name}। दवा: ${mockData.disease.pesticideDetails.localName}। विधि: ${mockData.disease.pesticideDetails.mixingMethod}`;
      } else if (language === 'gu') {
        translated = `રોગ નિદાન: ${mockData.disease.name}. દવા: ${mockData.disease.pesticideDetails.localName}. પદ્ધતિ: ${mockData.disease.pesticideDetails.mixingMethod}`;
      } else if (language === 'en') {
        translated = `Crop Disease: ${mockData.disease.name}. Pesticide: ${mockData.disease.pesticideDetails.localName}. Dosage: ${mockData.disease.pesticideDetails.dosage}`;
      }
      english = `Detected disease is ${mockData.disease.name} (${mockData.disease.scientificName}). Organic treatment is ${mockData.disease.organicTreatment?.join(', ')}. Chemical: apply ${mockData.disease.pesticideDetails.englishName}.`;
    } 
    
    else {
      if (language === 'hi') {
        translated = 'कृषिमित्र एआई में आपका स्वागत है। मैं मौसम सलाह, मिट्टी विश्लेषण, फसल चयन, रोग स्कैनिंग और मंडी कीमतों में आपकी मदद कर सकता हूं। मैं आज आपके लिए क्या कर सकता हूं?';
      } else if (language === 'gu') {
        translated = 'ધ ખેડૂતમાં તમારું સ્વાગત છે. હું હવામાન માહિતી, જમીન વિશ્લેષણ, પાક પસંદગી અને પાકના રોગ નિદાનમાં મદદ કરી શકું છું. હું આજે તમારા માટે શું કરી શકું?';
      } else {
        translated = `Welcome to THE KHEDUT. I can assist you with weather advisories, soil parameters analysis, expert consults, crop choices, and disease detection leaf scanning in ${targetLang}. What can I do for you today?`;
      }
      english = 'Welcome to THE KHEDUT. I can assist you with weather advisories, soil parameters analysis, expert consults, crop choices, and disease detection leaf scanning. What can I do for you today?';
    }

    return { translated, english };
  }

  /**
   * Transcribe in-memory audio recording and respond using Gemini Multimodal content generation
   */
  static async transcribeAndReplyAudio(
    audioBuffer: Buffer,
    mimeType: string,
    language: string
  ): Promise<{ transcript: string; reply: string; originalEnglishReply: string }> {
    const langNames: Record<string, string> = {
      en: 'English', hi: 'Hindi', gu: 'Gujarati', mr: 'Marathi', pa: 'Punjabi',
      bn: 'Bengali', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
      or: 'Odia', as: 'Assamese'
    };
    const targetLang = langNames[language] || 'English';

    if (!genAI) {
      // Mock mode fallback if no API key is set
      return {
        transcript: 'Tell me about wheat crops.',
        reply: language === 'hi' 
          ? 'गेहूं की फसल रबी सीजन में उगाई जाती है।' 
          : 'Wheat crops are grown in the Rabi season.',
        originalEnglishReply: 'Wheat crops are grown in the Rabi season.'
      };
    }

    try {
      const model = genAI.getGenerativeModel({ model: geminiModel });

      const systemInstruction = `You are THE KHEDUT AI, a friendly and expert agriculture assistant.
      The user is sending an audio voice recording.
      1. Transcribe the user's spoken voice command/question from the audio into written text.
      2. Answer the user's question clearly, concisely, and practically.
      3. Provide your response in two languages:
         - Translated response in: ${targetLang} (You must respond ONLY in ${targetLang} for this part).
         - Original equivalent response in: English

      Return your output in STRICT JSON format with three keys. Do NOT include markdown code fences (e.g. \`\`\`json). Return raw JSON:
      {
        "transcript": "Written text of the user's transcribed question...",
        "translated": "Advisory text in ${targetLang}...",
        "english": "Advisory text in English..."
      }

      If the query is unrelated to farming, agriculture, livestock, weather, or market pricing, politely guide them back to agriculture topics.`;

      const audioPart = {
        inlineData: {
          data: audioBuffer.toString('base64'),
          mimeType: mimeType || 'audio/webm'
        }
      };

      const result = await callGeminiWithRetry(() =>
        model.generateContent([
          audioPart,
          { text: systemInstruction }
        ])
      );

      const responseText = result.response.text().trim();
      console.log('[Gemini Service Audio Response]', responseText);

      try {
        const parsed = cleanAndParseJson(responseText);
        return {
          transcript: parsed.transcript || 'Voice query received.',
          reply: parsed.translated || parsed.reply || '',
          originalEnglishReply: parsed.english || parsed.originalEnglishReply || ''
        };
      } catch (parseErr) {
        console.error('[Gemini Audio Parse Error] Failed to parse JSON response:', responseText, parseErr);
        throw new Error('Failed to parse voice response from Gemini API.');
      }
    } catch (error) {
      console.error('[Gemini Live Audio Ingestion Error]', error);
      throw error;
    }
  }

  /**
   * Multimodal Leaf Disease Detection supporting 12 languages & rich pesticide details
   */
  static async diagnoseCropDisease(imageBuffer: Buffer, mimeType: string, language: string = 'en'): Promise<any> {
    if (genAI) {
      try {
        const model = genAI.getGenerativeModel({ model: geminiModel });
        
        const prompt = `You are a professional plant pathologist. Analyze the attached plant leaf image.
        Diagnose the crop disease, or state if it is healthy.
        Translate the ENTIRE JSON response text values into language: "${language}".
        Do NOT leave any text in English (except scientificName).
        Make sure the field scientificName remains in Latin/English characters.
        Return your response in STRICT JSON format with the following keys. Do NOT include markdown code blocks.
        
        {
          "name": "Disease Name (in ${language})",
          "localName": "Common local name of the disease (in ${language})",
          "scientificName": "Latin Scientific Name of the pathogen (e.g. Alternaria solani)",
          "confidenceScore": 0.92,
          "symptoms": ["Symptom 1 in ${language}", "Symptom 2 in ${language}"],
          "causes": ["Cause 1 in ${language}", "Cause 2 in ${language}"],
          "chemicalTreatment": ["Chemical solution in ${language}"],
          "organicTreatment": ["Organic solution in ${language}"],
          "pesticideDetails": {
            "localName": "Pesticide local name (in ${language})",
            "englishName": "Pesticide chemical english name (e.g. Mancozeb)",
            "brands": ["Brand examples in India (e.g. Dithane M-45)"],
            "dosage": "dosage quantity (in ${language})",
            "mixingMethod": "how to mix and apply (in ${language})",
            "precautions": "safety precautions (in ${language})",
            "waitingPeriod": "waiting period before harvesting (in ${language})"
          },
          "preventiveTips": ["Tip 1 in ${language}", "Tip 2 in ${language}"],
          "images": {
            "healthy": "https://images.unsplash.com/photo-1592417817098-8f3d6eb19675?w=600",
            "diseased": "https://images.unsplash.com/photo-1598902108854-10e335adac99?w=600",
            "comparison": "https://images.unsplash.com/photo-1589110484198-d2ad9f4bc74d?w=600"
          }
        }`;

        const imagePart = {
          inlineData: {
            data: imageBuffer.toString('base64'),
            mimeType
          }
        };

        const result = await callGeminiWithRetry(() => model.generateContent([prompt, imagePart]));
        const responseText = result.response.text().trim();
        console.log('[Gemini Service Diagnose Raw Response]', responseText);

        try {
          return cleanAndParseJson(responseText);
        } catch (parseErr) {
          console.warn('[Gemini Service Diagnose JSON Parse Warning] Falling back to text description:', parseErr);
          return {
            name: "Diagnosis Result",
            localName: "Diagnosis Result",
            scientificName: "Pathogen",
            confidenceScore: 0.9,
            symptoms: [responseText],
            causes: ["See details in description"],
            chemicalTreatment: [],
            organicTreatment: [],
            pesticideDetails: {
              localName: "None",
              englishName: "None",
              brands: [],
              dosage: "N/A",
              mixingMethod: "N/A",
              precautions: "N/A",
              waitingPeriod: "N/A"
            },
            preventiveTips: []
          };
        }
      } catch (error) {
        console.error('[Gemini Live Diagnosis Error]', error);
        throw error;
      }
    }

    // Mock Pathology Database loaded dynamically from lang code JSON files
    const mockData = getLocalizedMockData(language);
    return mockData.disease;
  }

  /**
   * Multimodal Leaf Disease Detection with Farm/Crop context & structured disease intelligence schema
   */
  static async diagnoseCropDiseaseWithContext(
    imageBuffer: Buffer,
    mimeType: string,
    contextHeader: string = '',
    language: string = 'en'
  ): Promise<any> {
    if (genAI) {
      try {
        const model = genAI.getGenerativeModel({ model: geminiModel });

        const prompt = `You are a certified senior plant pathologist and agricultural AI vision engine.
Analyze the ACTUAL ATTACHED IMAGE FIRST. Treat farm/crop/farmer notes below strictly as secondary context:
${contextHeader}

FIRST CHECK SUITABILITY:
If the image is blank, solid color, blurry, a screenshot, text/document, non-plant object, person, receipt, or a multi-panel video storyboard/collage, you MUST categorize it as "INSUFFICIENT_IMAGE_QUALITY" with "suitableForDiagnosis": false, "confidence": "low", "confidenceScore": 0.1, "severity": "uncertain", empty causes/treatments, and null pesticideDetails.
Do NOT invent symptoms, diseases, confidence scores, or pesticide dosages from farmer text notes when visual plant evidence is missing or unclear.

Categorize the visual condition into EXACTLY ONE of:
- "HEALTHY": Clear plant/leaf photo with no disease or pest damage detected.
- "POSSIBLE_DISEASE": Visual symptoms indicative of fungal, bacterial, or viral pathogen infection.
- "POSSIBLE_PEST_DAMAGE": Visual chewing, boring, or sucking insect pest damage.
- "NUTRIENT_RELATED_SYMPTOMS": Visual chlorosis, necrosis, or deficiency patterns.
- "ENVIRONMENTAL_STRESS": Heat scorch, drought wilt, or sun scald visible on plant.
- "UNCERTAIN": Real plant shown, but visual symptoms cannot be pinpointed reliably.
- "INSUFFICIENT_IMAGE_QUALITY": Non-plant image, screenshot, document, storyboard/collage, blank, blurry, or out-of-focus.

IMPORTANT RULES:
1. Translate ALL text string values into target language: "${language}" (except scientificName which must stay in Latin).
2. Clearly separate visual observations from the image ("visualObservations") vs any farmer-provided notes ("farmerObservations").
3. Do NOT fabricate specific pesticide dosages or chemical spray measurements; reference official registered product labels when applicable, and set "pesticideDetails" to null if condition is HEALTHY, UNCERTAIN, or INSUFFICIENT_IMAGE_QUALITY.
4. Return STRICT JSON without markdown code blocks.

JSON Format:
{
  "suitableForDiagnosis": true,
  "condition": "HEALTHY | POSSIBLE_DISEASE | POSSIBLE_PEST_DAMAGE | NUTRIENT_RELATED_SYMPTOMS | ENVIRONMENTAL_STRESS | UNCERTAIN | INSUFFICIENT_IMAGE_QUALITY",
  "crop": "Visually observed or selected Crop Name in ${language}",
  "name": "Disease/Condition Name in ${language}",
  "localName": "Local Name in ${language}",
  "scientificName": "Latin scientific name (or N/A)",
  "confidence": "low | moderate | high",
  "confidenceScore": 0.88,
  "severity": "low | moderate | high | uncertain",
  "visualObservations": ["Strictly what is visually seen on the leaf in the photo in ${language}"],
  "farmerObservations": "Summary of farmer notes if any, or empty string",
  "symptoms": ["Observable visual symptom 1 in ${language}"],
  "evidence": [
    { "label": "Visual Image Evidence", "value": "Observed symptom pattern on leaf" },
    { "label": "Affected Tissue", "value": "Blade / Margin / Stem" }
  ],
  "causes": ["Possible cause 1 in ${language}"],
  "organicTreatment": ["Safe organic/cultural practice 1 in ${language}"],
  "chemicalTreatment": ["Guidance to verify registered active ingredient in ${language}"],
  "pesticideDetails": null,
  "preventiveTips": ["Preventive tip 1 in ${language}"],
  "limitations": "State clearly if lighting/angle/focus limits certainty."
}`;

        const imagePart = {
          inlineData: {
            data: imageBuffer.toString('base64'),
            mimeType
          }
        };

        const result = await callGeminiWithRetry(() => model.generateContent([prompt, imagePart]));
        const responseText = result.response.text().trim();
        console.log('[Gemini Service Context Diagnose Response]', responseText);

        try {
          return cleanAndParseJson(responseText);
        } catch (parseErr) {
          console.warn('[Gemini Context Parse Warning]', parseErr);
          return {
            suitableForDiagnosis: false,
            condition: 'UNCERTAIN',
            crop: 'Unconfirmed Subject',
            name: 'Inconclusive Visual Analysis',
            localName: 'Uncertain',
            scientificName: 'N/A',
            confidence: 'low',
            confidenceScore: 0.2,
            severity: 'uncertain',
            visualObservations: [],
            symptoms: ['Visual AI output could not be structured reliably for this image.'],
            causes: [],
            organicTreatment: [],
            chemicalTreatment: [],
            pesticideDetails: null,
            preventiveTips: ['Upload a sharp single-leaf photo in clear daylight or consult an agronomist.'],
            limitations: 'AI output parsing failed; no disease was fabricated.'
          };
        }
      } catch (error) {
        console.error('[Gemini Context Diagnosis Error]', error);
        throw error;
      }
    }

    return {
      suitableForDiagnosis: false,
      condition: 'UNCERTAIN',
      crop: 'Unconfirmed Subject',
      name: 'Vision AI Service Unavailable',
      localName: 'Uncertain',
      scientificName: 'N/A',
      confidence: 'low',
      confidenceScore: 0,
      severity: 'uncertain',
      visualObservations: [],
      symptoms: ['Live Vision AI service is not configured or unavailable. No diagnosis or dosage has been invented.'],
      causes: [],
      organicTreatment: [],
      chemicalTreatment: [],
      pesticideDetails: null,
      preventiveTips: ['Consult a certified local agronomist with the field photo.'],
      limitations: 'Live Vision AI provider key is not configured.'
    };
  }

  /**
   * Crop Recommendations
   */
  static async recommendCrops(inputs: {
    state: string;
    district: string;
    soilType: string;
    season: string;
    waterAvailability: string;
    budget: number;
    farmSize: number;
    language?: string;
  }): Promise<Array<any>> {
    const lang = inputs.language || 'en';

    if (genAI) {
      try {
        const langNames: Record<string, string> = {
          en: 'English', hi: 'Hindi', gu: 'Gujarati', mr: 'Marathi', pa: 'Punjabi',
          bn: 'Bengali', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
          or: 'Odia', as: 'Assamese'
        };
        const targetLang = langNames[lang] || 'English';

        const model = genAI.getGenerativeModel({ model: geminiModel });
        const prompt = `You are a senior agricultural advisor. Recommend 3 suitable crops based on these parameters:
        State: ${inputs.state}
        District: ${inputs.district}
        Soil Type: ${inputs.soilType}
        Season: ${inputs.season}
        Water Availability: ${inputs.waterAvailability}
        Available Budget: ₹${inputs.budget}
        Farm Size: ${inputs.farmSize} acres

        Respond ONLY in language: "${targetLang}". Translate all output fields into "${targetLang}" including crop names and descriptions.
        For each crop, estimate:
        - name (Crop name in ${targetLang})
        - profitEstimation (total expected profit in ₹ for this farm size)
        - expectedYield (total yield in kg for this farm size)
        - marketDemand (High/Medium/Low in ${targetLang})
        - growingDuration (in days)
        - riskLevel (Low/Medium/High in ${targetLang})
        - description (farming advice in ${targetLang})

        Return response in STRICT JSON format like this:
        [
          {
            "name": "Crop Name",
            "profitEstimation": 50000,
            "expectedYield": 2000,
            "marketDemand": "High",
            "growingDuration": 110,
            "riskLevel": "Medium",
            "description": "Farming tip..."
          }
        ]`;

        const result = await callGeminiWithRetry(() => model.generateContent(prompt));
        const text = result.response.text().trim();
        console.log('[Gemini Service Recommend Raw Response]', text);

        try {
          return cleanAndParseJson(text);
        } catch (parseErr) {
          console.warn('[Gemini Service Recommend JSON Parse Warning] Falling back to raw recommendations:', parseErr);
          return [
            {
              name: "Recommended Crops",
              profitEstimation: 0,
              expectedYield: 0,
              marketDemand: "High",
              growingDuration: 0,
              riskLevel: "Low",
              description: text
            }
          ];
        }
      } catch (error) {
        console.error('[Gemini Live Recommendation Error]', error);
        throw error;
      }
    }

    // Mock Recommendations loaded dynamically from disk
    const mockData = getLocalizedMockData(lang);
    const size = inputs.farmSize || 1;
    
    return mockData.cropRecommend.map((crop: any) => ({
      ...crop,
      profitEstimation: crop.profitEstimation * size,
      expectedYield: crop.expectedYield * size
    }));
  }

  /**
   * Soil analysis
   */
  static async analyzeSoil(inputs: {
    pH: number;
    N: number;
    P: number;
    K: number;
    organicCarbon: number;
    language?: string;
  }): Promise<any> {
    const lang = inputs.language || 'en';

    if (genAI) {
      try {
        const langNames: Record<string, string> = {
          en: 'English', hi: 'Hindi', gu: 'Gujarati', mr: 'Marathi', pa: 'Punjabi',
          bn: 'Bengali', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
          or: 'Odia', as: 'Assamese'
        };
        const targetLang = langNames[lang] || 'English';

        const model = genAI.getGenerativeModel({ model: geminiModel });
        const prompt = `You are a soil chemist. Analyze these soil parameters:
        pH: ${inputs.pH}
        Nitrogen (N): ${inputs.N} kg/ha
        Phosphorus (P): ${inputs.P} kg/ha
        Potassium (K): ${inputs.K} kg/ha
        Organic Carbon: ${inputs.organicCarbon}%

        Determine in language: "${targetLang}" (Translate all strings into ${targetLang}):
        1. suitability: List of 3 crops highly suitable for this soil chemistry.
        2. fertilizerPlan: Concrete guidelines for balancing N, P, K deficiency in ${targetLang}.
        3. soilImprovementSuggestions: Organic and chemical treatments in ${targetLang}.

        Return in STRICT JSON format:
        {
          "suitability": ["Crop 1", "Crop 2"],
          "fertilizerPlan": ["Guideline 1", "Guideline 2"],
          "soilImprovementSuggestions": ["Suggestion 1", "Suggestion 2"]
        }`;

        const result = await callGeminiWithRetry(() => model.generateContent(prompt));
        const text = result.response.text().trim();
        console.log('[Gemini Service Soil Raw Response]', text);

        try {
          return cleanAndParseJson(text);
        } catch (parseErr) {
          console.warn('[Gemini Service Soil JSON Parse Warning] Falling back to raw response:', parseErr);
          return {
            suitability: ["Review raw recommendations"],
            fertilizerPlan: [text],
            soilImprovementSuggestions: []
          };
        }
      } catch (error) {
        console.error('[Gemini Live Soil Analysis Error]', error);
        throw error;
      }
    }

    // Mock Soil Analysis loaded dynamically from disk
    const mockData = getLocalizedMockData(lang);
    return mockData.soilAnalysis;
  }
}
