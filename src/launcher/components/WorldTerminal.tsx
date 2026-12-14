import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { readTerminalStream, TerminalRequestError, type TerminalErrorInfo, type Source } from '../terminal-stream';
import { parseTerminalOutput, type TerminalControl } from '../terminal-control';
import { citedSources } from '../terminal-sources';
import { requestHistory } from '../terminal-history';
import { CHAT_LIMITS, normalizeChatText } from '../../../lib/chat-messages';
import suggestions from '../generated/chat-suggestions.json';
import ChatMarkdown from './ChatMarkdown';
import LauncherIcon from './LauncherIcon';
import TerminalSelect from './TerminalSelect';
import TerminalStatus from './TerminalStatus';
import { TurnstileController } from '../turnstile';
import '../world-terminal.css';

const LLM_CONFIG_KEY = 'sch-nie:llm-config';
const TURNSTILE_SITE_KEY = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY?.trim() || '';
type ModelConfig = {
  apiKey: string; baseUrl: string; model: string; context_limit: string;
  temperature: string; top_p: string; top_k: string; presence_penalty: string; frequency_penalty: string; max_tokens: string;
};
const SAMPLING_FIELDS = ['temperature', 'top_p', 'top_k', 'presence_penalty', 'frequency_penalty', 'max_tokens'] as const;
const { history: CONTEXT_LIMIT_DEFAULT, contextMin: CONTEXT_LIMIT_MIN, contextMax: CONTEXT_LIMIT_MAX } = CHAT_LIMITS;
const SAMPLING_CONTROLS: readonly { key: typeof SAMPLING_FIELDS[number]; label: string; min: number; max: number; step: number; hint?: string }[] = [
  { key: 'temperature', label: '温度', min: 0, max: 2, step: 0.05 },
  { key: 'top_p', label: 'Top-P', min: 0, max: 1, step: 0.05 },
  { key: 'top_k', label: 'Top-K', min: 1, max: 200, step: 1, hint: '仅部分模型支持' },
  { key: 'presence_penalty', label: '存在惩罚', min: -2, max: 2, step: 0.1 },
  { key: 'frequency_penalty', label: '频率惩罚', min: -2, max: 2, step: 0.1 },
  { key: 'max_tokens', label: '输出上限', min: 1, max: 8192, step: 1 },
];
const defaultModelConfig = (): ModelConfig => ({ apiKey: '', baseUrl: '', model: '', context_limit: '', temperature: '', top_p: '', top_k: '', presence_penalty: '', frequency_penalty: '', max_tokens: '' });
function loadModelConfig(): ModelConfig {
  try {
    if (typeof localStorage === 'undefined') return defaultModelConfig();
    const raw = localStorage.getItem(LLM_CONFIG_KEY);
    if (raw) {
      const value = JSON.parse(raw);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const str = (key: string) => typeof value[key] === 'string' ? value[key] : '';
        const config = { apiKey: '', baseUrl: str('baseUrl'), model: str('model'), context_limit: str('context_limit'), temperature: str('temperature'), top_p: str('top_p'), top_k: str('top_k'), presence_penalty: str('presence_penalty'), frequency_penalty: str('frequency_penalty'), max_tokens: str('max_tokens') };
        if (str('apiKey')) localStorage.setItem(LLM_CONFIG_KEY, JSON.stringify(config));
        return config;
      }
    }
  } catch {}
  return defaultModelConfig();
}

function normalizeConfig(draft: ModelConfig): ModelConfig {
  return {
    apiKey: draft.apiKey.trim().slice(0, 200), baseUrl: draft.baseUrl.trim(), model: draft.model.trim().slice(0, 80), context_limit: draft.context_limit.trim(),
    temperature: draft.temperature.trim(), top_p: draft.top_p.trim(), top_k: draft.top_k.trim(),
    presence_penalty: draft.presence_penalty.trim(), frequency_penalty: draft.frequency_penalty.trim(), max_tokens: draft.max_tokens.trim(),
  };
}

function persistModelPreferences(config: ModelConfig) {
  try { localStorage.setItem(LLM_CONFIG_KEY, JSON.stringify({ ...config, apiKey: '' })); } catch {}
}

const hasCustomValues = (cfg: ModelConfig) => Boolean(cfg.baseUrl.trim() || cfg.model.trim() || cfg.context_limit.trim() || SAMPLING_FIELDS.some(field => cfg[field].trim()));

type Message = { role: 'user' | 'assistant'; content: string; sources?: Source[]; control?: TerminalControl; complete?: boolean };
const modeCopy = {
  chat: { title: '档案索引', placeholder: '输入问题，或从上方选一篇文章' },
  tutor: { title: '概念解读', placeholder: '输入需要解释的概念' },
  scholar: { title: '原文考据', placeholder: '输入要核对的说法' },
} as const;

export default function WorldTerminal({ mobile = false, accent = '#f4ee00', onOpenChange }: { mobile?: boolean; accent?: string; onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false), [input, setInput] = useState('');
  const [mode, setMode] = useState('chat');
  const [site, setSite] = useState('all');
  const [messages, setMessages] = useState<Message[]>([]), [busy, setBusy] = useState(false);
  const [error, setError] = useState<TerminalErrorInfo | null>(null), [notice, setNotice] = useState('');
  const [visitorName, setVisitorName] = useState('访客'), [nameDraft, setNameDraft] = useState(''), [editingSpeaker, setEditingSpeaker] = useState<number | null>(null);
  const [modelConfig, setModelConfig] = useState(loadModelConfig), [configOpen, setConfigOpen] = useState(false), [configDraft, setConfigDraft] = useState(modelConfig), [configError, setConfigError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null), trigger = useRef<HTMLButtonElement>(null), editor = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null), controller = useRef<AbortController | null>(null), stick = useRef(true), configPanel = useRef<HTMLFormElement>(null);
  const busyRef = useRef(false);
  const configTrigger = useRef<HTMLButtonElement>(null);
  const turnstileMount = useRef<HTMLDivElement>(null);
  const turnstileController = useRef<TurnstileController | null>(null);
  if (!turnstileController.current) turnstileController.current = new TurnstileController();
  const candidates = suggestions.filter(item => item.mode === mode && (site === 'all' || item.site === site));
  // Interleave physical sites for the all-sites view; never confuse site with category.
  const gridPrompts = site === 'all'
    ? ['blog', 'world', 'zero'].flatMap(id => candidates.find(item => item.site === id) || [])
    : candidates.slice(0, 3);
  const configuredContext = Number(modelConfig.context_limit);
  const contextLimit = Number.isFinite(configuredContext) && configuredContext >= CONTEXT_LIMIT_MIN && configuredContext <= CONTEXT_LIMIT_MAX ? Math.round(configuredContext) : CONTEXT_LIMIT_DEFAULT;
  useEffect(() => {
    if (open) { dialog.current?.showModal(); if (!mobile) editor.current?.focus({ preventScroll: true }); }
    onOpenChange?.(open);
  }, [open, mobile, onOpenChange]);
  useEffect(() => {
    if (!open || !mobile || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const syncViewport = () => {
      // Follow the visible area when the on-screen keyboard opens; retain pinch zoom.
      if (viewport.scale !== 1) return;
      dialog.current?.style.setProperty('--terminal-height', `${viewport.height}px`);
      dialog.current?.style.setProperty('--terminal-top', `${viewport.offsetTop}px`);
      if (viewport.height < 500) dialog.current?.setAttribute('data-compact', 'true');
      else dialog.current?.removeAttribute('data-compact');
    };
    syncViewport();
    viewport.addEventListener('resize', syncViewport);
    viewport.addEventListener('scroll', syncViewport);
    return () => { viewport.removeEventListener('resize', syncViewport); viewport.removeEventListener('scroll', syncViewport); };
  }, [open, mobile]);
  useEffect(() => () => { controller.current?.abort(); turnstileController.current?.dispose(); }, []);
  const [showKey, setShowKey] = useState(false);
  const restoreConfigFocus = useRef(false);
  useEffect(() => {
    if (configOpen) configPanel.current?.querySelector('button')?.focus({ preventScroll: true });
    else if (restoreConfigFocus.current) {
      restoreConfigFocus.current = false;
      configTrigger.current?.focus({ preventScroll: true });
    }
  }, [configOpen]);
  useEffect(() => {
    if (scroll.current && (!messages.length || stick.current)) scroll.current.scrollTop = messages.length ? scroll.current.scrollHeight : 0;
  }, [messages, busy, error]);
  function close() { controller.current?.abort(); setConfigOpen(false); setOpen(false); trigger.current?.focus(); }
  const dismiss = configOpen ? closeConfig : close;
  function closeConfig() {
    restoreConfigFocus.current = true;
    setConfigOpen(false);
    setConfigDraft(defaultModelConfig());
  }
  function beginNameEdit(index: number) { setNameDraft(visitorName); setEditingSpeaker(index); }
  function commitName() { const nextName = nameDraft.trim().slice(0, 20); if (nextName) setVisitorName(nextName); setEditingSpeaker(null); }
  function reset(nextSite = site) {
    controller.current?.abort();
    setMessages([]); setInput(''); setError(null); setNotice(''); setEditingSpeaker(null); setSite(nextSite);
  }
  function openConfig() { setShowKey(false); setConfigDraft(modelConfig); setConfigError(''); setConfigOpen(true); }
  function saveConfig() {
    const next = normalizeConfig(configDraft);
    if (hasCustomValues(next) && !next.apiKey) { setConfigError('请填写个人密钥后再保存自定义参数。'); configPanel.current?.querySelector<HTMLInputElement>('#terminal-key')?.focus(); return; }
    setConfigError('');
    setModelConfig(next); closeConfig();
    persistModelPreferences(next);
  }
  function clearConfig() {
    const next = defaultModelConfig();
    setModelConfig(next); closeConfig();
    try { localStorage.removeItem(LLM_CONFIG_KEY); } catch {}
  }
  function fillPrompt(question: string) {
    setInput(question);
    editor.current?.focus();
  }
  async function send(question = input, retry = false) {
    const cleanQuestion = normalizeChatText(question);
    if (busyRef.current || !cleanQuestion) return;
    if (cleanQuestion.length > CHAT_LIMITS.input) {
      setError({ message: `请将问题缩短到${CHAT_LIMITS.input}个字符以内。`, phase: '检查问题' });
      return;
    }
    if (hasCustomValues(modelConfig) && !modelConfig.apiKey.trim()) {
      setError({ message: '你自定义了模型参数，但未提供自己的 API Key。请打开“模型设置”补填。', code: 'API_KEY_REQUIRED', phase: '校验配置' });
      return;
    }
    const previous = retry ? messages.slice(0, -2) : messages;
    const requestMessages = requestHistory(previous, cleanQuestion, contextLimit);
    const next: Message[] = [...previous, { role: 'user', content: question.trim() }, { role: 'assistant', content: '' }];
    setMessages(next); setInput(''); setError(null); setNotice(''); setBusy(true); busyRef.current = true; stick.current = true;
    const abort = new AbortController(); controller.current = abort;
    const timer = window.setTimeout(() => abort.abort('timeout'), 35000);
    let answer = '', sources: Source[] = [], phase = '连接对话接口';
    const configuredTokens = Number(modelConfig.max_tokens);
    // 输出保险上限随用户配置的 max_tokens 放大（英文约 4 字符/token 为最宽情形），未配置时沿用 12000（对应默认 1200 token 的既有余量）。
    const outputCap = Number.isFinite(configuredTokens) && configuredTokens > 0 ? Math.max(12000, configuredTokens * 4) : 12000;
    const update = (complete = false) => {
      const parsed = parseTerminalOutput(answer);
      setMessages([...next.slice(0, -1), { role: 'assistant', content: parsed.content, sources, control: parsed.control, complete }]);
    };
    try {
      phase = '安全验证';
      const turnstileToken = TURNSTILE_SITE_KEY ? await turnstileController.current!.execute(turnstileMount.current!, TURNSTILE_SITE_KEY, abort.signal) : '';
      phase = '连接对话接口';
      const sampling: Record<string, number> = {};
      for (const field of SAMPLING_FIELDS) {
        const raw = modelConfig[field];
        if (raw.trim() !== '' && Number.isFinite(Number(raw))) sampling[field] = Number(raw);
      }
      const payload = { messages: requestMessages, category: 'all', site, mode, visitorName, apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, model: modelConfig.model, context_limit: contextLimit, turnstileToken, requestId: globalThis.crypto.randomUUID(), ...sampling };
      let body = JSON.stringify(payload);
      const encoder = new TextEncoder();
      while (requestMessages.length > 1 && encoder.encode(body).byteLength > CHAT_LIMITS.bodyBytes) {
        requestMessages.splice(0, 2);
        body = JSON.stringify(payload);
      }
      const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: abort.signal });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        const fallback = response.status === 404 ? '当前站点未找到问答接口' : `问答接口返回HTTP ${response.status}`;
        throw new TerminalRequestError(payload, fallback, response.status);
      }
      if (!response.body) throw new Error('浏览器未收到响应流');
      phase = '读取流式回答';
      await readTerminalStream(response.body, event => {
        if (event.type === 'text') { answer += event.value; if (answer.length > outputCap) throw new Error('回答过长，已停止'); update(); }
        if (event.type === 'sources') { sources = event.value; update(); }
        if (event.type === 'length') setNotice('本次回答达到长度上限，你可以继续追问。');
      });
      abort.signal.throwIfAborted();
      if (!parseTerminalOutput(answer).content) throw new Error('未收到回答正文，请重试');
      update(true);
    } catch (e) {
      update(false);
      const fallback: TerminalErrorInfo = abort.signal.aborted
        ? { message: abort.signal.reason === 'timeout' ? '连接超时，请重试' : '已停止生成，可重试或提出新问题', code: abort.signal.reason === 'timeout' ? 'REQUEST_TIMEOUT' : 'REQUEST_ABORTED' }
        : { message: e instanceof Error ? e.message : '连接失败，请重试', code: 'CLIENT_ERROR' };
      const info = e instanceof TerminalRequestError ? e.info : fallback;
      setError({ ...info, phase: info.phase || phase });
    } finally { window.clearTimeout(timer); setBusy(false); busyRef.current = false; controller.current = null; }
  }
  const retryQuestion = messages.at(-1)?.complete === false ? messages.at(-2)?.content : '';
  const copy = modeCopy[mode as keyof typeof modeCopy];
  const placeholder = messages.length ? '继续提问' : copy.placeholder;
  const lastAssistant = [...messages].reverse().find(message => message.role === 'assistant');
  const scores = !busy && lastAssistant?.complete ? lastAssistant.control : undefined;
  const contextChars = requestHistory(messages, input, contextLimit).reduce((total, message) => total + message.content.length, 0);
  const contextPercent = Math.min(100, Math.round(contextChars / contextLimit * 100));
  const status = busy ? '生成中' : error ? (error.code === 'REQUEST_ABORTED' ? '已停止' : '连接异常') : lastAssistant?.complete ? lastAssistant.control?.label || '已完成' : '就绪';
  const modal = open && <dialog ref={dialog} className={`world-terminal world-terminal--${mode} ${mobile ? 'world-terminal--mobile' : ''}`} aria-labelledby={mobile ? 'mobile-terminal-title' : 'terminal-title'}
    style={{ '--terminal-accent': accent } as CSSProperties} onCancel={e => { e.preventDefault(); dismiss(); }} onClose={close}
    onClick={e => { if (e.target === e.currentTarget) { const box = e.currentTarget.getBoundingClientRect(); if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dismiss(); } }}>
    <div className="world-terminal__shell" hidden={configOpen}>
      <header className="world-terminal__header">
        <div className="world-terminal__brand">
          <span className="world-terminal__monogram" aria-hidden="true">SCHNIE</span>
          <h2 id={mobile ? 'mobile-terminal-title' : 'terminal-title'}>世界终端</h2>
        </div>
        <button type="button" className="world-terminal__close" onClick={close} aria-label="关闭世界终端"><LauncherIcon name="close" /></button>
      </header>
      <div className="world-terminal__settings">
        <TerminalSelect label="网站来源" value={site} disabled={busy} onChange={reset} options={[
          { value: 'all', label: '全部网站', detail: '跨站检索' }, { value: 'blog', label: 'BLOG', detail: 'blog.sch-nie.com' }, { value: 'world', label: 'WORLD', detail: 'world.sch-nie.com' }, { value: 'zero', label: 'ZERO', detail: 'zero.sch-nie.com' },
        ]} />
        <TerminalSelect label="交流模式" value={mode} disabled={busy} onChange={setMode} options={[
          { value: 'chat', label: '轻松畅聊', detail: '从资料出发，自然交流' }, { value: 'tutor', label: '耐心讲解', detail: '拆解概念，循序渐进' }, { value: 'scholar', label: '资料考据', detail: '核对原文，追溯来源' },
        ]} />
        <button className="world-terminal__new" type="button" disabled={busy || !messages.length} onClick={() => reset()}>新对话</button>
      </div>
      <div className="world-terminal__thread" ref={scroll} onScroll={() => { const el = scroll.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90; }}>
        {!messages.length && <section className="world-terminal__welcome">
          <div className="world-terminal__welcome-copy">
          <h3>{copy.title}</h3>
          </div>
          <div className="world-terminal__suggestions">
            {gridPrompts.map(item => (
              <button key={item.question} type="button" className="world-terminal__suggestion-card" title={item.question} onClick={() => fillPrompt(item.question)}>
                <span className="world-terminal__suggestion-site" data-site={item.site}>{item.site.toUpperCase()}</span>
                <strong>{item.title}</strong>
                <span className="world-terminal__insert" aria-hidden="true">↘</span>
              </button>
            ))}
          </div>
        </section>}
        {messages.map((message, i) => {
          const generating = busy && i === messages.length - 1;
          const references = !generating && message.control?.sources !== 'none' ? citedSources(message.sources, message.content) : [];
          return <article className={`world-terminal__message world-terminal__message--${message.role}`} key={i}>
          <div className="world-terminal__speaker">{message.role === 'user' ? (editingSpeaker === i ? <form className="world-terminal__name-editor" onSubmit={e => { e.preventDefault(); commitName(); }}><span>YOU /</span><input autoFocus value={nameDraft} maxLength={20} aria-label="临时昵称" onChange={e => setNameDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setEditingSpeaker(null); }} /><button type="submit">保存</button></form> : <button type="button" className="world-terminal__speaker-button" onClick={() => beginNameEdit(i)} aria-label="修改临时昵称">YOU / {visitorName}</button>) : '世界终端'}{message.role === 'assistant' && !message.complete && message.content && !generating ? ' · 未完成' : ''}</div>
          <div className="world-terminal__text">{message.content ? (message.role === 'assistant' ? <ChatMarkdown content={message.content} references={references} /> : message.content) : (generating ? '正在检索资料，组织回答…' : '')}</div>
          {references.length > 0 && <details className="world-terminal__sources"><summary>参考资料 · {references.length}</summary>{references.map(source => (
            <div className="world-terminal__source-row" key={`${source.url}-${source.title}`}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                <span>［{source.numbers.join('、')}］</span> {source.urlKind === 'article' ? `阅读《${source.title}》 ↗` : `${source.title} · 来源入口 ↗`}
                <small>{[source.siteName || source.site?.toUpperCase(), source.section].filter(Boolean).join(' · ')}</small>
              </a>
              <button type="button" disabled={busy || !!input.trim()} aria-label={`追问《${source.title}》`} onClick={() => fillPrompt(`请结合《${source.title}》${source.section ? `的“${source.section}”` : ''}说明：`)}>追问此文</button>
            </div>
          ))}</details>}
        </article>; })}
      </div>
      <div className="world-terminal__feedback" aria-live="polite">
        {error && <div className="world-terminal__error" role="alert"><p><strong>{error.message}</strong>{error.status ? ` · HTTP ${error.status}` : ''}</p><p className="world-terminal__error-meta">阶段：{error.phase || '未知'}{error.code ? ` · ${error.code}` : ''}{error.requestId ? ` · 请求 ${error.requestId}` : ''}</p>{error.hint && <p className="world-terminal__error-hint">建议：{error.hint}</p>}{retryQuestion && !busy && <button type="button" onClick={() => send(retryQuestion, true)}>重试上次问题</button>}</div>}
        {notice && <p>{notice}</p>}
      </div>
      {TURNSTILE_SITE_KEY && <div ref={turnstileMount} className="world-terminal__turnstile" aria-label="安全验证" />}
      <TerminalStatus status={status} state={busy ? 'busy' : error ? 'error' : 'ready'} contextPercent={contextPercent} contextChars={contextChars} contextLimit={contextLimit} trust={scores?.trust} affinity={scores?.affinity} />
      <form className="world-terminal__composer" onSubmit={e => { e.preventDefault(); void send(); }}>
        <textarea ref={editor} value={input} onChange={e => setInput(e.target.value)} maxLength={CHAT_LIMITS.input} rows={2} aria-label="输入你的问题" placeholder={placeholder} disabled={busy}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !mobile) { e.preventDefault(); void send(); } }} />
        <div className="world-terminal__compose-bottom"><span>{input.length > 1000 ? `${input.length} / 1200` : <span className="world-terminal__keyhint">Shift + Enter 换行</span>}</span>
          <div className="world-terminal__compose-actions">
            <button ref={configTrigger} type="button" className="world-terminal__config" onClick={openConfig} aria-label="模型设置" aria-haspopup="dialog" aria-expanded={configOpen} title="模型设置"><LauncherIcon name="info" /></button>
            {busy ? <button type="button" onClick={() => controller.current?.abort()}>停止生成 ■</button> : <button type="submit" disabled={!normalizeChatText(input)} aria-label="发送问题">发送<span aria-hidden="true"> →</span></button>}
          </div>
        </div>
      </form>
    </div>
    {configOpen && <form ref={configPanel} className="world-terminal__config-panel" role="dialog" aria-label="模型设置"
      onSubmit={e => { e.preventDefault(); saveConfig(); }}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeConfig(); } }}>
      <header className="world-terminal__config-heading">
        <button type="button" className="world-terminal__close" aria-label="关闭模型设置" onClick={closeConfig}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m10 4-8 8 8 8M2 12h20"/></svg>
        </button>
        <h2>模型设置</h2>
      </header>
      <div className="world-terminal__config-body">
        <p className="world-terminal__config-intro">留空使用站点默认值。自定义参数需填写个人密钥。</p>
        <div className="world-terminal__config-key">
          <label htmlFor="terminal-key">API Key</label>
          <input id="terminal-key" type={showKey ? 'text' : 'password'} value={configDraft.apiKey} maxLength={200}
            onChange={e => { setConfigDraft({ ...configDraft, apiKey: e.target.value }); setConfigError(''); }}
            placeholder="输入个人密钥" autoComplete="off" spellCheck={false} autoCapitalize="none" aria-label="API Key"
            aria-describedby="terminal-key-note" aria-invalid={!!configError} />
          <button type="button" aria-label={showKey ? '隐藏密钥' : '显示密钥'} onClick={() => setShowKey(!showKey)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
              {showKey && <path d="M3 3L21 21"/>}
            </svg>
          </button>
        </div>
        {configError && <p className="world-terminal__config-error" role="alert">{configError}</p>}
        <p id="terminal-key-note">本站服务器会接收密钥并代为调用模型。密钥刷新后清除，其余设置保存在本机。</p>
        <label>接口地址<input value={configDraft.baseUrl} onChange={e => setConfigDraft({ ...configDraft, baseUrl: e.target.value })}
          placeholder="https://api.deepseek.com/chat/completions" autoComplete="off" spellCheck={false} autoCapitalize="none" inputMode="url" aria-label="接口地址" /></label>
        <label>模型名称<input value={configDraft.model} onChange={e => setConfigDraft({ ...configDraft, model: e.target.value })}
          placeholder="deepseek-chat" maxLength={80} autoComplete="off" spellCheck={false} autoCapitalize="none" aria-label="模型名称" /></label>
        <label>上下文窗口上限 <small>{CONTEXT_LIMIT_MIN}–{CONTEXT_LIMIT_MAX}字符</small>
          <input type="number" min={CONTEXT_LIMIT_MIN} max={CONTEXT_LIMIT_MAX} step={1} inputMode="numeric"
            value={configDraft.context_limit} onChange={e => setConfigDraft({ ...configDraft, context_limit: e.target.value })}
            placeholder={String(CONTEXT_LIMIT_DEFAULT)} aria-label="上下文窗口上限" /></label>
        <details className="world-terminal__config-advanced" onToggle={e => {
          if (e.currentTarget.open) e.currentTarget.querySelector('summary')?.scrollIntoView?.({ block: 'start' });
        }}>
          <summary>高级采样参数</summary>
          <p>仅适用于兼容OpenAI的接口，模型不支持的参数会被忽略。</p>
          <div className="world-terminal__config-grid">
            {SAMPLING_CONTROLS.map(({ key: field, label, min, max, step, hint }) => (
              <label key={field}>{label}
                <input type="number" min={min} max={max} step={step === 1 ? 1 : 'any'} aria-label={label}
                  value={configDraft[field]} onChange={e => setConfigDraft({ ...configDraft, [field]: e.target.value })} placeholder="自动" />
                <small>{min} – {max}{hint ? ' · ' + hint : ''}</small>
              </label>
            ))}
          </div>
        </details>
      </div>
      <div className="world-terminal__config-actions">
        <button type="button" onClick={clearConfig}>恢复默认</button>
        <button type="submit">保存设置</button>
      </div>
    </form>}
  </dialog>;
  return <>
    <button ref={trigger} type="button" className={`terminal-trigger ${mobile ? 'terminal-trigger--mobile' : ''}`} onClick={() => setOpen(true)} aria-label="打开世界终端对话入口，询问世界终端" aria-haspopup="dialog">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true"><path d="m3 5 7 7-7 7M12 19h9"/></svg>
      <span className="terminal-trigger__label">世界终端</span>
    </button>
    {typeof document !== 'undefined' && modal && createPortal(modal, document.body)}
  </>;
}
