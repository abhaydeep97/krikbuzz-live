import { useRef, useState } from 'react';
import { Mic, MicOff, Send, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { extractApiError } from '../../services/api';
import { aiService } from '../../services/aiService';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'Who has hit the most sixes?',
  'How many wickets have fallen?',
  'How many runs were scored in the last over?',
  'How many runs are required to win?',
];

interface MessageItem {
  id: string;
  role: 'user' | 'ai';
  content: string;
  isError?: boolean;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function AskMatchPanel({ matchId }: { matchId: string }) {
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const ask = async (rawQ: string) => {
    const trimmed = rawQ.trim();
    if (!trimmed || loading) return;
    const userId = `u-${Date.now()}`;
    setMessages((prev) => [...prev, { id: userId, role: 'user', content: trimmed }]);
    setQuestion('');
    setLoading(true);
    try {
      const answer = await aiService.askMatch(matchId, trimmed);
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'ai', content: answer },
      ]);
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'ai',
          content: extractApiError(error, 'Could not fetch answer. Please try again.'),
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.info('Voice input is not supported in this browser.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) setQuestion(transcript);
    };
    rec.onerror = () => {
      setListening(false);
      toast.warning('Microphone permission denied or voice capture failed.');
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="kb-card flex h-[470px] flex-col overflow-hidden">
      <div className="h-[3px] bg-gradient-to-r from-emerald-400 via-teal-400 to-sky-400" />
      <div className="flex items-center justify-between border-b border-border bg-bg-secondary/45 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 className="font-display text-sm font-extrabold text-text-primary">
            Ask Krikbuzz AI
          </h2>
        </div>
        <span className="rounded-full border border-accent-green/35 bg-accent-green/12 px-2.5 py-0.5 text-[10px] font-bold uppercase text-accent-green">
          Grounded
        </span>
      </div>

      {/* Chat area */}
      <div className="kb-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3.5">
        {messages.length === 0 ? (
          <div className="space-y-3 py-2">
            <p className="text-center text-xs text-text-muted">
              Ask verified questions computed directly from live match data:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void ask(q)}
                  className="rounded-xl border border-border bg-bg-secondary/90 px-3 py-2 text-left text-[11px] font-semibold text-text-primary transition-all hover:border-accent-green/50 hover:bg-accent-green/10 hover:text-accent-green"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'rounded-tr-sm bg-gradient-to-br from-emerald-400 to-green-500 font-semibold text-slate-950'
                    : m.isError
                      ? 'rounded-tl-sm border border-accent-red/35 bg-accent-red/10 text-accent-red'
                      : 'rounded-tl-sm border border-border bg-bg-secondary/90 text-text-primary'
                }`}
              >
                {m.content}
              </div>
            </div>
          ))
        )}

        {loading && (
          <div className="flex justify-start">
            <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-bg-secondary px-3.5 py-2.5 text-xs text-text-muted">
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent-green" />
              Checking verified match stats...
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      <div className="border-t border-border bg-bg-secondary/45 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(question);
          }}
          className="flex items-center gap-1.5"
        >
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-all ${
              listening
                ? 'animate-pulse border-accent-red bg-accent-red/20 text-accent-red shadow-[0_0_12px_-2px_rgba(239,68,68,0.6)]'
                : 'border-border bg-bg-card text-text-muted hover:text-text-primary'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input
            type="text"
            value={question}
            maxLength={400}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Who is the top scorer?"
            aria-label="Ask a question about the match"
            className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-bg-card px-3 text-xs text-text-primary placeholder:text-text-muted focus:border-accent-green focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            aria-label="Ask question"
            className="kb-btn-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-xl disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
        <p className="mt-1.5 text-[10px] text-text-muted">
          Answers are generated strictly from available backend match data.
        </p>
      </div>
    </div>
  );
}
