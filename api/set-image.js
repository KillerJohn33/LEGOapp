// Relais d'images de sets (Rebrickable, Brickset) servies depuis le domaine de l'app :
// le navigateur peut alors lire leurs pixels pour en tirer la couleur principale du set
// (fond des fiches, barre de statut). Seuls ces hôtes d'images sont acceptés.
const ALLOWED_HOSTS = new Set(['cdn.rebrickable.com', 'rebrickable.com', 'images.brickset.com']);
const MAX_BYTES = 4 * 1024 * 1024;

export default async function handler(req, res) {
  let target;
  try { target = new URL(String(req.query?.u || '')); } catch { target = null; }
  if (!target || target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ error: 'Image non autorisée.' });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch(target, { signal: controller.signal, headers: { 'User-Agent': 'MaBriquotheque/1.0' } });
    const type = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !/^image\/(jpeg|png|webp|gif)/.test(type)) throw new Error(`HTTP ${upstream.status}`);
    const body = Buffer.from(await upstream.arrayBuffer());
    if (body.length > MAX_BYTES) throw new Error('Image trop lourde');
    res.setHeader('Content-Type', type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=2592000, immutable');
    return res.status(200).send(body);
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Image indisponible.' });
  } finally {
    clearTimeout(timer);
  }
}
