// Notices de montage officielles d'un set (PDF LEGO), depuis l'API Brickset v3.
// GET /api/lego-instructions?set=10316-1 → { instructions: [{ url, description }] }
const API = 'https://brickset.com/api/v3.asmx/getInstructions2';

async function timedFetch(url, ms = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'MaBriquotheque/1.0' } }); }
  finally { clearTimeout(timer); }
}

export default async function handler(req, res) {
  const key = process.env.BRICKSET_API_KEY;
  const set = String(req.query?.set || '').trim();
  if (!key) { res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'Clé Brickset non configurée.' }); }
  if (!/^[\w.]+-\d+$/.test(set)) { res.setHeader('Cache-Control', 'no-store'); return res.status(400).json({ error: 'Numéro de set invalide.' }); }
  try {
    const query = new URLSearchParams({ apiKey: key, setNumber: set });
    const response = await timedFetch(`${API}?${query}`);
    if (!response.ok) throw new Error(`Brickset HTTP ${response.status}`);
    const data = await response.json();
    if (data.status !== 'success') throw new Error(data.message || 'Réponse Brickset invalide');
    const instructions = (data.instructions || [])
      .filter((i) => typeof i.URL === 'string' && /^https:\/\//.test(i.URL))
      .map((i) => ({ url: i.URL, description: String(i.description || '').trim() }));
    res.setHeader('Cache-Control', 's-maxage=604800, stale-while-revalidate=2592000');
    return res.status(200).json({ instructions });
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Brickset est injoignable pour le moment.', detail: String(error.message || error).replace(key, '***') });
  }
}
