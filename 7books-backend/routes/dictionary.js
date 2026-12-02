const express = require('express');
const router = express.Router();

// Tiny LRU so repeated look-ups never hit the upstream API twice.
const cache = new Map();
const MAX = 2000;

// GET /api/dictionary/:lang/:word  ->  proxies https://freedictionaryapi.com/api/v1/entries/<lang>/<word>
// The browser tries the API directly first; this route is the CORS/offline-safe fallback.
router.get('/:lang/:word', async (req, res) => {
  const { lang, word } = req.params;
  if (!/^([a-z]{2,3}|all)$/i.test(lang)) return res.status(400).json({ error: 'Bad language code' });
  const w = String(word).trim();
  if (!w || w.length > 60) return res.status(400).json({ error: 'Bad word' });

  const key = `${lang.toLowerCase()}:${w.toLowerCase()}`;
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key); cache.set(key, hit);
    return res.status(hit.status).json(hit.body);
  }
  try {
    const r = await fetch(`https://freedictionaryapi.com/api/v1/entries/${lang.toLowerCase()}/${encodeURIComponent(w)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    const body = r.headers.get('content-type')?.includes('json') ? await r.json() : { entries: [] };
    const status = r.ok ? 200 : (r.status === 404 ? 404 : 502);
    cache.set(key, { status, body });
    if (cache.size > MAX) cache.delete(cache.keys().next().value);
    res.set('Cache-Control', 'public, max-age=86400').status(status).json(body);
  } catch {
    res.status(504).json({ error: 'Dictionary is unreachable right now' });
  }
});

module.exports = router;
