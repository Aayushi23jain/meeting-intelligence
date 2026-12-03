import { Router } from 'express';
import Meeting from '../models/Meeting.js';
import { mediaUrl, verifyWebhookSignature } from '../services/nylas/client.js';
import { applyNotetakerState, ingestTranscript } from '../services/nylas/sync.js';
// Mounted with express.raw() so the signature is checked against the exact bytes Nylas signed.
const r = Router();
// Nylas verifies a new webhook URL by sending ?challenge=... and expecting it echoed back as-is.
r.get('/', (req, res) => res.type('text/plain').send(String(req.query.challenge || '')));
r.post('/', (req, res) => {
  if (!verifyWebhookSignature(req.body, req.get('x-nylas-signature')))
    return res.status(401).json({ error: 'Invalid signature' });
  let event;
  try {
    event = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }
  // Acknowledge straight away; Nylas retries slow responses.
  res.status(200).end();
  handleEvent(event).catch((e) => console.error('Nylas webhook failed', event?.type, e.message));
});
async function handleEvent(event) {
  if (!String(event?.type || '').startsWith('notetaker.')) return;
  const object = event.data?.object;
  if (!object?.id) return;
  const meeting = await Meeting.findOne({ 'nylas.notetakerId': object.id });
  if (!meeting) return;
  const ready = await applyNotetakerState(meeting, object);
  if (event.type === 'notetaker.media' && ready)
    await ingestTranscript(meeting._id, mediaUrl(object.media?.transcript));
}
export default r;
