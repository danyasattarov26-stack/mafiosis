/*
  Rarefied's one AI endpoint.
    POST /api/ai { messages: [{ role: 'system'|'user'|'assistant', content: string }, ...] } → { text }
  The page builds every prompt itself (judge and prompt writer); this function only forwards them to Claude.
  Credentials, first match wins:
    ANTHROPIC_API_KEY            → straight to the Claude API
    AI_GATEWAY_API_KEY / OIDC    → through Vercel AI Gateway (on Vercel the OIDC token comes for free)
  Only the game's two system prompts are accepted, and message sizes are capped, so this can't be used as a
  general-purpose Claude proxy.
*/
import Anthropic from '@anthropic-ai/sdk';

const ALLOWED_SYSTEM_PREFIXES = [
  'You are a strict but fair judge for a rare-answer trivia game',
  'You write prompts for Rarefied',
];
const MAX_MESSAGES = 6;
const MAX_CHARS = 6000;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function client(request) {
  if (process.env.ANTHROPIC_API_KEY) {
    return { api: new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 25_000 }), model: 'claude-opus-5-5' };
  }
  const token = process.env.AI_GATEWAY_API_KEY || request.headers.get('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN;
  if (!token) return null;
  return {
    api: new Anthropic({ apiKey: token, baseURL: 'https://ai-gateway.vercel.sh', maxRetries: 0, timeout: 25_000 }),
    model: 'anthropic/claude-opus-5.5',
  };
}

// GET /api/ai → health check: one fixed judgment ("Name a fruit" / "rambutan") so a deploy can be verified.
export async function GET(request) {
  const c = client(request);
  if (!c) return json({ ok: false, error: 'no AI credentials configured' }, 503);
  const t0 = Date.now();
  try {
    const res = await c.api.messages.create({
      model: c.model,
      max_tokens: 2000,
      system: 'You are a strict but fair judge for a rare-answer trivia game. Return ONLY JSON: {"valid": bool, "one_in": integer or null, "canonical": "cleaned answer", "reason": "max 15 words"}',
      messages: [{ role: 'user', content: 'Prompt: "Name a fruit"\nPlayer answer: <answer>"rambutan"</answer>' }],
      output_config: { effort: 'low' },
    });
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return json({ ok: true, via: process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'gateway', model: c.model, ms: Date.now() - t0, text });
  } catch (e) {
    return json({ ok: false, via: process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'gateway', status: e?.status ?? null, error: String(e?.message || e).slice(0, 300) }, 502);
  }
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const list = Array.isArray(body?.messages) ? body.messages : null;
  if (!list || list.length < 2 || list.length > MAX_MESSAGES) return json({ error: 'bad messages' }, 400);

  let system = '';
  const messages = [];
  for (const m of list) {
    if (typeof m?.content !== 'string' || m.content.length > MAX_CHARS) return json({ error: 'bad message' }, 400);
    if (m.role === 'system') system += (system ? '\n\n' : '') + m.content;
    else if (m.role === 'user' || m.role === 'assistant') messages.push({ role: m.role, content: m.content });
    else return json({ error: 'bad role' }, 400);
  }
  if (!messages.length || messages[0].role !== 'user') return json({ error: 'first message must be from the user' }, 400);
  if (!ALLOWED_SYSTEM_PREFIXES.some(p => system.startsWith(p))) return json({ error: 'unknown task' }, 403);

  const c = client(request);
  if (!c) return json({ error: 'no AI credentials configured' }, 503);

  try {
    const res = await c.api.messages.create({
      model: c.model,
      max_tokens: 4000,
      system,
      messages,
      output_config: { effort: 'low' }, // short judgments; low effort keeps the wait to a couple of seconds
    });
    if (res.stop_reason === 'refusal') return json({ error: 'refused' }, 502);
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return json({ text });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'rate limited' }, 429);
    if (e instanceof Anthropic.APIError) {
      console.error('Claude API error', e.status, e.message);
      return json({ error: 'upstream ' + (e.status ?? 'error') }, 502);
    }
    console.error('Claude call failed', e);
    return json({ error: 'upstream failure' }, 502);
  }
}
