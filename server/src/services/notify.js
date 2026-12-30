import { Notification, User, Integration } from '../models/index.js';
import { currentTenant } from '../tenancy.js';
import { emitUser } from '../realtime.js';
import { sendMail } from './messaging.js';

/**
 * In-app notification (pushed live) for the given users, also e-mailed when the company has e-mail alerts on.
 * Fire and forget: a failed notification never fails the request that caused it.
 */
export function notify(userIds, note) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  const tenant = currentTenant();
  if (!ids.length || !tenant) return;
  // setImmediate: outside the caller's database transaction, which may still roll back or retry
  setImmediate(async () => {
    try {
      const docs = await Notification.insertMany(ids.map((user) => ({ ...note, user, tenant })), { session: null });
      docs.forEach((d) => emitUser(d.user, 'notification', { title: d.title, message: d.message, link: d.link }));
      const cfg = await Integration.findOne({ tenant }).select('+smtpPass').lean();
      if (!cfg?.emailAlerts || !cfg.smtpHost) return;
      const users = await User.find({ _id: { $in: ids }, tenant, active: true }).select('email').lean();
      await Promise.all(users.map((u) => sendMail(cfg, { to: u.email, subject: note.title, text: `${note.title}\n\n${note.message || ''}` })));
    } catch (e) {
      console.error('Notification failed:', e.message);
    }
  });
}
