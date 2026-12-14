import { CHAT_LIMITS, normalizeChatText } from '../../lib/chat-messages';

type Turn = { role: 'user' | 'assistant'; content: string; complete?: boolean };
type RequestMessage = Pick<Turn, 'role' | 'content'>;

function excerpt(text: string, limit: number) {
  if (text.length <= limit) return text;
  const marker = '\n[…节选…]\n';
  const head = Math.ceil((limit - marker.length) / 2);
  const tail = limit - marker.length - head;
  return text.slice(0, head).replace(/[\uD800-\uDBFF]$/, '') + marker
    + text.slice(-tail).replace(/^[\uDC00-\uDFFF]/, '');
}

/** Build the wire history from the most recent complete pairs, leaving the display intact. */
export function requestHistory(turns: Turn[], draft: string, limit: number): RequestMessage[] {
  const question = normalizeChatText(draft);
  const history: RequestMessage[] = [{ role: 'user', content: question }];
  let remaining = limit - question.length;
  for (let i = turns.length - 1; i >= 1 && history.length + 2 <= CHAT_LIMITS.messages; i -= 2) {
    const answer = turns[i];
    const user = turns[i - 1];
    if (answer.role !== 'assistant' || !answer.complete || user.role !== 'user') continue;
    const prompt = normalizeChatText(user.content);
    const reply = normalizeChatText(answer.content);
    const available = Math.min(CHAT_LIMITS.assistant, remaining - prompt.length);
    if (!reply) continue;
    if (available < Math.min(48, reply.length)) break;
    const content = excerpt(reply, available);
    history.unshift({ role: 'user', content: prompt }, { role: 'assistant', content });
    remaining -= prompt.length + content.length;
  }
  return history;
}
