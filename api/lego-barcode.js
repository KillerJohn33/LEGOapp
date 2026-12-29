// Retrouve un set LEGO à partir du code-barres de sa boîte (EAN-13 / UPC-A).
// GET /api/lego-barcode?code=5702017416427 → { setNumber: "10316-1", name, source }
// 1) Brickset (sa recherche couvre les codes-barres), 2) repli sur UPCitemdb (titre « LEGO … 10316 … »).
const BRICKSET = 'https://brickset.com/api/v3.asmx/getSets';
const UPCDB = 'https://api.upcitemdb.com/prod/trial/lookup';

async function timedFetch(url, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'MaBriquotheque/1.0', Accept: 'application/json' } }); }
  finally { clearTimeout(timer); }
}

async function fromBrickset(code, key) {
  if (!key) return null;
  const query = new URLSearchParams({ apiKey: key, userHash: '', params: JSON.stringify({ query: code, pageSize: 5, extendedData: 1 }) });
  const response = await timedFetch(`${BRICKSET}?${query}`);
  if (!response.ok) return null;
  const data = await response.json();
  const sets = data.status === 'success' ? data.sets || [] : [];
  const match = sets.find((s) => [s.barcode?.EAN, s.barcode?.UPC].some((b) => b && String(b).replace(/^0+/, '') === code.replace(/^0+/, ''))) || (sets.length === 1 ? sets[0] : null);
  return match ? { setNumber: `${match.number}-${match.numberVariant || 1}`, name: match.name, source: 'brickset' } : null;
}

async function fromUpcDb(code) {
  const response = await timedFetch(`${UPCDB}?upc=${encodeURIComponent(code)}`);
  if (!response.ok) return null;
  const data = await response.json();
  for (const item of data.items || []) {
    const text = `${item.title || ''} ${item.model || ''}`;
    if (!/lego/i.test(text)) continue;
    const m = String(item.model || '').match(/\b(\d{4,6})\b/) || text.match(/\b(\d{4,6})\b/);
    if (m) return { setNumber: `${m[1]}-1`, name: item.title || null, source: 'upcitemdb' };
  }
  return null;
}

export default async function handler(req, res) {
  const code = String(req.query?.code || '').replace(/\D/g, '');
  res.setHeader('Cache-Control', 'no-store');
  if (code.length < 8 || code.length > 14) return res.status(400).json({ error: 'Code-barres invalide.' });
  const key = process.env.BRICKSET_API_KEY;
  try {
    const found = (await fromBrickset(code, key).catch(() => null)) || (await fromUpcDb(code).catch(() => null));
    if (!found) return res.status(404).json({ error: 'Aucun set trouvé pour ce code-barres.' });
    res.setHeader('Cache-Control', 's-maxage=2592000');
    return res.status(200).json(found);
  } catch (error) {
    return res.status(502).json({ error: 'Recherche indisponible pour le moment.', detail: String(error.message || error).replace(key || '***', '***') });
  }
}
