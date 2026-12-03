import { Router } from 'express';
import multer from 'multer';
import { auth } from '../middleware/auth.js';
import { gridfsStorage } from '../services/storage/gridfs.js';
import * as c from '../controllers/meetingController.js';
const r = Router();

const max = Number(process.env.MAX_UPLOAD_MB || 25) * 1024 * 1024;
const upload = multer({
  storage: gridfsStorage(),
  limits: { fileSize: max },
  fileFilter: (_req, file, cb) => {
    const ok = /^(audio|video)\//.test(file.mimetype);
    cb(ok ? null : new Error('Only audio/video files are accepted.'), ok);
  },
});
r.use(auth);
r.post('/upload', upload.single('file'), c.upload);
// Express 4 doesn't catch rejected promises; forward Nylas API errors to the error handler.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
r.post('/nylas', wrap(c.scheduleNotetaker));
r.post('/:id/nylas/sync', wrap(c.syncNotetaker));
r.post('/:id/nylas/stop', wrap(c.stopNotetaker));
r.get('/', c.listMeetings);
r.get('/:id', c.getMeeting);
r.post('/:id/retry', wrap(c.retryMeeting));
export default r;
