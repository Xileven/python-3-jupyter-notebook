// Password check for the shared notebook. Initial password: abcd1234
// Override by setting NOTEBOOK_PASSWORD_HASH to the sha256 hex of the new password.
// Returns a token the client sends as x-notebook-token to /api/state.
const crypto = require('crypto');
const DEFAULT_HASH = crypto.createHash('sha256').update('abcd1234').digest('hex');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const given = crypto.createHash('sha256').update(String(body.password || '')).digest('hex');
  const expected = (process.env.NOTEBOOK_PASSWORD_HASH || DEFAULT_HASH).toLowerCase();
  const ok = given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return res.status(401).json({ error: 'wrong_password' });
  const token = crypto.createHmac('sha256', expected).update('notebook-auth-v1').digest('hex');
  return res.status(200).json({ ok: true, token });
};
