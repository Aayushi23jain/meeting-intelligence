import Meeting from '../../models/Meeting.js';
import { enqueueMeeting } from '../../queues/meetingQueue.js';
import {
  fetchTranscript,
  getNotetaker,
  getNotetakerMedia,
  mediaUrl,
  nylasConfigured,
} from './client.js';
// Webhooks send media states as "available"/"processing", the REST API as "media_available"/...
const norm = (state) => String(state || '').replace(/^media_/, '');
const WAITING = ['scheduled', 'recording'];
const FAILED = {
  failed_entry: 'The notetaker could not join the meeting',
  no_media: 'The meeting ended without any recording',
  error: 'Nylas could not process the recording',
  deleted: 'The recording was deleted in Nylas',
};
// Apply a notetaker state (from a webhook or the API) to the meeting. Returns true when media is ready.
export async function applyNotetakerState(meeting, object) {
  const state = norm(object.state);
  meeting.nylas.state = object.state || meeting.nylas.state;
  if (object.meeting_state) meeting.nylas.meetingState = object.meeting_state;
  if (WAITING.includes(meeting.processingStatus)) {
    if (FAILED[state]) {
      meeting.processingStatus = 'failed';
      const reason = meeting.nylas.meetingState ? ` (${meeting.nylas.meetingState})` : '';
      meeting.processingError = FAILED[state] + reason + '.';
    } else if (['attending', 'disconnected', 'worker_finished', 'processing'].includes(state)) {
      meeting.processingStatus = 'recording';
    }
  }
  await meeting.save();
  return state === 'available';
}
// Download the transcript and hand the meeting to the normal analysis queue. A meeting is claimed
// atomically so repeated webhook deliveries don't process it twice.
export async function ingestTranscript(meetingId, transcriptUrl) {
  const meeting = await Meeting.findOneAndUpdate(
    { _id: meetingId, processingStatus: { $in: [...WAITING, 'failed'] } },
    { processingStatus: 'queued', processingError: '' },
    { new: true },
  );
  if (!meeting) return null;
  try {
    if (!transcriptUrl) throw new Error('Nylas returned no transcript for this meeting.');
    const { text, lines } = await fetchTranscript(transcriptUrl);
    if (!lines.length) throw new Error('The Nylas transcript is empty.');
    meeting.transcript = text;
    meeting.transcriptLines = lines;
    await meeting.save();
    enqueueMeeting(meeting._id);
  } catch (e) {
    meeting.processingStatus = 'failed';
    meeting.processingError = e.message;
    await meeting.save();
  }
  return meeting;
}
// Ask Nylas for the notetaker's current state, and pull the transcript if it is ready.
export async function syncMeetingFromNylas(meeting) {
  if (!meeting.nylas?.notetakerId) return meeting;
  const notetaker = await getNotetaker(meeting.nylas.notetakerId);
  const ready = await applyNotetakerState(meeting, notetaker);
  if (!ready) return meeting;
  const media = await getNotetakerMedia(meeting.nylas.notetakerId);
  return (await ingestTranscript(meeting._id, mediaUrl(media?.transcript))) || meeting;
}
// Fallback for when webhooks can't reach the server (e.g. localhost): poll meetings still waiting on a notetaker.
export function startNylasPolling() {
  const seconds = Number(process.env.NYLAS_POLL_SECONDS ?? 120);
  if (!nylasConfigured() || !seconds) return;
  const tick = async () => {
    const waiting = await Meeting.find({
      'nylas.notetakerId': { $exists: true, $ne: '' },
      processingStatus: { $in: WAITING },
      'nylas.joinTime': { $lte: new Date() },
    }).limit(50);
    for (const m of waiting)
      await syncMeetingFromNylas(m).catch((e) =>
        console.error('Nylas sync failed', String(m._id), e.message),
      );
  };
  tick().catch((e) => console.error('Nylas poll failed', e.message));
  setInterval(() => tick().catch((e) => console.error('Nylas poll failed', e.message)), seconds * 1000).unref();
}
