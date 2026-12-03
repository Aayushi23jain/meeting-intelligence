import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { api } from '../../services/api';
export const fetchMeetings = createAsyncThunk(
  'meetings/list',
  async () => (await api.get('/meetings')).data.meetings,
);
export const uploadMeeting = createAsyncThunk('meetings/upload', async ({ title, file }) => {
  const form = new FormData();
  form.append('title', title || file.name);
  form.append('file', file);
  return (await api.post('/meetings/upload', form)).data.meeting;
});
// Send a Nylas Notetaker bot to a live Zoom / Meet / Teams call.
export const scheduleNotetaker = createAsyncThunk(
  'meetings/scheduleNotetaker',
  async ({ title, meetingLink, joinTime }) =>
    (await api.post('/meetings/nylas', { title, meetingLink, joinTime })).data.meeting,
);
export const stopNotetaker = createAsyncThunk(
  'meetings/stopNotetaker',
  async (id) => (await api.post(`/meetings/${id}/nylas/stop`)).data.meeting,
);
export const fetchMeeting = createAsyncThunk(
  'meetings/detail',
  async (id) => (await api.get(`/meetings/${id}`)).data,
);
const slice = createSlice({
  name: 'meetings',
  initialState: { list: [], current: null, actions: [], status: 'idle', error: '' },
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchMeetings.fulfilled, (s, a) => {
      s.list = a.payload;
    });
    b.addCase(uploadMeeting.pending, (s) => {
      s.status = 'loading';
      s.error = '';
    })
      .addCase(uploadMeeting.fulfilled, (s, a) => {
        s.status = 'succeeded';
        s.list = [a.payload, ...s.list.filter((m) => m._id !== a.payload._id)];
      })
      .addCase(uploadMeeting.rejected, (s, a) => {
        s.status = 'failed';
        s.error = a.error.message;
      });
    // The notetaker form shows its own errors, so they don't leak into the upload form.
    b.addCase(scheduleNotetaker.fulfilled, (s, a) => {
      s.list = [a.payload, ...s.list.filter((m) => m._id !== a.payload._id)];
    });
    b.addCase(stopNotetaker.fulfilled, (s, a) => {
      if (s.current?._id === a.payload._id) s.current = { ...s.current, ...a.payload };
    });
    b.addCase(fetchMeeting.fulfilled, (s, a) => {
      s.current = a.payload.meeting;
      s.actions = a.payload.actionItems;
      s.status = 'succeeded';
    });
  },
});
export default slice.reducer;
