import type { ReactNode } from 'react';
import type { CitedSource } from '../terminal-sources';

const safeUrl = (value: string) => {
  try {
    const url = new URL(value, window.location.origin);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
};
const normalizeChinesePunctuation = (value: string) => value
  .replace(/(?<=[\u3400-\u9fff])\s*:\s*(?=[\u3400-\u9fff])/g, '：')
  .replace(/(?<=[\u3400-\u9fff])\s*,\s*(?=[\u3400-\u9fff])/g, '，')
  .replace(/(?<=[\u3400-\u9fff])\s*;\s*(?=[\u3400-\u9fff])/g, '；')
  .replace(/(?<=[\u3400-\u9fff])\s*\?\s*(?=[\u3400-\u9fff])/g, '？')
  .replace(/(?<=[\u3400-\u9fff])\s*!\s*(?=[\u3400-\u9fff])/g, '！')
  .replace(/(?<=[\u3400-\u9fff])\s*\(\s*(?=[\u3400-\u9fff])/g, '（')
  .replace(/(?<=[\u3400-\u9fff])\s*\)\s*(?=[\u3400-\u9fff])/g, '）');
const citationPattern = '(?:［\\d{1,3}］|\\[\\d{1,3}\\])';

function formatInline(text: string, references: CitedSource[]): ReactNode[] {
  const token = new RegExp(`(\\*\\*${citationPattern}\\*\\*|__${citationPattern}__|\\*${citationPattern}\\*|${citationPattern}(?!\\()|\\*\\*[^*]+\\*\\*|__[^_]+__|\`[^\`]+\`|\\[[^\\]]+\\]\\([^\\s)]+\\)|~~[^~]+~~|==[^=]+==|\\*[^*]+\\*|_[^_]+_)`, 'g');
  const nodes: ReactNode[] = [];
  let last = 0, index = 0, match: RegExpExecArray | null;
  while ((match = token.exec(text))) {
    if (match.index > last) nodes.push(normalizeChinesePunctuation(text.slice(last, match.index)));
    const value = match[0], key = `inline-${index++}`;
    if (/^(?:\*\*|__|\*)?(?:［\d{1,3}］|\[\d{1,3}\])(?:\*\*|__|\*)?$/.test(value)) {
      const number = value.replace(/[^\d]/g, '');
      const source = references.find(item => item.numbers.includes(Number(number)));
      const label = `参考资料 ${number}`;
      nodes.push(source
        ? <sup className="chat-markdown__citation" key={key}><a href={source.url} target="_blank" rel="noopener noreferrer" aria-label={label} title={source.title}>［{number}］</a></sup>
        : <sup className="chat-markdown__citation" key={key} aria-label={label}>［{number}］</sup>);
    } else if (value.startsWith('**') || value.startsWith('__')) nodes.push(<strong key={key}>{formatInline(value.slice(2, -2), references)}</strong>);
    else if (value.startsWith('~~')) nodes.push(<del key={key}>{normalizeChinesePunctuation(value.slice(2, -2))}</del>);
    else if (value.startsWith('==')) nodes.push(<mark key={key}>{normalizeChinesePunctuation(value.slice(2, -2))}</mark>);
    else if (value.startsWith('`')) nodes.push(<code key={key}>{value.slice(1, -1)}</code>);
    else if (value.startsWith('[')) {
      const link = value.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/);
      const href = link && safeUrl(link[2]);
      nodes.push(href ? <a key={key} href={href} target="_blank" rel="noopener noreferrer">{normalizeChinesePunctuation(link[1])}</a> : normalizeChinesePunctuation(link?.[1] || value));
    } else if (value.startsWith('*') || value.startsWith('_')) nodes.push(<em key={key}>{formatInline(value.slice(1, -1), references)}</em>);
    last = match.index + value.length;
  }
  if (last < text.length) nodes.push(normalizeChinesePunctuation(text.slice(last)));
  return nodes;
}

function table(lines: string[], key: string, inline: (text: string) => ReactNode[]) {
  const rows = lines.map(line => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim()));
  const head = rows[0], body = rows.slice(2);
  return <div className="chat-markdown__table-wrap" key={key}><table><thead><tr>{head.map((cell, i) => <th key={i}>{inline(cell)}</th>)}</tr></thead><tbody>{body.map((row, i) => <tr key={i}>{head.map((_, j) => <td key={j}>{inline(row[j] || '')}</td>)}</tr>)}</tbody></table></div>;
}

const isAsciiFrame = (line: string) => /^\s*\*#{5,}\*?\s*$/.test(line);

export default function ChatMarkdown({ content, references = [] }: { content: string; references?: CitedSource[] }) {
  const inline = (text: string) => formatInline(text, references);
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [], paragraph: string[] = [], list: string[] = [];
  let blockIndex = 0, fence = '', code: string[] = [], note: { tone: string; lines: string[] } | null = null;
  const flushParagraph = () => { if (paragraph.length) { blocks.push(<p key={`p-${blockIndex++}`}>{paragraph.flatMap((line, i) => i ? [<br key={`br-${i}`} />, ...inline(line)] : inline(line))}</p>); paragraph.length = 0; } };
  let listStart: number | undefined;
  const flushList = () => {
    if (!list.length) return;
    const items = list.map((item, i) => <li key={i}>{inline(item)}</li>);
    blocks.push(listStart === undefined
      ? <ul key={blockIndex++}>{items}</ul>
      : <ol key={blockIndex++} start={listStart}>{items}</ol>);
    list.length = 0;
    listStart = undefined;
  };
  const flushCode = () => { if (code.length) { blocks.push(<pre key={`code-${blockIndex++}`}><code>{code.join('\n')}</code></pre>); code = []; } };
  const flushNote = () => { if (note) { blocks.push(<aside className={`chat-markdown__note chat-markdown__note--${note.tone}`} key={`note-${blockIndex++}`}><span>{note.tone}</span><div>{<ChatMarkdown content={note.lines.join('\n')} references={references} />}</div></aside>); note = null; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) { if (line.trim().startsWith(fence)) { flushCode(); fence = ''; } else code.push(line); continue; }
    if (note) { if (/^%endnote%\s*$/i.test(line.trim())) flushNote(); else note.lines.push(line); continue; }
    const noteStart = line.trim().match(/^%note\s+([a-z0-9_-]+)%\s*(.*)$/i);
    if (noteStart) { flushParagraph(); flushList(); note = { tone: noteStart[1].toLowerCase(), lines: noteStart[2] ? [noteStart[2]] : [] }; continue; }
    const fenceStart = line.trim().match(/^(`{3,}|~{3,})\s*\w*$/);
    if (fenceStart) { flushParagraph(); flushList(); fence = fenceStart[1]; continue; }
    if (isAsciiFrame(line)) {
      flushParagraph(); flushList();
      const art = [line];
      while (i + 1 < lines.length && art.length < 12) {
        art.push(lines[++i]);
        if (isAsciiFrame(art.at(-1)!)) break;
      }
      blocks.push(<pre className="chat-markdown__ascii" key={`ascii-${blockIndex++}`}><code>{art.join('\n')}</code></pre>);
      continue;
    }
    const heading = line.match(/^\s*(#{1,4})\s+(.+?)\s*#*$/);
    if (heading) { flushParagraph(); flushList(); const Tag = `h${heading[1].length}` as keyof JSX.IntrinsicElements; blocks.push(<Tag key={`h-${blockIndex++}`}>{inline(heading[2])}</Tag>); continue; }
    const item = line.match(/^\s*(?:(\d+)[.)]|[-*+])\s+(.+)$/);
    if (item) {
      flushParagraph();
      const ordered = item[1] !== undefined;
      if (list.length && ordered !== (listStart !== undefined)) flushList();
      if (!list.length && ordered) listStart = Number(item[1]);
      list.push(item[2]); continue;
    }
    if (/^\s*>/.test(line)) { flushParagraph(); flushList(); blocks.push(<blockquote key={`q-${blockIndex++}`}>{inline(line.replace(/^\s*>\s?/, ''))}</blockquote>); continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1] || '')) {
      flushParagraph(); flushList(); const rows = [line, lines[++i]]; while (/^\s*\|.*\|\s*$/.test(lines[i + 1] || '') && !/^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) rows.push(lines[++i]); blocks.push(table(rows, `table-${blockIndex++}`, inline)); continue;
    }
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    paragraph.push(line);
  }
  flushParagraph(); flushList(); flushCode(); flushNote();
  return <div className="chat-markdown">{blocks}</div>;
}
