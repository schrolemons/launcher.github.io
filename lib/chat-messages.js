export const CHAT_LIMITS = Object.freeze({
  input: 1200, assistant: 4000, history: 6000, messages: 9,
  output: 1200, bodyBytes: 24000, contextMin: 1200, contextMax: 16000,
});

/** @param {string} text */
export function normalizeChatText(text) {
  return text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
}
