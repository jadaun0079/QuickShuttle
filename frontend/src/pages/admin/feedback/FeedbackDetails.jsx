import { MessageSquare, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import FeedbackPassengerDetails from './FeedbackPassengerDetails';
import FeedbackConversation from './FeedbackConversation';
import { useFeedbackConversation } from './hooks/useFeedbackConversation';

export default function FeedbackDetails({ id, onClose, onChanged }) {
  const chat = useFeedbackConversation(id, onChanged);
  return <Dialog open onOpenChange={(open) => { if (!open && !chat.sending) onClose(); }}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 pr-5 text-xl"><MessageSquare className="h-5 w-5 shrink-0 text-primary" />Passenger chat</DialogTitle>
        <DialogDescription>Reply directly to the passenger. Resolving the feedback ends their chat.</DialogDescription>
      </DialogHeader>
      {chat.error && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">{chat.error}<Button type="button" variant="outline" size="sm" onClick={chat.refresh}><RefreshCw className="mr-1 h-3 w-3" />Retry</Button></div>}
      {chat.loading ? <div aria-label="Loading feedback" className="space-y-4 py-4">{[0,1,2].map((n) => <div key={n} className="h-20 animate-pulse rounded-xl bg-muted" />)}</div> : chat.record ? (
        <div className="grid items-start gap-5 lg:grid-cols-[240px_1fr]">
          <FeedbackPassengerDetails record={chat.record} />
          <FeedbackConversation {...chat} />
        </div>
      ) : <p className="py-8 text-center text-muted-foreground">Feedback could not be loaded. Please try again.</p>}
    </DialogContent>
  </Dialog>;
}
