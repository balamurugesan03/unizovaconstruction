/* Socket.IO: live chat, notifications and "data changed" pings that refresh open screens. */
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { User, Tenant } from './models/index.js';

let io;

export function initRealtime(server, base) {
  io = new Server(server, { path: `${base}/socket.io`, cors: { origin: process.env.CLIENT_URL?.split(',') || true, credentials: true } });
  io.use(async (socket, next) => {
    try {
      const p = jwt.verify(socket.handshake.auth?.token || '', process.env.JWT_SECRET);
      const user = p.scope !== 'platform' && (await User.findById(p.id));
      const tenant = user?.active && user.tenant && (await Tenant.findById(user.tenant));
      if (!tenant || tenant.blockReason()) return next(new Error('unauthorized'));
      socket.join([`tenant:${tenant._id}`, `user:${user._id}`]);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
}

export const emitTenant = (tenant, event, data) => io?.to(`tenant:${tenant}`).emit(event, data);
export const emitUser = (user, event, data) => io?.to(`user:${user}`).emit(event, data);
