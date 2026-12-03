import crypto from 'node:crypto';
import { formatTime, parseTranscript } from '../../utils/transcript.js';
// Nylas Notetaker (standalone, no grant): a bot joins a Zoom / Google Meet / Teams call, records it
// and returns a speaker-labelled transcript. Docs: https://developer.nylas.com/docs/v3/notetaker/
const base = () => (process.env.NYLAS_API_URI || 'https://api.us.nylas.com').replace(/\/$/, '');
export const nylasConfigured = () => Boolean(process.env.NYLAS_API_KEY);
async function nylas(path, { method = 'GET', body } = {}) {
  if (!nylasConfigured()) throw Object.assign(new Error('Nylas is not configured. Set NYLAS_API_KEY.'), { status: 503 });
  const res = await fetch(`${base()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.NYLAS_API_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 207) {
    const msg = json?.error?.message || json?.message || `Nylas request failed (${res.status})`;
    throw Object.assign(new Error(msg), { status: res.status >= 500 ? 502 : res.status });
  }
  return json.data ?? json;
}
// joinTime: Date or unix seconds; omit to join right away.
export function createNotetaker({ meetingLink, joinTime }) {
  const body = {
    meeting_link: meetingLink,
    notetaker_settings: {
      name: process.env.NYLAS_NOTETAKER_NAME || 'Meeting Intelligence Notetaker',
      recording_type: 'audio',
      transcription: true,
      summary: false,
      action_items: false,
    },
  };
  if (joinTime) body.join_time = Math.floor(new Date(joinTime).getTime() / 1000);
  return nylas('/v3/notetakers', { method: 'POST', body });
}
export const getNotetaker = (id) => nylas(`/v3/notetakers/${encodeURIComponent(id)}`);
export const getNotetakerMedia = (id) => nylas(`/v3/notetakers/${encodeURIComponent(id)}/media`);
// Before the bot is in the call it can only be cancelled; once attending it has to be told to leave.
export const cancelNotetaker = (id) =>
  nylas(`/v3/notetakers/${encodeURIComponent(id)}/cancel`, { method: 'DELETE' });
export const leaveNotetaker = (id) =>
  nylas(`/v3/notetakers/${encodeURIComponent(id)}/leave`, { method: 'POST' });
// The webhook gives media files as plain URL strings, the media endpoint as { url, ... } objects.
export const mediaUrl = (file) => (typeof file === 'string' ? file : file?.url || '');
// Download transcript.json (signed URL, valid ~60 min) and convert it to the app's transcript lines.
export async function fetchTranscript(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download Nylas transcript (${res.status})`);
  const data = await res.json();
  if (data.type === 'raw' || typeof data.transcript === 'string') {
    const text = String(data.transcript || '');
    return { text, lines: parseTranscript(text) };
  }
  const segments = Array.isArray(data.transcript) ? data.transcript : Array.isArray(data) ? data : [];
  const lines = segments
    .map((s, i) => {
      const startSeconds = Number(s.start || 0) / 1000;
      return {
        id: `line_${i + 1}`,
        speaker: String(s.speaker || 'Unknown').trim() || 'Unknown',
        text: String(s.text || '').trim(),
        timestamp: formatTime(startSeconds),
        startSeconds,
      };
    })
    .filter((l) => l.text);
  return { text: lines.map((l) => `${l.speaker}: ${l.text}`).join('\n'), lines };
}
// X-Nylas-Signature = hex HMAC-SHA256 of the raw request body, keyed with the webhook secret.
export function verifyWebhookSignature(rawBody, signature) {
  const secret = process.env.NYLAS_WEBHOOK_SECRET;
  if (!secret || !signature || !rawBody) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected),
    b = Buffer.from(String(signature).trim().toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
