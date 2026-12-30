import mongoose from 'mongoose';
import { autoCode, opts, ref } from './plugins.js';

const channelSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true }, type: { type: String, enum: ['Group', 'Direct', 'Project'], default: 'Group' },
    project: ref('Project'), members: [ref('User')], createdBy: ref('User'),
    lastMessage: String, lastMessageAt: { type: Date, default: Date.now },
    reads: { type: Map, of: Date, default: {} }, // user id -> last opened
  },
  opts,
);
channelSchema.index({ tenant: 1, members: 1, lastMessageAt: -1 });
export const Channel = mongoose.model('Channel', channelSchema);

const messageSchema = new mongoose.Schema(
  { channel: ref('Channel', { required: true, index: true }), by: ref('User', { required: true }), text: { type: String, maxlength: 4000 }, files: [{ _id: false, url: String, name: String }] },
  opts,
);
export const Message = mongoose.model('Message', messageSchema);

/* Comments on a record (tasks) */
const commentSchema = new mongoose.Schema({ task: ref('Task', { required: true, index: true }), by: ref('User'), text: { type: String, required: true, maxlength: 4000 } }, opts);
export const Comment = mongoose.model('Comment', commentSchema);

const meetingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true }, project: ref('Project'), site: ref('Site'),
    date: { type: Date, required: true }, time: String, mode: { type: String, enum: ['In person', 'Online', 'Phone'], default: 'In person' },
    location: String, link: String, attendees: [ref('User')], externalAttendees: String, agenda: String,
    minutes: String, decisions: String,
    actionItems: [{ item: { type: String, required: true }, owner: ref('User'), dueDate: Date, task: ref('Task') }],
    status: { type: String, enum: ['Scheduled', 'Completed', 'Cancelled'], default: 'Scheduled' }, organiser: ref('User'),
  },
  opts,
);
autoCode(meetingSchema, 'MOM');
export const Meeting = mongoose.model('Meeting', meetingSchema);

const noticeSchema = new mongoose.Schema(
  {
    title: { type: String, required: true }, body: { type: String, required: true },
    type: { type: String, enum: ['Notice', 'Announcement', 'Holiday', 'Urgent'], default: 'Notice' },
    audience: { type: String, enum: ['Staff', 'Everyone'], default: 'Staff' },
    publishDate: { type: Date, default: Date.now }, expiryDate: Date, pinned: { type: Boolean, default: false }, files: [String], by: ref('User'),
  },
  opts,
);
autoCode(noticeSchema, 'NTC');
export const Notice = mongoose.model('Notice', noticeSchema);
