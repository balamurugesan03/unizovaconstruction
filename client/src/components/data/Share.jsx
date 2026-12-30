import { useState } from 'react';
import { Send } from 'lucide-react';
import { toast } from 'sonner';
import { useApi } from '../../lib/hooks';
import { post, errMsg } from '../../lib/api';
import { Button, Field, Input, Segmented, Textarea } from '../ui';
import { useDialog } from './Dialogs';
import { useAuth } from '../../context/AuthContext';

/** Sends with the company's own e-mail / WhatsApp when set up in Settings, otherwise opens the user's mail app or WhatsApp. */
function ShareForm({ email, phone, subject, text, close }) {
  const { data: ch } = useApi('/messages/channels');
  const [via, setVia] = useState(email || !phone ? 'email' : 'whatsapp');
  const [f, setF] = useState({ email: email || '', phone: phone || '', subject, text });
  const [busy, setBusy] = useState(false);
  const bind = (k) => ({ value: f[k] || '', onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const direct = via === 'email' ? ch?.email : ch?.whatsapp;
  const digits = f.phone.replace(/\D/g, '');
  const send = async (e) => {
    e.preventDefault();
    if (!direct) {
      const to = digits.length === 10 ? `91${digits}` : digits;
      window.open(via === 'email' ? `mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent(f.subject)}&body=${encodeURIComponent(f.text)}` : `https://wa.me/${to}?text=${encodeURIComponent(f.text)}`, '_blank', 'noopener');
      return close();
    }
    setBusy(true);
    try {
      await (via === 'email' ? post('/messages/email', { to: f.email, subject: f.subject, text: f.text }) : post('/messages/whatsapp', { to: f.phone, text: f.text }));
      toast.success('Sent');
      close();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} className="space-y-4">
      <Segmented value={via} onChange={setVia} options={[{ value: 'email', label: 'E-mail' }, { value: 'whatsapp', label: 'WhatsApp' }]} />
      {via === 'email'
        ? <><Field label="To" required><Input type="email" required {...bind('email')} /></Field><Field label="Subject" required><Input required {...bind('subject')} /></Field></>
        : <Field label="WhatsApp number" required><Input required {...bind('phone')} /></Field>}
      <Field label="Message" required><Textarea rows={7} required {...bind('text')} /></Field>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">{direct ? 'Sent from the company account.' : `Opens your ${via === 'email' ? 'mail app' : 'WhatsApp'} with this message. Attach the PDF there if needed.`}</p>
        <Button type="submit" icon={Send} loading={busy}>{direct ? 'Send' : 'Open'}</Button>
      </div>
    </form>
  );
}

export const shareDialog = (o) => ({ title: 'Send by e-mail / WhatsApp', size: 'md', render: (close) => <ShareForm {...o} close={close} /> });

export function ShareButton(props) {
  const dialog = useDialog();
  const { isExternal } = useAuth();
  if (isExternal) return null;
  return <Button variant="secondary" icon={Send} onClick={() => dialog.show(shareDialog(props))}>Share</Button>;
}
