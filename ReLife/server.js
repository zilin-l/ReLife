const fs = require('fs');
const path = require('path');
const express = require('express');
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

app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));

function getGeminiApiKey() {
  return (process.env.GEMINI_API_KEY || process.env.EXPO_PUBLIC_GEMINI_API_KEY || '').trim();
}

function validateImagePayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body must be a JSON object.' };
  }
  const base64 = typeof body.base64 === 'string' ? body.base64.trim() : '';
  if (!base64) {
    return { error: 'Missing required "base64" image string.' };
  }
  const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'image/jpeg';
  const mimeType = /^image\/[a-zA-Z0-9.+-]+$/.test(rawMime) ? rawMime : 'image/jpeg';
  return { base64, mimeType };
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

  try {
    const upstream = await fetch(geminiSpec.interactionsEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'Api-Revision': geminiSpec.apiRevision,
      },
      body: JSON.stringify({
        model: geminiSpec.model,
        input: [
          { type: 'text', text: prompt },
          {
            type: 'image',
            data: parsedImage.base64,
            mime_type: parsedImage.mimeType,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      }),
    });

    const payload = await upstream.json().catch(() => null);
    if (!payload) {
      return res.status(502).json({
        error: { message: `Invalid response from Gemini API (${upstream.status}).` },
      });
    }

    return res.status(upstream.status).json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to reach Gemini API.';
    return res.status(502).json({ error: { message } });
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
