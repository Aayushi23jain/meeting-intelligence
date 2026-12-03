import Meeting from '../models/Meeting.js';
import ActionItem from '../models/ActionItem.js';
import { enqueueMeeting } from '../queues/meetingQueue.js';
import { cancelNotetaker, createNotetaker, leaveNotetaker } from '../services/nylas/client.js';
import { syncMeetingFromNylas } from '../services/nylas/sync.js';
const MEETING_LINK =
  /^https:\/\/([\w-]+\.)*(zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com)\//i;
// Send a Nylas Notetaker bot to a Zoom / Google Meet / Teams call; the transcript arrives later via webhook or polling.
export async function scheduleNotetaker(req, res) {
  const meetingLink = String(req.body.meetingLink || '').trim();
  if (!MEETING_LINK.test(meetingLink))
    return res
      .status(400)
      .json({ error: 'Enter a Zoom, Google Meet or Microsoft Teams meeting link.' });
  let joinTime = null;
  if (req.body.joinTime) {
    joinTime = new Date(req.body.joinTime);
    if (Number.isNaN(joinTime.getTime()))
      return res.status(400).json({ error: 'Invalid join time.' });
    if (joinTime.getTime() < Date.now() - 60_000)
      return res.status(400).json({ error: 'Join time must be in the future.' });
    // Nylas rejects past join times, so anything about "now" just joins immediately.
    if (joinTime.getTime() < Date.now() + 30_000) joinTime = null;
  }
  const notetaker = await createNotetaker({ meetingLink, joinTime });
  const meeting = await Meeting.create({
    userId: req.user.id,
    title: String(req.body.title || 'Live meeting').slice(0, 180),
    sourceType: 'nylas',
    meetingLink,
    nylas: {
      notetakerId: notetaker.id,
      state: notetaker.state,
      joinTime: notetaker.join_time
        ? new Date(notetaker.join_time * 1000)
        : joinTime || new Date(),
    },
    processingStatus: 'scheduled',
  });
  res.status(201).json({ meeting });
}
// Pull the latest notetaker state from Nylas (useful when webhooks can't reach this server).
export async function syncNotetaker(req, res) {
  const meeting = await Meeting.findOne({ _id: req.params.id, userId: req.user.id });
  if (!meeting?.nylas?.notetakerId) return res.status(404).json({ error: 'Meeting not found' });
  res.json({ meeting: await syncMeetingFromNylas(meeting) });
}
// Stop the bot: cancel it before it joins, or make it leave (the recording so far is still processed).
export async function stopNotetaker(req, res) {
  const meeting = await Meeting.findOne({ _id: req.params.id, userId: req.user.id });
  if (!meeting?.nylas?.notetakerId) return res.status(404).json({ error: 'Meeting not found' });
  if (meeting.processingStatus === 'recording') {
    await leaveNotetaker(meeting.nylas.notetakerId);
  } else if (meeting.processingStatus === 'scheduled') {
    await cancelNotetaker(meeting.nylas.notetakerId);
    meeting.processingStatus = 'cancelled';
    await meeting.save();
  } else return res.status(409).json({ error: 'The notetaker has already finished.' });
  res.json({ meeting });
}
export async function upload(req, res) {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'Choose an audio or video file to upload.' });
  const meeting = await Meeting.create({
    userId: req.user.id,
    title: String(req.body.title || file.originalname || 'Meeting').slice(0, 180),
    sourceType: file.mimetype.startsWith('video/') ? 'video' : 'audio',
    originalName: file.originalname,
    storageKey: file.key,
    mimeType: file.mimetype,
    fileSize: file.size,
    processingStatus: 'queued',
  });
  enqueueMeeting(meeting._id);
  res.status(202).json({ meeting });
}
export async function listMeetings(req, res) {
  const meetings = await Meeting.find({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .limit(100)
    .select('-storageKey');
  res.json({ meetings });
}
export async function getMeeting(req, res) {
  const meeting = await Meeting.findOne({ _id: req.params.id, userId: req.user.id }).select('-storageKey');
  if (!meeting) return res.status(404).json({ error: 'Meeting not found' });
  const actionItems = await ActionItem.find({ meetingId: meeting._id, userId: req.user.id }).sort({
    createdAt: 1,
  });
  res.json({ meeting, actionItems });
}
export async function retryMeeting(req, res) {
  const meeting = await Meeting.findOne({ _id: req.params.id, userId: req.user.id });
  if (!meeting) return res.status(404).json({ error: 'Meeting not found' });
  // A Nylas meeting with no transcript yet has to fetch it from Nylas first.
  if (meeting.nylas?.notetakerId && !meeting.transcriptLines?.length) {
    if (meeting.processingStatus === 'failed') meeting.processingStatus = 'recording';
    return res.status(202).json({ meeting: await syncMeetingFromNylas(meeting) });
  }
  meeting.processingStatus = 'queued';
  meeting.processingError = '';
  await meeting.save();
  enqueueMeeting(meeting._id);
  res.status(202).json({ meeting });
}
