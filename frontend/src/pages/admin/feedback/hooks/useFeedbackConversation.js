import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { feedbackApi } from '@/lib/api';
import socket from '@/lib/socket';
import { FEEDBACK_STATUS, requestKey } from '../feedbackUi';

export function useFeedbackConversation(id, onChanged) {
  const [record, setRecord] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [reply, setReply] = useState(''), [status, setStatus] = useState(FEEDBACK_STATUS.IN_PROGRESS), [sending, setSending] = useState(false);
  const state = useRef({ active: false, sequence: 0, busy: false, reload: false, serverStatus: null });
  const clientId = useRef(requestKey());
  const accept = useCallback((next) => {
    const current = state.current;
    if (!current.active) return;
    setRecord(next);
    if (current.serverStatus !== next.status) setStatus(next.status === FEEDBACK_STATUS.NEW ? FEEDBACK_STATUS.IN_PROGRESS : next.status);
    current.serverStatus = next.status;
  }, []);
  const load = useCallback(async () => {
    const current = state.current;
    if (current.busy) { current.reload = true; return; }
    const request = ++current.sequence;
    try {
      const result = await feedbackApi.detail(id);
      if (current.active && request === current.sequence) { accept(result.data); setError(''); }
    } catch (cause) { if (current.active && request === current.sequence) setError(cause.message); }
    finally { if (current.active && request === current.sequence) setLoading(false); }
  }, [id, accept]);
  useEffect(() => {
    const current = state.current;
    current.active = true;
    void load();
    const onUpdate = (event) => { if (String(event.feedbackId) === id) { void load(); onChanged(); } };
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    socket.on('feedback:updated', onUpdate); socket.on('connect', load); socket.connect();
    window.addEventListener('focus', onVisible); document.addEventListener('visibilitychange', onVisible);
    return () => {
      current.active = false; current.sequence += 1;
      socket.off('feedback:updated', onUpdate); socket.off('connect', load);
      window.removeEventListener('focus', onVisible); document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id, load, onChanged]);

  const mutate = async (withReply) => {
    const current = state.current;
    if (current.busy || (withReply && reply.trim().length < 2)) return;
    current.busy = true; current.sequence += 1; setSending(true); setError('');
    try {
      const result = withReply
        ? await feedbackApi.reply(id, { message: reply.trim(), status, clientId: clientId.current })
        : await feedbackApi.status(id, status);
      if (!current.active) return;
      accept(result.data);
      if (withReply) { setReply(''); clientId.current = requestKey(); }
      onChanged();
      if (!withReply) toast.success('Chat status updated');
    } catch (cause) { if (current.active) setError(cause.message); }
    finally {
      current.busy = false;
      if (current.active) { setSending(false); if (current.reload) { current.reload = false; void load(); } }
    }
  };
  return { record, error, loading, reply, status, sending, setStatus, refresh: load,
    setReply: (value) => { setReply(value); clientId.current = requestKey(); },
    send: (event) => { event.preventDefault(); return mutate(true); }, saveStatus: () => mutate(false) };
}
