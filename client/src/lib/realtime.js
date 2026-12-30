import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

/** Live connection of the logged-in user: refreshes open screens, shows notifications and chat messages. */
export function useRealtime(user) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const id = user?._id;
  useEffect(() => {
    if (!id) return;
    let socket;
    let timer;
    let gone = false;
    const refresh = (test) => qc.invalidateQueries({ predicate: (q) => test(String(q.queryKey[0])) });
    import('socket.io-client').then(({ io }) => {
      if (gone) return;
      socket = io(window.location.origin, { path: `${import.meta.env.BASE_URL}socket.io`, auth: (cb) => cb({ token: sessionStorage.getItem('token') }), reconnectionDelayMax: 30_000 });
      // Someone else saved something: refresh what is on screen, at most every 3 seconds
      socket.on('changed', (e) => {
        if (String(e?.by) === String(id) || timer) return;
        timer = setTimeout(() => {
          timer = null;
          refresh((k) => !k.startsWith('/chat'));
        }, 3000);
      });
      socket.on('notification', (n) => {
        refresh((k) => k === '/notifications');
        toast(n.title, { description: n.message, action: n.link ? { label: 'Open', onClick: () => nav(n.link) } : undefined });
      });
      socket.on('chat', () => refresh((k) => k.startsWith('/chat')));
    });
    return () => {
      gone = true;
      clearTimeout(timer);
      socket?.disconnect();
    };
  }, [id, qc]); // eslint-disable-line react-hooks/exhaustive-deps
}
