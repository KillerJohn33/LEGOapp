// Prix publics LEGO (en euros) d'une liste de sets, depuis l'API Brickset v3.
// GET /api/lego-prices?sets=10316-1,21330-1 → { prices: { "10316-1": { price, date, released } } }
// La clé reste côté serveur (BRICKSET_API_KEY) ; chaque liste est mise en cache 24 h par Vercel.
const API = 'https://brickset.com/api/v3.asmx/getSets';
const MAX_SETS = 60;

async function timedFetch(url, ms = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'MaBriquotheque/1.0' } }); }
  finally { clearTimeout(timer); }
}

const day = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);
const num = (value) => (typeof value === 'number' && value > 0 ? value : null);

export default async function handler(req, res) {
  const key = process.env.BRICKSET_API_KEY;
  if (!key) { res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'Clé Brickset non configurée.' }); }
  const sets = [...new Set(String(req.query?.sets || '').split(',').map((s) => s.trim()).filter((s) => /^[\w.]+-\d+$/.test(s)))]
    .sort().slice(0, MAX_SETS);
  if (!sets.length) { res.setHeader('Cache-Control', 'no-store'); return res.status(400).json({ error: 'Aucun numéro de set.' }); }
  try {
    const query = new URLSearchParams({ apiKey: key, userHash: '', params: JSON.stringify({ setNumber: sets.join(','), pageSize: 500 }) });
    const response = await timedFetch(`${API}?${query}`);
    if (!response.ok) throw new Error(`Brickset HTTP ${response.status}`);
    const data = await response.json();
    if (data.status !== 'success') throw new Error(data.message || 'Réponse Brickset invalide');
    const prices = {};
    for (const s of data.sets || []) {
      const lego = s.LEGOCom || {};
      // Prix de la boutique LEGO allemande (en euros, identique à la France dans la grande majorité des cas).
      const price = num(lego.DE?.retailPrice) ?? num(lego.FR?.retailPrice);
      prices[`${s.number}-${s.numberVariant || 1}`] = {
        price,
        date: day(s.launchDate) || day(lego.DE?.dateFirstAvailable),
        exitDate: day(s.exitDate) || day(lego.DE?.dateLastAvailable),
        released: s.released !== false,
      };
    }
    res.setHeader('Cache-Control', 's-maxage=172800, stale-while-revalidate=1209600, stale-if-error=2592000');
    return res.status(200).json({ prices });
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Brickset est injoignable pour le moment.', detail: String(error.message || error).replace(key, '***') });
  }
}
