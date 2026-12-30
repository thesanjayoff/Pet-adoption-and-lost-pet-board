/**
 * Voice Description Input Adapters (Tamil & English)
 * - bhashini: MeitY Bhashini ULCA pipeline adapter
 * - sarvam: Sarvam AI Speech-to-Text adapter
 * - offline: Client-side Web Speech API / typed transcript fallback
 * Every adapter returns a draft transcript for a mandatory user CONFIRM screen.
 */
import { RUNTIME } from '../config.js';

export function listVoiceProviders() {
  return [
    {
      id: 'offline',
      nameEn: 'On-device / Offline fallback',
      nameTa: 'சாதனத்தில் / ஆஃப்லைன் மாற்று',
      configured: true,
      languages: ['en', 'ta'],
      requiresNetwork: false,
      noteEn: 'Uses browser speech recognition when available or manual voice notes. Always shows a confirm screen.',
      noteTa: 'உலாவி குரல் அறிதல் அல்லது கைமுறை குறிப்புகளைப் பயன்படுத்தும். எப்போதும் உறுதிப்படுத்தல் திரை காட்டப்படும்.',
    },
    {
      id: 'bhashini',
      nameEn: 'Bhashini (Government of India ULCA)',
      nameTa: 'பாஷினி (இந்திய அரசு ULCA)',
      configured: Boolean(RUNTIME.BHASHINI_API_URL && RUNTIME.BHASHINI_API_KEY),
      languages: ['ta', 'en'],
      requiresNetwork: true,
      noteEn: 'Configured via BHASHINI_API_URL and BHASHINI_API_KEY env vars.',
      noteTa: 'BHASHINI_API_URL மற்றும் BHASHINI_API_KEY அமைப்புகள் மூலம் இணைக்கப்படும்.',
    },
    {
      id: 'sarvam',
      nameEn: 'Sarvam AI (Indic ASR)',
      nameTa: 'சர்வம் AI (இந்திய மொழி குரல் அறிதல்)',
      configured: Boolean(RUNTIME.SARVAM_API_KEY),
      languages: ['ta', 'en'],
      requiresNetwork: true,
      noteEn: 'Configured via SARVAM_API_KEY env var.',
      noteTa: 'SARVAM_API_KEY அமைப்பின் மூலம் இணைக்கப்படும்.',
    },
  ];
}

export async function transcribeVoice({ provider = 'offline', lang = 'ta', audioBase64 = '', fallbackText = '' }) {
  const chosen = ['bhashini', 'sarvam', 'offline'].includes(provider) ? provider : RUNTIME.VOICE_DEFAULT_PROVIDER;
  const languageCode = lang === 'ta' ? 'ta-IN' : 'en-IN';

  if (chosen === 'bhashini') {
    if (!RUNTIME.BHASHINI_API_URL || !RUNTIME.BHASHINI_API_KEY) {
      return {
        provider: 'bhashini',
        mode: 'fallback_unconfigured',
        requiresConfirm: true,
        transcript: fallbackText.trim(),
        language: languageCode,
        warningEn: 'Bhashini API credentials are not configured on this server. Using offline draft — please review and confirm.',
        warningTa: 'பாஷினி API விசை அமைக்கப்படவில்லை. ஆஃப்லைன் உரை பயன்படுத்தப்படுகிறது — சரிபார்த்து உறுதிப்படுத்தவும்.',
      };
    }
    try {
      const res = await fetch(RUNTIME.BHASHINI_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: RUNTIME.BHASHINI_API_KEY,
        },
        body: JSON.stringify({
          pipelineTasks: [
            {
              taskType: 'asr',
              config: {
                language: { sourceLanguage: lang === 'ta' ? 'ta' : 'en' },
                audioFormat: 'webm',
                samplingRate: 16000,
              },
            },
          ],
          inputData: {
            audio: [{ audioContent: audioBase64 }],
          },
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`Bhashini HTTP ${res.status}`);
      const data = await res.json();
      const text = data?.pipelineResponse?.[0]?.output?.[0]?.source || '';
      return {
        provider: 'bhashini',
        mode: 'live',
        requiresConfirm: true,
        transcript: text.trim() || fallbackText.trim(),
        language: languageCode,
      };
    } catch (err) {
      return {
        provider: 'bhashini',
        mode: 'fallback_error',
        requiresConfirm: true,
        transcript: fallbackText.trim(),
        language: languageCode,
        warningEn: `Bhashini request failed (${err.message}). Switched to offline draft.`,
        warningTa: 'பாஷினி இணைப்பு தோல்வியடைந்தது. ஆஃப்லைன் உரைக்கு மாற்றப்பட்டது.',
      };
    }
  }

  if (chosen === 'sarvam') {
    if (!RUNTIME.SARVAM_API_KEY) {
      return {
        provider: 'sarvam',
        mode: 'fallback_unconfigured',
        requiresConfirm: true,
        transcript: fallbackText.trim(),
        language: languageCode,
        warningEn: 'Sarvam AI API key is not configured on this server. Using offline draft — please review and confirm.',
        warningTa: 'சர்வம் AI விசை அமைக்கப்படவில்லை. ஆஃப்லைன் உரை பயன்படுத்தப்படுகிறது — சரிபார்த்து உறுதிப்படுத்தவும்.',
      };
    }
    try {
      const form = new FormData();
      const audioBytes = Buffer.from(audioBase64, 'base64');
      form.append('file', new Blob([audioBytes], { type: 'audio/webm' }), 'voice.webm');
      form.append('language_code', languageCode);
      const res = await fetch(RUNTIME.SARVAM_API_URL, {
        method: 'POST',
        headers: { 'api-subscription-key': RUNTIME.SARVAM_API_KEY },
        body: form,
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`Sarvam HTTP ${res.status}`);
      const data = await res.json();
      return {
        provider: 'sarvam',
        mode: 'live',
        requiresConfirm: true,
        transcript: (data?.transcript || fallbackText).trim(),
        language: languageCode,
      };
    } catch (err) {
      return {
        provider: 'sarvam',
        mode: 'fallback_error',
        requiresConfirm: true,
        transcript: fallbackText.trim(),
        language: languageCode,
        warningEn: `Sarvam AI request failed (${err.message}). Switched to offline draft.`,
        warningTa: 'சர்வம் AI இணைப்பு தோல்வியடைந்தது. ஆஃப்லைன் உரைக்கு மாற்றப்பட்டது.',
      };
    }
  }

  return {
    provider: 'offline',
    mode: 'offline',
    requiresConfirm: true,
    transcript: fallbackText.trim(),
    language: languageCode,
  };
}
