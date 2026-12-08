const fs = require('fs');
const path = require('path');
const express = require('express');
const { GoogleGenAI } = require('@google/genai');
const geminiSpec = require('./src/services/gemini-spec.json');

// Load local env files during local development if present (Cloud Run injects env vars directly)
try {
  const dotenv = require('dotenv');
  dotenv.config({ path: path.join(__dirname, '.env.local') });
  dotenv.config({ path: path.join(__dirname, '.env') });
  dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
  dotenv.config({ path: path.join(__dirname, '..', '.env') });
} catch {
  // Ignore if dotenv is unavailable
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.join(__dirname, 'dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));

function getGeminiApiKey() {
  return (process.env.GEMINI_API_KEY || process.env.EXPO_PUBLIC_GEMINI_API_KEY || '').trim();
}

function normalizeBase64AndMime(rawBase64, rawMime) {
  let str = typeof rawBase64 === 'string' ? rawBase64.trim() : '';
  let detectedMime = typeof rawMime === 'string' ? rawMime.trim() : '';

  const dataUrlMatch = /^data:([^;]+);base64,(.*)$/is.exec(str);
  if (dataUrlMatch) {
    if (!detectedMime || detectedMime === 'application/octet-stream') {
      detectedMime = dataUrlMatch[1].trim();
    }
    str = dataUrlMatch[2];
  }

  // Strip whitespace/newlines and convert URL-safe base64 characters to standard base64
  str = str.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');

  // Remove trailing invalid padding then re-pad to a multiple of 4
  str = str.replace(/=+$/, '');
  const remainder = str.length % 4;
  if (remainder === 1) {
    return null;
  }
  if (remainder > 0) {
    str += '='.repeat(4 - remainder);
  }

  if (!str || !/^[A-Za-z0-9+/]+={0,2}$/.test(str)) {
    return null;
  }

  const decoded = Buffer.from(str, 'base64');
  if (decoded.length < 32) {
    return null;
  }

  const mimeType = /^image\/[a-zA-Z0-9.+-]+$/i.test(detectedMime)
    ? detectedMime.toLowerCase()
    : 'image/jpeg';

  return { base64: str, mimeType };
}

function validateImagePayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body must be a JSON object.' };
  }
  const rawBase64 = typeof body.base64 === 'string' ? body.base64 : '';
  if (!rawBase64.trim()) {
    return { error: 'Missing required "base64" image string.' };
  }
  const normalized = normalizeBase64AndMime(rawBase64, body.mimeType);
  if (!normalized) {
    return {
      error:
        'Image data is invalid or corrupted. Please take a fresh photo or choose another image.',
    };
  }
  return normalized;
}

function extractGeminiError(err) {
  if (!err || typeof err !== 'object') {
    return { status: 502, message: 'Failed to reach Gemini API.' };
  }
  let status =
    typeof err.status === 'number'
      ? err.status
      : typeof err.statusCode === 'number'
        ? err.statusCode
        : 502;
  let rawMsg = typeof err.message === 'string' ? err.message : 'Failed to reach Gemini API.';
  try {
    const parsed = JSON.parse(rawMsg);
    if (parsed?.error?.message) {
      rawMsg = parsed.error.message;
      if (typeof parsed.error.code === 'number') {
        status = parsed.error.code;
      }
    }
  } catch {
    // rawMsg is plain text
  }
  return { status, message: rawMsg };
}

function isTransientHighDemand(status, message) {
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return /high demand|overloaded|unavailable|resource_exhausted|rate limit|temporarily|try again|timed?\s*out/i.test(
    message || ''
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runGenerateContent(ai, model, prompt, parsedImage, schema) {
  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: parsedImage.mimeType,
            data: parsedImage.base64,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseJsonSchema: schema,
    },
  });

  const text = typeof response?.text === 'string' ? response.text.trim() : '';
  if (!text) {
    throw new Error(`Model "${model}" returned an empty response.`);
  }
  return { output_text: text, modelUsed: model };
}

async function handleGeminiProxy(req, res, { prompt, schema }) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: {
        code: 'MISSING_API_KEY',
        message:
          'Server GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in Cloud Run environment variables to enable live AI vision.',
      },
    });
  }

  const parsedImage = validateImagePayload(req.body);
  if (parsedImage.error) {
    return res.status(400).json({ error: { message: parsedImage.error } });
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const primaryModel = geminiSpec.model || 'gemini-4-hydrogen';

  try {
    const result = await runGenerateContent(ai, primaryModel, prompt, parsedImage, schema);
    return res.status(200).json(result);
  } catch (firstErr) {
    const first = extractGeminiError(firstErr);
    if (!isTransientHighDemand(first.status, first.message)) {
      return res.status(first.status >= 400 && first.status < 600 ? first.status : 502).json({
        error: { message: first.message },
      });
    }

    // Retry primary model once after brief backoff, then fall back to gemini-3.1-flash-lite
    await sleep(750);
    try {
      const retryResult = await runGenerateContent(ai, primaryModel, prompt, parsedImage, schema);
      return res.status(200).json(retryResult);
    } catch (secondErr) {
      const second = extractGeminiError(secondErr);
      if (!isTransientHighDemand(second.status, second.message)) {
        return res.status(second.status >= 400 && second.status < 600 ? second.status : 502).json({
          error: { message: second.message },
        });
      }

      try {
        const fallbackResult = await runGenerateContent(
          ai,
          FALLBACK_MODEL,
          prompt,
          parsedImage,
          schema
        );
        return res.status(200).json(fallbackResult);
      } catch (fallbackErr) {
        const fb = extractGeminiError(fallbackErr);
        const statusCode = isTransientHighDemand(fb.status, fb.message)
          ? 503
          : fb.status >= 400 && fb.status < 600
            ? fb.status
            : 502;
        return res.status(statusCode).json({
          error: {
            code: statusCode === 503 ? 'HIGH_DEMAND' : undefined,
            message:
              statusCode === 503
                ? 'Gemini AI is currently experiencing high demand. Please wait a few seconds and try again.'
                : fb.message,
          },
        });
      }
    }
  }
}

app.get('/healthz', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get('/api/health', (_req, res) => {
  res.status(200).json({
    ok: true,
    aiConfigured: Boolean(getGeminiApiKey()),
  });
});

app.post('/api/analyse-photo', (req, res) =>
  handleGeminiProxy(req, res, {
    prompt: geminiSpec.photoPrompt,
    schema: geminiSpec.itemReportSchema,
  })
);

app.post('/api/analyse-live', (req, res) => {
  const rawQuestion =
    req.body && typeof req.body.userQuestion === 'string'
      ? req.body.userQuestion.trim().slice(0, 500)
      : '';
  const questionPart = rawQuestion
    ? ` The user is asking: "${rawQuestion}". Answer their question directly.`
    : '';

  return handleGeminiProxy(req, res, {
    prompt: `${geminiSpec.liveCallPromptPrefix}${questionPart} Return JSON matching the requested schema.`,
    schema: geminiSpec.liveCallSchema,
  });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: { message: 'API route not found.' } });
});

// Serve static Expo web bundle
app.use(
  express.static(DIST_DIR, {
    index: false,
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (filePath.includes(`${path.sep}_expo${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
    },
  })
);

// Single-page app fallback for Expo Router web routes
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return next();
  }
  if (!fs.existsSync(INDEX_HTML)) {
    return res.status(503).send('Web build not found. Run "npm run build:web" first.');
  }
  res.setHeader('Cache-Control', 'no-cache');
  return res.sendFile(INDEX_HTML);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`ReLife Cloud Run server listening on http://0.0.0.0:${PORT}`);
});
