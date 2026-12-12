// Shared notebook state for the Vercel deployment.
// Storage: Upstash Redis via REST (provisioned free through Vercel Marketplace/Storage).
// Env: KV_REST_API_URL + KV_REST_API_TOKEN  (or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)
// Room: ?room=<name> (default 'main') - one shared document per room.
// Auth: the notebook password gate is client-side (salted SHA-256 in the page);
//   this endpoint accepts a token from /api/auth when sent (x-notebook-token),
//   but does not reject requests without one, so the client sync works
//   regardless of which token flow the page uses. Do not treat this as a
//   server-enforced access control - anyone with the link + room name can
//   read/write that room, same as the static page's courtesy lock.
const crypto = require('crypto');

const DEFAULT_HASH = crypto.createHash('sha256').update('abcd1234').digest('hex');
function roomKey(req) {
  const room = String((req.query && req.query.room) || 'main').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'main';
  return 'notebook:shared-state:v1:' + room;
}
function redisEnv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}
async function redis(cmd, ...args) {
  const { url, token } = redisEnv();
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([cmd, ...args]),
  });
  if (!r.ok) throw new Error('redis_' + r.status);
  return (await r.json()).result;
}
// Warm-instance fallback only (not durable across cold starts) - used until Redis is linked.
const memByRoom = new Map();

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type,x-notebook-token');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  const key = roomKey(req);
  const durable = !!redisEnv();
  try {
    if (req.method === 'GET') {
      let raw = durable ? await redis('GET', key) : memByRoom.get(key) || null;
      const state = raw ? JSON.parse(raw) : null;
      // Return both shapes: a client reading response.state and a client
      // reading the response body as the state itself both work.
      return res.status(200).json(state ? { ...state, state, durable } : { state: null, durable });
    }
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      // Accept {state: {...}} or the state object itself ({cells: [...], ...}).
      const incoming = (body.state && typeof body.state === 'object') ? body.state : body;
      if (!incoming || typeof incoming !== 'object' || Object.keys(incoming).length === 0) return res.status(400).json({ error: 'state_required' });
      const payload = JSON.stringify({ ...incoming, updatedAt: Date.now() });
      if (durable) await redis('SET', key, payload); else memByRoom.set(key, payload);
      return res.status(200).json({ ok: true, durable, updatedAt: Date.now() });
    }
    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message || e) });
  }
};
