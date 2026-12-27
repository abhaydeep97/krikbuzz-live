import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Send, Smile } from 'lucide-react';
import axios from 'axios';
import { toast } from 'sonner';
import { useAuth } from '../../hooks/useAuth';
import { extractApiError } from '../../services/api';
import { chatService } from '../../services/chatService';
import { useMatchStore } from '../../store/matchStore';
import { formatTimeShort, getInitials } from '../../utils/cricket';

const QUICK_EMOJIS = ['🏏', '🔥', '🎉', '💪', '👏', '😮', '🏆'];

export function FanChatPanel({ matchId }: { matchId: string }) {
  const { isAuthenticated, user } = useAuth();
  const messages = useMatchStore((s) => s.chatMessages);
  const connectionState = useMatchStore((s) => s.connectionState);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setFeedback(null);
    try {
      const msg = await chatService.sendMessage(matchId, trimmed);
      useMatchStore.getState().appendChatMessage(msg);
      setText('');
      setShowEmoji(false);
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 422) {
          const reason = extractApiError(error, 'Message blocked by moderation.');
          setFeedback(`Moderation: ${reason}`);
          toast.warning(reason);
        } else if (status === 429) {
          const reason = 'Rate limit reached (max 5 messages per 10 seconds). Please wait.';
          setFeedback(reason);
          toast.warning(reason);
        } else if (status === 401) {
          setFeedback('Please log in to send chat messages.');
        } else {
          setFeedback(extractApiError(error, 'Could not send message.'));
        }
      } else {
        setFeedback('Network error. Please retry.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="kb-card flex h-[470px] flex-col overflow-hidden">
      <div className="h-[3px] bg-gradient-to-r from-sky-400 to-indigo-400" />
      <div className="flex items-center justify-between border-b border-border bg-bg-secondary/45 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 className="font-display text-sm font-extrabold text-text-primary">Fan Chat</h2>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
            connectionState === 'live'
              ? 'border-accent-green/35 bg-accent-green/12 text-accent-green'
              : 'border-border bg-bg-secondary text-text-muted'
          }`}
        >
          {connectionState === 'live' && <span className="h-1.5 w-1.5 rounded-full bg-accent-green" />}
          {connectionState === 'live' ? 'Live' : connectionState}
        </span>
      </div>

      {/* Messages */}
      <div className="kb-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3.5">
        {messages.length === 0 ? (
          <div className="py-14 text-center text-xs text-text-muted">
            No fan messages yet. Start the conversation!
          </div>
        ) : (
          messages.map((m) => {
            const mine = user?.id === m.user_id;
            return (
              <div
                key={m.id}
                className={`flex items-start gap-2 ${mine ? 'flex-row-reverse' : ''}`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${
                    mine
                      ? 'border-accent-green/40 bg-accent-green/20 text-accent-green'
                      : 'border-border bg-bg-elevated text-text-primary'
                  }`}
                >
                  {getInitials(m.user_name)}
                </span>
                <div
                  className={`max-w-[82%] rounded-2xl border px-3 py-2 ${
                    mine
                      ? 'rounded-tr-sm border-accent-green/30 bg-accent-green/12'
                      : 'rounded-tl-sm border-border/70 bg-bg-secondary/90'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span
                      className={`truncate text-[11px] font-bold ${
                        mine ? 'text-accent-green' : 'text-accent-blue'
                      }`}
                    >
                      {mine ? 'You' : m.user_name}
                    </span>
                    <span className="shrink-0 text-[10px] text-text-muted">
                      {formatTimeShort(m.created_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-text-primary">
                    {m.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-border bg-bg-secondary/45 p-3">
        {feedback && (
          <p
            role="alert"
            className="mb-2 rounded-lg border border-accent-amber/30 bg-accent-amber/10 px-2.5 py-1.5 text-[11px] font-medium text-accent-amber"
          >
            {feedback}
          </p>
        )}

        {showEmoji && (
          <div className="mb-2 flex flex-wrap gap-1 rounded-xl border border-border bg-bg-card p-1.5">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setText((prev) => `${prev}${em}`.slice(0, 300))}
                className="rounded-lg px-2 py-1 text-sm transition-colors hover:bg-bg-elevated"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {isAuthenticated ? (
          <form onSubmit={handleSend} className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Insert emoji"
                onClick={() => setShowEmoji((v) => !v)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-bg-card text-text-muted hover:text-text-primary"
              >
                <Smile className="h-4 w-4" />
              </button>
              <input
                type="text"
                value={text}
                maxLength={300}
                onChange={(e) => setText(e.target.value)}
                placeholder="Cheer your team..."
                aria-label="Chat message"
                className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-bg-card px-3 text-xs text-text-primary placeholder:text-text-muted focus:border-accent-blue focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                aria-label="Send message"
                className="kb-btn-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-xl disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
            <div className="flex justify-between text-[10px] text-text-muted">
              <span>Moderated · Max 5 msgs / 10s</span>
              <span className="tabular-nums">{text.length}/300</span>
            </div>
          </form>
        ) : (
          <Link
            to="/login"
            className="flex w-full items-center justify-center rounded-xl border border-accent-green/35 bg-accent-green/10 py-2.5 text-xs font-bold text-accent-green transition-colors hover:bg-accent-green/20"
          >
            Log in to join fan chat
          </Link>
        )}
      </div>
    </div>
  );
}
