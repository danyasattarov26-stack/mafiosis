// GET /api/explain?a=<answer>&p=<prompt>&w=<world>
// Finds the Wikipedia article for one answer. Cached at the edge for a week.
const { find } = require('../explain.js');

module.exports = async (req, res) => {
  const { a = '', p = '', w = '' } = req.query || {};
  if (!a || a.length > 120 || p.length > 200 || w.length > 40) return res.status(400).json({ error: 'bad request' });
  try {
    const r = await find(String(a), String(p), String(w));
    const pg = r.page;
    res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=86400');
    res.status(200).json({
      status: r.status,
      title: pg?.title || null,
      description: pg?.description || null,
      extract: pg?.extract || null,
      thumb: pg?.thumbnail?.source || null,
      url: pg?.fullurl || null,
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e) });
  }
};
