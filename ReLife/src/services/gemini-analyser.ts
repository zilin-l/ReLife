import { Platform } from 'react-native';

import {
  ItemCategory,
  ItemCondition,
  ItemIntent,
} from '@/context/relife-store';

import geminiSpec from './gemini-spec.json';

export type PathSuitability = 'Best Match' | 'Good Option' | 'Possible' | 'Not Ideal';

export interface PathReport {
  intent: ItemIntent;
  suitability: PathSuitability;
  summary: string;
  steps: string[];
  impact: string;
  safetyNote: string;
}

export interface ItemAnalysisResult {
  title: string;
  category: ItemCategory;
  condition: ItemCondition;
  recommendedIntent: ItemIntent;
  isGeneralWaste: boolean;
  disposalAdvice: string;
  description: string;
  reports: Record<ItemIntent, PathReport>;
}

const VALID_CATEGORIES: ItemCategory[] = [
  'Furniture',
  'Electronics',
  'Clothing',
  'Books',
  'Sports & Outdoors',
  'Other',
];

const VALID_CONDITIONS: ItemCondition[] = ['Like New', 'Good', 'Fair'];

export const ALL_INTENTS: ItemIntent[] = [
  'Reuse',
  'Repair',
  'Donate',
  'Recycle',
];

const VALID_SUITABILITY: PathSuitability[] = [
  'Best Match',
  'Good Option',
  'Possible',
  'Not Ideal',
];

function extractErrorDetails(payload: unknown): { code?: string; message?: string } {
  if (!payload || typeof payload !== 'object' || !('error' in payload)) {
    return {};
  }
  const err = (payload as { error?: unknown }).error;
  if (!err || typeof err !== 'object') {
    return {};
  }
  const errObj = err as { code?: unknown; message?: unknown };
  return {
    code: typeof errObj.code === 'string' ? errObj.code : undefined,
    message: typeof errObj.message === 'string' ? errObj.message : undefined,
  };
}

function extractTextFromInteraction(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const data = payload as {
    output_text?: unknown;
    steps?: {
      type?: string;
      content?: { type?: string; text?: string }[];
    }[];
  };

  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }

  if (Array.isArray(data.steps)) {
    const texts: string[] = [];
    for (const step of data.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const part of step.content) {
          if (part.type === 'text' && typeof part.text === 'string') {
            texts.push(part.text);
          }
        }
      }
    }
    if (texts.length > 0) {
      return texts.join('').trim();
    }
  }

  return null;
}

function cleanBase64Payload(
  raw: string | null | undefined,
  fallbackMime = 'image/jpeg'
): { base64: string; mimeType: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  let str = raw.trim();
  let mimeType = fallbackMime || 'image/jpeg';

  const dataUrlMatch = /^data:([^;]+);base64,(.*)$/is.exec(str);
  if (dataUrlMatch) {
    const extractedMime = dataUrlMatch[1].trim().toLowerCase();
    if (/^image\/[a-z0-9.+-]+$/i.test(extractedMime)) {
      mimeType = extractedMime;
    }
    str = dataUrlMatch[2];
  }

  str = str.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const remainder = str.length % 4;
  if (remainder === 1) return null;
  if (remainder > 0) {
    str += '='.repeat(4 - remainder);
  }

  if (!str || str.length < 32 || !/^[A-Za-z0-9+/]+={0,2}$/.test(str)) {
    return null;
  }

  const normalizedMime = /^image\/[a-z0-9.+-]+$/i.test(mimeType)
    ? mimeType.toLowerCase()
    : 'image/jpeg';

  return { base64: str, mimeType: normalizedMime };
}

async function reencodeWebImageToJpeg(
  src: string
): Promise<{ base64: string; mimeType: string } | null> {
  if (
    Platform.OS !== 'web' ||
    typeof document === 'undefined' ||
    typeof window === 'undefined' ||
    !src
  ) {
    return null;
  }

  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        const maxDim = 1440;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve(cleanBase64Payload(dataUrl, 'image/jpeg'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function prepareImageForGemini({
  uri,
  base64,
  mimeType = 'image/jpeg',
}: {
  uri?: string | null;
  base64?: string | null;
  mimeType?: string | null;
}): Promise<{ base64: string; mimeType: string } | null> {
  const safeMime = mimeType || 'image/jpeg';
  const initialClean = cleanBase64Payload(base64, safeMime);

  if (Platform.OS === 'web') {
    const webSrc =
      uri || (initialClean ? `data:${initialClean.mimeType};base64,${initialClean.base64}` : '');
    if (webSrc) {
      const reencoded = await reencodeWebImageToJpeg(webSrc);
      if (reencoded) {
        return reencoded;
      }
    }
  }

  if (initialClean) {
    return initialClean;
  }

  if (uri) {
    const extracted = await extractBase64FromUri(uri);
    return cleanBase64Payload(extracted, safeMime);
  }

  return null;
}

async function callDirectGemini({
  apiKey,
  prompt,
  base64,
  mimeType,
  schema,
}: {
  apiKey: string;
  prompt: string;
  base64: string;
  mimeType: string;
  schema: Record<string, unknown>;
}): Promise<unknown> {
  const modelsToTry = [geminiSpec.model || 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: Error | null = null;

  for (const model of modelsToTry) {
    const response = await fetch(geminiSpec.interactionsEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'Api-Revision': geminiSpec.apiRevision,
      },
      body: JSON.stringify({
        model,
        input: [
          { type: 'text', text: prompt },
          {
            type: 'image',
            data: base64,
            mime_type: mimeType,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      }),
    });

    const payload = await response.json().catch(() => null);
    if (response.ok) {
      return payload;
    }

    const { message } = extractErrorDetails(payload);
    const errMsg = message || `Gemini API request failed (${response.status})`;
    lastError = new Error(errMsg);

    const isDemand =
      response.status === 429 ||
      response.status === 503 ||
      /high demand|overloaded|unavailable|resource_exhausted/i.test(errMsg);
    if (!isDemand) {
      throw lastError;
    }
  }

  throw lastError ?? new Error('Gemini AI is currently experiencing high demand.');
}

class ProxyResponseError extends Error {}

async function requestGeminiInteraction({
  proxyPath,
  proxyBody,
  directPrompt,
  directSchema,
  base64,
  mimeType,
  missingKeyErrorCode,
}: {
  proxyPath: '/api/analyse-photo' | '/api/analyse-live';
  proxyBody: Record<string, unknown>;
  directPrompt: string;
  directSchema: Record<string, unknown>;
  base64: string;
  mimeType: string;
  missingKeyErrorCode?: string;
}): Promise<unknown> {
  const cleaned = cleanBase64Payload(base64, mimeType);
  if (!cleaned) {
    throw new Error('Image data is invalid or corrupted. Please choose or snap another photo.');
  }
  const normalizedBody = {
    ...proxyBody,
    base64: cleaned.base64,
    mimeType: cleaned.mimeType,
  };
  const clientApiKey = (process.env.EXPO_PUBLIC_GEMINI_API_KEY || '').trim();
  const configuredApiBase = (process.env.EXPO_PUBLIC_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const shouldUseProxy = Platform.OS === 'web' || Boolean(configuredApiBase);

  if (shouldUseProxy) {
    const endpoint = configuredApiBase ? `${configuredApiBase}${proxyPath}` : proxyPath;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(normalizedBody),
      });

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const payload = await response.json().catch(() => null);
        if (response.ok) {
          return payload;
        }
        const { code, message } = extractErrorDetails(payload);
        if (code === 'MISSING_API_KEY') {
          if (clientApiKey) {
            return callDirectGemini({
              apiKey: clientApiKey,
              prompt: directPrompt,
              base64: cleaned.base64,
              mimeType: cleaned.mimeType,
              schema: directSchema,
            });
          }
          throw new ProxyResponseError(
            missingKeyErrorCode ||
              message ||
              'Server GEMINI_API_KEY is not configured.'
          );
        }
        throw new ProxyResponseError(message || `Analysis request failed (${response.status})`);
      }
    } catch (err) {
      if (err instanceof ProxyResponseError) {
        throw err;
      }
      // If a dedicated remote API base URL was configured, surface network failures rather than silently falling back
      if (configuredApiBase && !clientApiKey) {
        throw err;
      }
    }
  }

  if (!clientApiKey) {
    throw new Error(
      missingKeyErrorCode ||
        'Missing GEMINI_API_KEY on server (or EXPO_PUBLIC_GEMINI_API_KEY in .env.local).'
    );
  }

  return callDirectGemini({
    apiKey: clientApiKey,
    prompt: directPrompt,
    base64: cleaned.base64,
    mimeType: cleaned.mimeType,
    schema: directSchema,
  });
}

function buildFallbackReport(intent: ItemIntent, isRecommended: boolean): PathReport {
  const defaultSafety =
    intent === 'Reuse'
      ? 'Inspect for cracks, mould, worn coatings, or sharp edges before reusing. Avoid reusing scratched or old plastics for hot food or drinks.'
      : intent === 'Repair'
        ? 'Unplug powered items and wear protective gear where needed; use a qualified workshop for electrical or battery faults.'
        : 'Clean the item and check for sharp edges, leaks, or hazardous batteries before handing it off.';

  return {
    intent,
    suitability: isRecommended ? 'Best Match' : 'Possible',
    summary: `This item can be routed through ${intent.toLowerCase()} to extend its useful life and reduce waste.`,
    steps: [
      'Clean and inspect the item before handing it off.',
      'Add clear pickup notes and location details.',
    ],
    impact: 'Keeps usable materials out of landfill and supports circular sharing.',
    safetyNote: defaultSafety,
  };
}

function normalizeResult(raw: Record<string, unknown>): ItemAnalysisResult {
  const category = VALID_CATEGORIES.includes(raw.category as ItemCategory)
    ? (raw.category as ItemCategory)
    : 'Other';
  const condition = VALID_CONDITIONS.includes(raw.condition as ItemCondition)
    ? (raw.condition as ItemCondition)
    : 'Good';
  const recommendedIntent = ALL_INTENTS.includes(raw.recommendedIntent as ItemIntent)
    ? (raw.recommendedIntent as ItemIntent)
    : 'Reuse';

  const reports = {} as Record<ItemIntent, PathReport>;

  if (Array.isArray(raw.pathReports)) {
    for (const entry of raw.pathReports) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const intent = item.intent as ItemIntent;
      if (!ALL_INTENTS.includes(intent)) continue;

      const suitability = VALID_SUITABILITY.includes(item.suitability as PathSuitability)
        ? (item.suitability as PathSuitability)
        : intent === recommendedIntent
          ? 'Best Match'
          : 'Possible';

      const steps = Array.isArray(item.steps)
        ? item.steps.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];

      reports[intent] = {
        intent,
        suitability,
        summary:
          typeof item.summary === 'string' && item.summary.trim()
            ? item.summary.trim()
            : buildFallbackReport(intent, intent === recommendedIntent).summary,
        steps:
          steps.length > 0
            ? steps.slice(0, 4)
            : buildFallbackReport(intent, intent === recommendedIntent).steps,
        impact:
          typeof item.impact === 'string' && item.impact.trim()
            ? item.impact.trim()
            : buildFallbackReport(intent, intent === recommendedIntent).impact,
        safetyNote:
          typeof item.safetyNote === 'string' && item.safetyNote.trim()
            ? item.safetyNote.trim()
            : buildFallbackReport(intent, intent === recommendedIntent).safetyNote,
      };
    }
  }

  for (const intent of ALL_INTENTS) {
    if (!reports[intent]) {
      reports[intent] = buildFallbackReport(intent, intent === recommendedIntent);
    }
  }

  const allNotIdeal = ALL_INTENTS.every(
    (intent) => reports[intent]?.suitability === 'Not Ideal'
  );
  const isGeneralWaste = Boolean(raw.isGeneralWaste) || allNotIdeal;

  if (isGeneralWaste) {
    for (const intent of ALL_INTENTS) {
      reports[intent] = {
        ...reports[intent],
        suitability: 'Not Ideal',
      };
    }
  }

  return {
    title:
      typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Pre-loved Item',
    category,
    condition,
    recommendedIntent,
    isGeneralWaste,
    disposalAdvice:
      typeof raw.disposalAdvice === 'string' && raw.disposalAdvice.trim()
        ? raw.disposalAdvice.trim()
        : isGeneralWaste
          ? 'This item is general waste and cannot be donated, reused, repaired, or placed in recycling bins. Please dispose of it responsibly in a general waste bin.'
          : 'Follow the recommended second-life option above to keep this item out of landfill.',
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim()
        : 'Item ready for a second life.',
    reports,
  };
}

export async function extractBase64FromUri(uri: string): Promise<string | null> {
  if (uri.startsWith('data:')) {
    const commaIdx = uri.indexOf(',');
    return commaIdx >= 0 ? uri.slice(commaIdx + 1) : null;
  }

  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          const commaIdx = reader.result.indexOf(',');
          resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : null);
        } else {
          resolve(null);
        }
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function analyseItemPhoto({
  base64,
  mimeType = 'image/jpeg',
}: {
  base64: string;
  mimeType?: string;
}): Promise<ItemAnalysisResult> {
  const payload = await requestGeminiInteraction({
    proxyPath: '/api/analyse-photo',
    proxyBody: { base64, mimeType },
    directPrompt: geminiSpec.photoPrompt,
    directSchema: geminiSpec.itemReportSchema as Record<string, unknown>,
    base64,
    mimeType,
  });

  const outputText = extractTextFromInteraction(payload);
  if (!outputText) {
    throw new Error('Gemini returned an empty response. Please try another photo.');
  }

  const parsed = JSON.parse(outputText) as Record<string, unknown>;
  return normalizeResult(parsed);
}

export type LiveVerdict = 'Reuse' | 'Repair' | 'Donate' | 'Recycle' | 'Dispose';

export interface LiveCallAssessment {
  itemDetected: string;
  verdict: LiveVerdict;
  canDonate: boolean;
  canRecycle: boolean;
  confidence: 'High' | 'Medium' | 'Low';
  spokenResponse: string;
  quickTips: string[];
}

const VALID_LIVE_VERDICTS: LiveVerdict[] = ['Reuse', 'Repair', 'Donate', 'Recycle', 'Dispose'];

export async function analyseLiveVideoFrame({
  base64,
  mimeType = 'image/jpeg',
  userQuestion,
}: {
  base64: string;
  mimeType?: string;
  userQuestion?: string;
}): Promise<LiveCallAssessment> {
  const questionPart = userQuestion?.trim()
    ? ` The user is asking: "${userQuestion.trim()}". Answer their question directly.`
    : '';
  const directPrompt = `${geminiSpec.liveCallPromptPrefix}${questionPart} Return JSON matching the requested schema.`;

  const payload = await requestGeminiInteraction({
    proxyPath: '/api/analyse-live',
    proxyBody: { base64, mimeType, userQuestion },
    directPrompt,
    directSchema: geminiSpec.liveCallSchema as Record<string, unknown>,
    base64,
    mimeType,
    missingKeyErrorCode: 'MISSING_API_KEY',
  });

  const outputText = extractTextFromInteraction(payload);
  if (!outputText) {
    throw new Error('AI could not see the frame clearly. Try pointing at the item in better light.');
  }

  const parsed = JSON.parse(outputText) as Record<string, unknown>;
  const rawVerdict = parsed.verdict;
  const verdict: LiveVerdict =
    typeof rawVerdict === 'string' && VALID_LIVE_VERDICTS.includes(rawVerdict as LiveVerdict)
      ? (rawVerdict as LiveVerdict)
      : 'Donate';

  const rawConf = parsed.confidence;
  const confidence: 'High' | 'Medium' | 'Low' =
    rawConf === 'High' || rawConf === 'Medium' || rawConf === 'Low' ? rawConf : 'Medium';

  const quickTips = Array.isArray(parsed.quickTips)
    ? parsed.quickTips.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 3)
    : [];

  const canDonate =
    typeof parsed.canDonate === 'boolean'
      ? parsed.canDonate
      : verdict === 'Donate' || verdict === 'Reuse';

  const canRecycle =
    typeof parsed.canRecycle === 'boolean' ? parsed.canRecycle : verdict !== 'Dispose';

  return {
    itemDetected:
      typeof parsed.itemDetected === 'string' && parsed.itemDetected.trim()
        ? parsed.itemDetected.trim()
        : 'Item in view',
    verdict,
    canDonate,
    canRecycle,
    confidence,
    spokenResponse:
      typeof parsed.spokenResponse === 'string' && parsed.spokenResponse.trim()
        ? parsed.spokenResponse.trim()
        : `This item looks like a good candidate to ${verdict.toLowerCase()}.`,
    quickTips,
  };
}
