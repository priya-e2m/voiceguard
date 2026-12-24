import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, Copy, FileText, Plus, Sparkles, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { api, RateLimitError, type ChatMessage, type ChatProgress, type ChatSession, type Client, type Draft } from '../services/api';
import './brand-assistant.css';

interface BrandAssistantProps {
  client: Client;
  onNotify: (message: string) => void;
  onGoGuide?: () => void;
  initialPrompt?: string;
  draftId?: string;
  onDraftApplied?: (content: string, draft: Draft) => void;
  compact?: boolean;
}

const quickActions = ['Social post', 'Email', 'Subject lines', 'Product description', 'FAQ', 'Rewrite my text', 'Ad variations'];
const progressLabels: Record<string, string> = {
  reading_guide: 'Reading brand guide', drafting: 'Drafting', checking_hard_rules: 'Checking hard rules',
  checking_tone: 'Checking tone', revising: 'Revising', verified: 'Verified',
};

function sleep(ms: number) { return new Promise((resolve) => window.setTimeout(resolve, ms)); }
function initials(name: string) { return name.split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'C'; }
function verificationLabel(message: ChatMessage) {
  const report = message.verification;
  if (!report) return 'No verification report';
  if (report.status === 'verified') return 'Verified';
  if (report.status === 'refused') return "Can't write this";
  if (report.status === 'code_only') return 'Verified by code checks only';
  const count = (report.hard_violations_remaining?.length || 0) + (report.ai_issues_remaining?.length || 0);
  return `Partially verified: ${count} ${count === 1 ? 'issue' : 'issues'} remain`;
}

export function BrandAssistant({ client, onNotify, onGoGuide, initialPrompt = '', draftId, onDraftApplied, compact = false }: BrandAssistantProps) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [channel, setChannel] = useState('other');
  const [sending, setSending] = useState(false);
  const [retryAfter, setRetryAfter] = useState(0);
  const [progress, setProgress] = useState<ChatProgress>({ active: false });
  const [sendError, setSendError] = useState('');
  const [retryText, setRetryText] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [guideSections, setGuideSections] = useState<string[]>([]);
  const [useTarget, setUseTarget] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [usingMessageId, setUsingMessageId] = useState('');
  const [selectedActionMessage, setSelectedActionMessage] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const shouldFollowRef = useRef(true);
  const lastMessageRef = useRef<HTMLDivElement>(null);
  const initialPromptApplied = useRef(false);
  const notifyRef = useRef(onNotify);
  notifyRef.current = onNotify;

  const lastUserMessage = useMemo(() => [...messages].reverse().find((message) => message.role === 'user')?.content || '', [messages]);

  const loadSessions = useCallback(async (selectFirst = true) => {
    try {
      const rows = await api.chatSessions(client.id);
      setSessions(rows);
      if (selectFirst && !sessionId && rows[0]) setSessionId(rows[0].id);
    } catch (error) {
      notifyRef.current(error instanceof Error ? error.message : 'Could not load assistant chats');
    } finally {
      setSessionsLoading(false);
    }
  }, [client.id, sessionId]);

  useEffect(() => { void loadSessions(); }, [loadSessions]);
  useEffect(() => {
    if (retryAfter <= 0) return;
    const timer = window.setTimeout(() => setRetryAfter((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [retryAfter]);
  useEffect(() => {
    let active = true;
    void api.drafts(client.id, false).then((rows) => { if (active) setDrafts(rows); }).catch(() => {});
    void api.getGuides(client.id).then(async (guides) => {
      const current = guides.find((guide) => guide.active || (guide as { is_active?: boolean }).is_active);
      if (!current || !active) return;
      const chunks = await api.getGuideChunks(client.id, current.id);
      if (active) setGuideSections([...new Set(chunks.map((chunk) => chunk.section_title).filter((section): section is string => Boolean(section)))].slice(0, 5));
    }).catch(() => {});
    return () => { active = false; };
  }, [client.id]);

  useEffect(() => {
    if (!sessionId) { setMessages([]); return; }
    let active = true;
    setMessagesLoading(true);
    void api.chatMessages(client.id, sessionId).then((rows) => { if (active) setMessages(rows); })
      .catch((error) => { if (active) notifyRef.current(error instanceof Error ? error.message : 'Could not load chat messages'); })
      .finally(() => { if (active) setMessagesLoading(false); });
    return () => { active = false; };
  }, [client.id, sessionId]);

  useEffect(() => {
    if (!initialPrompt || initialPromptApplied.current) return;
    setMessageText(initialPrompt);
    initialPromptApplied.current = true;
  }, [initialPrompt]);

  useEffect(() => {
    if (shouldFollowRef.current) lastMessageRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, progress.step]);

  async function newChat() {
    try {
      const session = await api.createChatSession(client.id);
      setSessions((current) => [session, ...current]);
      setSessionId(session.id);
      setMessages([]);
      setMessageText('');
      setSendError('');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not start a new chat');
    }
  }

  async function send(text = messageText) {
    const content = text.trim();
    if (!content || sending || retryAfter > 0 || content.length > 4000) return;
    shouldFollowRef.current = !listRef.current || listRef.current.scrollHeight - listRef.current.scrollTop - listRef.current.clientHeight < 140;
    setSending(true);
    setSendError('');
    setRetryText(content);
    setMessageText('');
    setProgress({ active: true, step: 'reading_guide', label: progressLabels.reading_guide });
    let activeSessionId = sessionId;
    try {
      if (!activeSessionId) {
        const session = await api.createChatSession(client.id);
        activeSessionId = session.id;
        setSessionId(session.id);
        setSessions((current) => [session, ...current]);
      }
      setMessages((current) => [...current, {
        id: `pending-${Date.now()}`, session_id: activeSessionId, client_id: client.id, role: 'user',
        content, verification: null, rules_applied: [], model: null, attempts: 0, token_counts: {},
        feedback: null, created_at: new Date().toISOString(),
      }]);
      let complete = false;
      const pending = api.sendChatMessage(client.id, activeSessionId, content, channel).finally(() => { complete = true; });
      while (!complete) {
        await sleep(450);
        if (complete) break;
        try { setProgress(await api.chatProgress(client.id, activeSessionId)); } catch { /* final request reports the error */ }
      }
      const answer = await pending;
      const rows = await api.chatMessages(client.id, activeSessionId);
      setMessages(rows);
      setProgress({ active: false, step: 'verified', label: progressLabels.verified });
      setSessions((current) => current.map((session) => session.id === activeSessionId ? { ...session, title: content.slice(0, 72), updated_at: answer.created_at } : session).sort((a, b) => b.updated_at.localeCompare(a.updated_at)));
      setSelectedActionMessage('');
    } catch (error) {
      if (error instanceof RateLimitError) setRetryAfter(error.retryAfter);
      setSendError(error instanceof Error ? error.message : 'The assistant could not complete this request.');
      if (activeSessionId) {
        try { setMessages(await api.chatMessages(client.id, activeSessionId)); } catch { /* keep the inline retry card */ }
        try { setProgress(await api.chatProgress(client.id, activeSessionId)); } catch { setProgress({ active: false, error: 'Request failed' }); }
      }
    } finally {
      setSending(false);
      void loadSessions(false);
    }
  }

  function insertAction(action: string) {
    const prompts: Record<string, string> = {
      'Social post': 'Write a social post for this brand.', Email: 'Write an email for this brand.',
      'Subject lines': 'Give me email subject line options for this brand.',
      'Product description': 'Write a product description for this brand.', FAQ: 'Write a concise FAQ answer for this brand.',
      'Rewrite my text': 'Rewrite this text in this brand voice: ', 'Ad variations': 'Write three ad variations for this brand.',
    };
    setMessageText((current) => current ? `${current}\n${prompts[action]}` : prompts[action]);
  }

  async function useInDraft(message: ChatMessage) {
    if (!draftId && !useTarget) {
      setSelectedActionMessage(message.id);
      setUseTarget('new');
      setNewTitle(`${client.name} assistant draft`);
      return;
    }
    setUsingMessageId(message.id);
    try {
      const options = draftId ? { draft_id: draftId } : useTarget === 'new' ? { new_title: newTitle || `${client.name} assistant draft` } : { draft_id: useTarget };
      const result = await api.useAssistantInDraft(client.id, message.id, options);
      const saved = await api.draft(client.id, result.draft_id);
      if (draftId) onDraftApplied?.(message.content, saved);
      setDrafts((current) => [saved, ...current.filter((draft) => draft.id !== saved.id)]);
      setSelectedActionMessage('');
      setUseTarget('');
      onNotify(`Added answer to “${saved.title}”`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not use this answer in a draft');
    } finally {
      setUsingMessageId('');
    }
  }

  async function feedback(message: ChatMessage, value: 'up' | 'down') {
    try {
      const updated = await api.assistantFeedback(client.id, message.id, message.feedback === value ? null : value);
      setMessages((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch { onNotify('Could not save feedback'); }
  }

  const prompts = [
    `Write a short update for a ${client.industry} audience.`,
    ...guideSections.slice(0, 2).map((section) => `Draft content about ${section}.`),
    `Rewrite this in ${client.name}'s voice: [paste text]`,
  ].slice(0, 4);

  return <div className={`vg-assistant${compact ? ' is-compact' : ''}`}>
    <aside className="vg-assistant-sessions">
      <div className="vg-assistant-rail-head"><span>Chats</span><button className="textbtn" onClick={() => void newChat()} aria-label="New chat"><Plus size={15} /> New</button></div>
      <div className="vg-assistant-session-list">
        {sessionsLoading ? Array.from({ length: 4 }, (_, index) => <div className="vg-assistant-session-skeleton" key={index} />) : sessions.map((session) => <button key={session.id} className={session.id === sessionId ? 'vg-assistant-session active' : 'vg-assistant-session'} onClick={() => { setSessionId(session.id); setSendError(''); }}>
          <span>{session.title}</span><small>{new Date(session.updated_at).toLocaleDateString()}</small>
        </button>)}
        {!sessionsLoading && sessions.length === 0 && <p className="vg-assistant-rail-empty">Your client chats will appear here.</p>}
      </div>
    </aside>
    <section className="vg-assistant-chat">
      <header className="vg-assistant-header">
        <div><div className="vg-assistant-client-title">{client.name}<span className="vg-assistant-voice-chip">{client.brand_voice}</span></div><p>Writes only from {client.name}'s brand guide</p></div>
        <button className="textbtn" onClick={() => void newChat()}><Plus size={15} /> New chat</button>
      </header>
      <div className="vg-assistant-messages" ref={listRef} onScroll={() => { const node = listRef.current; shouldFollowRef.current = !node || node.scrollHeight - node.scrollTop - node.clientHeight < 140; }}>
        {messagesLoading ? <div className="vg-assistant-message-skeleton"><i /><span /><span /></div> : messages.length === 0 ? <div className="vg-assistant-empty"><span className="vg-assistant-empty-mark"><Sparkles size={18} /></span><h3>Write in {client.name}'s voice</h3><p>Use the guide to create or refine brand content.</p><div className="vg-assistant-prompts">{prompts.map((prompt) => <button key={prompt} onClick={() => setMessageText(prompt)}>{prompt}</button>)}</div></div> : messages.map((message) => <article className={`vg-assistant-message ${message.role}`} key={message.id}>
          <div className="vg-assistant-avatar">{message.role === 'user' ? initials('You') : initials(client.name)}</div>
          <div className="vg-assistant-message-body">
            <div className="vg-assistant-message-meta"><b>{message.role === 'user' ? 'You' : client.name}</b><time>{new Date(message.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></div>
            <div className={message.verification?.status === 'refused' ? 'vg-assistant-answer is-refusal' : 'vg-assistant-answer'}>{message.content}</div>
            {message.role === 'assistant' && message.verification && <details className="vg-assistant-verification">
              <summary><span className={`vg-assistant-badge ${message.verification.status}`}>{verificationLabel(message)}</span><ChevronDown size={14} /></summary>
              <div className="vg-assistant-report">
                <p>{message.verification.attempts} {message.verification.attempts === 1 ? 'attempt' : 'attempts'} · {message.verification.char_count} characters</p>
                {message.verification.limits_checked?.max_characters && <p>Limit checked: {message.verification.limits_checked.max_characters} characters ({message.verification.limits_checked.channel})</p>}
                {message.verification.checks.map((check) => <div className="vg-assistant-check" key={check.name}><span>{check.passed ? 'Passed' : 'Needs attention'}</span><b>{check.name}</b><small>{check.detail}</small></div>)}
                {message.verification.rules_applied?.length > 0 && <div className="vg-assistant-citations"><b>Rules applied</b>{message.verification.rules_applied.map((rule, index) => <blockquote key={`${rule.rule_id || 'quote'}-${index}`}>“{rule.quote}” <button className="textbtn" onClick={onGoGuide}>View in guide</button></blockquote>)}</div>}
                {[...(message.verification.hard_violations_remaining || []), ...(message.verification.ai_issues_remaining || [])].map((issue, index) => <div className="vg-assistant-issue" key={index}><b>{String(issue.issue_type || issue.severity || 'Issue')}</b><span>{String(issue.detail || '')}</span>{Boolean(issue.quote) && <blockquote>“{String(issue.quote)}”</blockquote>}</div>)}
                {message.verification.assumptions?.length ? <div><b>Assumptions / placeholders</b><ul>{message.verification.assumptions.map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null}
                {message.verification.notes?.length ? <ul>{message.verification.notes.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
              </div>
            </details>}
            {message.role === 'assistant' && <div className="vg-assistant-actions">
              <button onClick={() => void navigator.clipboard.writeText(message.content).then(() => onNotify('Answer copied'))}><Copy size={13} /> Copy</button>
              <button onClick={() => void useInDraft(message)} disabled={usingMessageId === message.id}><FileText size={13} /> {usingMessageId === message.id ? 'Saving…' : 'Use in draft'}</button>
              <button onClick={() => void send(`Regenerate the answer to my latest request with fresh wording. Original request: ${lastUserMessage}`)}><Sparkles size={13} /> Regenerate</button>
              <button onClick={() => void send(`Make this answer shorter while preserving every applicable brand rule: ${message.content}`)}>Shorter</button>
              <button onClick={() => void send(`Make this answer warmer and more personable while preserving every applicable brand rule: ${message.content}`)}>Warmer</button>
              <button aria-label="Helpful answer" className={message.feedback === 'up' ? 'selected' : ''} onClick={() => void feedback(message, 'up')}><ThumbsUp size={13} /></button>
              <button aria-label="Unhelpful answer" className={message.feedback === 'down' ? 'selected' : ''} onClick={() => void feedback(message, 'down')}><ThumbsDown size={13} /></button>
              {message.verification?.status === 'refused' && <button onClick={() => void send(`Write a compliant version of this request, following the cited rule: ${lastUserMessage}`)}>Write a compliant version</button>}
            </div>}
            {selectedActionMessage === message.id && !draftId && <div className="vg-assistant-use-row"><select aria-label="Choose a draft" value={useTarget} onChange={(event) => setUseTarget(event.target.value)}><option value="new">Create a new draft</option>{drafts.map((draft) => <option value={draft.id} key={draft.id}>{draft.title}</option>)}</select>{useTarget === 'new' && <input aria-label="New draft title" value={newTitle} onChange={(event) => setNewTitle(event.target.value)} maxLength={255} /> }<button className="primary" onClick={() => void useInDraft(message)}>Use answer</button></div>}
          </div>
        </article>)}
        <div ref={lastMessageRef} />
      </div>
      <div className={`vg-assistant-status${sending ? ' active' : ''}`} aria-live="polite" aria-atomic="true">
        {sending ? <><span className="vg-assistant-status-dot" />{progress.label || progressLabels[progress.step || 'reading_guide'] || 'Checking answer'}</> : retryAfter > 0 ? <span role="status">Please wait {retryAfter}s before sending another request.</span> : sendError ? <span role="alert">{sendError} <button className="textbtn" onClick={() => void send(retryText)}>Retry</button></span> : null}
      </div>
      <div className="vg-assistant-composer">
        <div className="vg-assistant-quick-actions">{quickActions.map((action) => <button key={action} onClick={() => insertAction(action)}>{action}</button>)}</div>
        <div className="vg-assistant-compose-row"><select aria-label="Channel" value={channel} onChange={(event) => setChannel(event.target.value)}><option value="social">Social</option><option value="email">Email</option><option value="push">Push</option><option value="web">Web</option><option value="other">Other</option></select><textarea value={messageText} onChange={(event) => setMessageText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} placeholder={`Ask about ${client.name}'s brand…`} maxLength={4000} rows={2} /><button className="primary vg-assistant-send" onClick={() => void send()} disabled={!messageText.trim() || messageText.length > 4000 || sending || retryAfter > 0} aria-label="Send message"><ArrowUp size={17} /></button></div>
        <div className="vg-assistant-compose-foot"><span>Enter to send · Shift+Enter for a new line</span><span>{messageText.length}/4,000</span></div>
      </div>
    </section>
  </div>;
}

export function BrandAssistantDrawer({ client, onNotify, draftId, initialPrompt, onDraftApplied, onClose }: BrandAssistantProps & { onClose: () => void }) {
  return <div className="vg-assistant-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="vg-assistant-drawer" role="dialog" aria-modal="true" aria-label={`${client.name} Brand Assistant`}>
      <button className="vg-assistant-drawer-close" onClick={onClose} aria-label="Close assistant"><X size={17} /></button>
      <BrandAssistant client={client} onNotify={onNotify} initialPrompt={initialPrompt} draftId={draftId} onDraftApplied={onDraftApplied} compact />
    </section>
  </div>;
}
