/* Chat, meetings and notice board */
import express from 'express';
import { crud } from '../utils/crud.js';
import { guard } from '../middleware/auth.js';
import { EXTERNAL_ROLES } from '../config/permissions.js';
import { Channel, Message, Meeting, Notice, Project, User, Task } from '../models/index.js';
import { ApiError, isValidId, startOfDay } from '../utils/helpers.js';
import { emitUser } from '../realtime.js';
import { notify } from '../services/notify.js';

const router = express.Router();
const P = (path, select = 'name code') => ({ path, select });
const isExternal = (u) => EXTERNAL_ROLES.includes(u.role);
const MEMBERS = P('members', 'name role');

/* ---------------- Chat ---------------- */
router.use('/chat', guard('chat', 'view'));

/** Only members can read or write in a conversation. */
async function myChannel(req) {
  if (!isValidId(req.params.id)) throw new ApiError(400, 'Invalid id');
  const c = await Channel.findOne({ _id: req.params.id, members: req.user._id });
  if (!c) throw new ApiError(404, 'Conversation not found');
  return c;
}
const staffOnly = (req) => {
  if (isExternal(req.user)) throw new ApiError(403, 'Only staff can start or change a conversation');
};
const validMembers = async (ids, me) => {
  const found = await User.find({ _id: { $in: (ids || []).filter(isValidId) }, active: true }).distinct('_id');
  return [...new Set([String(me), ...found.map(String)])];
};

router.get('/chat/people', async (req, res) => {
  staffOnly(req);
  res.json({ items: await User.find({ active: true, _id: { $ne: req.user._id } }).select('name role').sort('name').lean() });
});

router.get('/chat', async (req, res) => {
  const list = await Channel.find({ members: req.user._id }).populate([MEMBERS, P('project')]).sort('-lastMessageAt').limit(200).lean();
  const items = await Promise.all(list.map(async ({ reads, ...c }) => ({
    ...c, unread: await Message.countDocuments({ channel: c._id, by: { $ne: req.user._id }, createdAt: { $gt: reads?.[req.user._id] || new Date(0) } }),
  })));
  res.json({ items, unread: items.reduce((s, c) => s + c.unread, 0) });
});

router.post('/chat', async (req, res) => {
  staffOnly(req);
  const { type = 'Group', name, project } = req.body || {};
  const members = await validMembers(req.body.members, req.user._id);
  if (type === 'Direct') {
    if (members.length !== 2) throw new ApiError(400, 'Select one person');
    const old = await Channel.findOne({ type: 'Direct', members: { $all: members, $size: 2 } }).populate(MEMBERS);
    if (old) return res.json(old);
  } else if (!String(name || '').trim()) throw new ApiError(400, 'Enter a name for the group');
  if (type === 'Project' && !(isValidId(project) && (await Project.exists({ _id: project })))) throw new ApiError(400, 'Select the project');
  const c = await Channel.create({ type, name: type === 'Direct' ? undefined : name, project: type === 'Project' ? project : undefined, members, createdBy: req.user._id });
  members.forEach((m) => emitUser(m, 'chat', { channel: c._id }));
  res.status(201).json(await c.populate(MEMBERS));
});

router.put('/chat/:id', async (req, res) => {
  staffOnly(req);
  const c = await myChannel(req);
  if (c.type === 'Direct') throw new ApiError(400, 'A direct conversation cannot be changed');
  if (String(c.createdBy) !== String(req.user._id) && !['Super Admin', 'Admin'].includes(req.user.role)) throw new ApiError(403, 'Only the person who created the group can change it');
  if (req.body.name) c.name = req.body.name;
  if (req.body.members) c.members = await validMembers(req.body.members, req.user._id);
  await c.save();
  c.members.forEach((m) => emitUser(m, 'chat', { channel: c._id }));
  res.json(await c.populate(MEMBERS));
});

router.get('/chat/:id/messages', async (req, res) => {
  const c = await myChannel(req);
  const before = req.query.before ? { createdAt: { $lt: new Date(req.query.before) } } : {};
  const items = await Message.find({ channel: c._id, ...before }).populate('by', 'name role').sort('-createdAt').limit(50).lean();
  await Channel.updateOne({ _id: c._id }, { $set: { [`reads.${req.user._id}`]: new Date() } }, { timestamps: false });
  res.json({ items: items.reverse(), more: items.length === 50 });
});

router.post('/chat/:id/messages', async (req, res) => {
  const c = await myChannel(req);
  const text = String(req.body.text || '').trim();
  const files = (req.body.files || []).filter((f) => /^\/?[\w/-]*uploads\//.test(f?.url || '')).slice(0, 10);
  if (!text && !files.length) throw new ApiError(400, 'Type a message');
  const m = await Message.create({ channel: c._id, by: req.user._id, text, files });
  const now = m.createdAt;
  await Channel.updateOne({ _id: c._id }, { $set: { lastMessage: `${req.user.name}: ${text || 'File'}`.slice(0, 120), lastMessageAt: now, [`reads.${req.user._id}`]: now } });
  const full = await m.populate('by', 'name role');
  c.members.forEach((u) => emitUser(u, 'chat', { channel: c._id, message: full }));
  res.status(201).json(full);
});

/* ---------------- Meetings ---------------- */
router.use('/meetings', guard('meetings'), crud(Meeting, {
  populate: [P('project'), P('site'), P('attendees', 'name role'), P('organiser', 'name'), P('actionItems.owner', 'name'), P('actionItems.task', 'code status')],
  search: ['title', 'code', 'agenda', 'minutes'],
  filters: ['project', 'site', 'status'],
  dateField: 'date',
  sort: '-date',
  sanitize: ({ organiser, ...body }, req, isNew) => (isNew ? { ...body, organiser: req.user._id } : body),
  afterSave: (doc, req, isNew) => {
    if (isNew) notify(doc.attendees.filter((a) => String(a) !== String(req.user._id)), { category: 'Meeting', title: `Meeting: ${doc.title}`, message: `${doc.date.toLocaleDateString('en-IN')} ${doc.time || ''} · ${doc.location || doc.link || doc.mode}`, link: '/meetings' });
  },
  extend: (r, { findScoped, fetchPopulated }) => {
    // Action items from the minutes become tasks on the project
    r.post('/:id/tasks', guard('tasks', 'create'), async (req, res) => {
      const m = await findScoped(req);
      if (!m.project) throw new ApiError(400, 'Link the meeting to a project first');
      const open = m.actionItems.filter((a) => !a.task);
      if (!open.length) throw new ApiError(400, 'No new action items');
      for (const a of open) {
        const t = await Task.create({ project: m.project, title: a.item, assignedTo: a.owner, dueDate: a.dueDate, description: `From meeting ${m.code}: ${m.title}` });
        a.task = t._id;
      }
      await m.save();
      notify(open.map((a) => a.owner).filter((o) => o && String(o) !== String(req.user._id)), { category: 'Task assigned', title: `Action item from ${m.title}`, message: `Assigned by ${req.user.name}`, link: `/projects/${m.project}?tab=tasks` });
      res.json(await fetchPopulated(m._id));
    });
  },
}));

/* ---------------- Notice board ---------------- */
router.use('/notices', guard('notices'), crud(Notice, {
  populate: [P('by', 'name role')],
  search: ['title', 'body'],
  filters: ['type', 'audience'],
  dateField: 'publishDate',
  sort: '-pinned -publishDate',
  scope: (u) => (isExternal(u) ? { audience: 'Everyone', publishDate: { $lte: new Date() } } : {}),
  queryFilter: (q) => (q.current === 'true' ? { publishDate: { $lte: new Date() }, $or: [{ expiryDate: null }, { expiryDate: { $gte: startOfDay() } }] } : {}),
  sanitize: ({ by, ...body }, req, isNew) => (isNew ? { ...body, by: req.user._id } : body),
  afterSave: async (doc, req, isNew) => {
    if (!isNew || doc.publishDate > new Date()) return;
    const who = await User.find({ active: true, _id: { $ne: req.user._id }, ...(doc.audience === 'Staff' ? { role: { $nin: EXTERNAL_ROLES } } : {}) }).distinct('_id');
    notify(who, { category: doc.type, severity: doc.type === 'Urgent' ? 'high' : 'low', title: doc.title, message: doc.body.slice(0, 200), link: '/notices' });
  },
}));

export default router;
