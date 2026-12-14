import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import WorldTerminal from './WorldTerminal';

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
it('网站来源选择与内容分类独立，发送到服务端', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: '测试结束' }) });
  vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.click(screen.getByRole('combobox', { name: '网站来源' }));
  fireEvent.click(screen.getByRole('option', { name: /WORLD/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '输入你的问题' }), { target: { value: '有哪些文章？' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ site: 'world', category: 'all' });
});
it('手机打开时不主动聚焦输入框，Enter 保留换行', () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal mobile />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  const editor = screen.getByRole('textbox', { name: '输入你的问题' });
  expect(editor).not.toHaveFocus();
  fireEvent.change(editor, { target: { value: '测试问题' } });
  fireEvent.keyDown(editor, { key: 'Enter' });
  expect(fetcher).not.toHaveBeenCalled();
});
it('Escape 先关闭模型设置并恢复焦点，保留对话窗口', () => {
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.click(screen.getByRole('button', { name: '模型设置' }));
  fireEvent.keyDown(screen.getByLabelText('API Key'), { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: '模型设置' })).not.toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('button', { name: '模型设置' })).toHaveFocus();
});
it('访客 API Key 只保留在当前页面内存，不写入本地存储', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: '测试结束' }) });
  vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.click(screen.getByRole('button', { name: '模型设置' }));
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'visitor-secret' } });
  fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: 'deepseek-reasoner' } });
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }));
  expect(JSON.parse(localStorage.getItem('sch-nie:llm-config') || '{}').apiKey).toBe('');
  fireEvent.change(screen.getByRole('textbox', { name: '输入你的问题' }), { target: { value: '测试问题' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  expect(JSON.parse(fetcher.mock.calls[0][1].body).apiKey).toBe('visitor-secret');
});
it('手机键盘缩小可视区域时对话框同步高度并进入紧凑布局', () => {
  const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
  vi.stubGlobal('visualViewport', viewport);
  render(<WorldTerminal mobile />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  const modal = screen.getByRole('dialog');
  viewport.height = 380;
  viewport.offsetTop = 12;
  viewport.dispatchEvent(new Event('resize'));
  expect(modal.style.getPropertyValue('--terminal-height')).toBe('380px');
  expect(modal.style.getPropertyValue('--terminal-top')).toBe('12px');
  expect(modal).toHaveAttribute('data-compact', 'true');
  viewport.height = 844;
  viewport.dispatchEvent(new Event('resize'));
  expect(modal).not.toHaveAttribute('data-compact');
});
it('打开终端只显示必要控件，不发起模型请求，关闭后恢复入口', () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.queryByLabelText('内容分类')).not.toBeInTheDocument();
  expect(screen.getAllByRole('combobox')).toHaveLength(2);
  expect(screen.queryByText('AI 状态')).not.toBeInTheDocument();
  expect(screen.getByRole('meter', { name: '上下文占用' })).toHaveAttribute('aria-valuenow', '0');
  expect(screen.queryByText('来源')).not.toBeInTheDocument();
  expect(screen.queryByText('ARK 与 WORLD 共用世界档案，AI 按 BLOG / WORLD / ZERO 三类资料分区检索。')).not.toBeInTheDocument();
  expect(screen.queryByRole('meter', { name: '回答可信度' })).not.toBeInTheDocument();
  expect(screen.queryByRole('meter', { name: '好感度' })).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('就绪');
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '关闭世界终端' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('仅主动发送时请求 API，展示错误且可以重试', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: '终端今日服务预算已用完' }) });
  vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '输入你的问题' }), { target: { value: '终末阵列是什么？' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('终端今日服务预算已用完'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  const payload = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(payload.messages[0].role).toBe('user');
  expect(payload.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  expect(screen.getByRole('button', { name: '重试上次问题' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '修改临时昵称' }));
  fireEvent.change(screen.getByRole('textbox', { name: '临时昵称' }), { target: { value: '档案访客' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(screen.getByRole('button', { name: '修改临时昵称' })).toHaveTextContent('YOU / 档案访客');
});
it('读取模型状态控制行并隐藏控制语法，仅保留引用过的资料', async () => {
  const body = new Response([
    'event: sources\ndata: [{"number":1,"title":"终末阵列","section":"规则","category":"world","url":"https://world.sch-nie.com/articles/end","urlKind":"article"},{"number":2,"title":"终末阵列","section":"规则 / 延伸","category":"world","url":"https://world.sch-nie.com/articles/end","urlKind":"article"}]\n\n',
    'data: {"choices":[{"delta":{"content":"已核对。［1］\\n%status trust=88 affinity=76 mood=focused label=证据清晰%"}}]}\n\n',
    'data: [DONE]\n\n',
  ].join('')).body;
  const fetcher = vi.fn().mockResolvedValue({ ok: true, body });
  vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '输入你的问题' }), { target: { value: '核心设定是什么？' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await waitFor(() => expect(screen.getByText('参考资料 · 1')).toBeInTheDocument());
  expect(screen.getByRole('meter', { name: '回答可信度' })).toHaveAttribute('aria-valuenow', '88');
  expect(screen.getByRole('meter', { name: '好感度' })).toHaveAttribute('aria-valuenow', '76');
  expect(screen.getByText('已核对。')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '参考资料 1' })).toHaveAttribute('href', 'https://world.sch-nie.com/articles/end');
  fireEvent.click(screen.getByText('参考资料 · 1'));
  fireEvent.click(screen.getByRole('button', { name: '追问《终末阵列》' }));
  expect(screen.getByRole('textbox', { name: '输入你的问题' })).toHaveValue('请结合《终末阵列》的“规则”说明：');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole('link', { name: /阅读《终末阵列》/ })).toHaveLength(1);
  expect(screen.getByRole('link', { name: /阅读《终末阵列》/ })).toHaveAttribute('href', 'https://world.sch-nie.com/articles/end');
  expect(screen.queryByText(/%status trust/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '新对话' }));
  expect(screen.getByRole('textbox', { name: '输入你的问题' })).toHaveValue('');
  expect(screen.queryByRole('meter', { name: '回答可信度' })).not.toBeInTheDocument();
  expect(screen.queryByRole('meter', { name: '好感度' })).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('就绪');
});
it('上下文指示随输入更新，缺少模型评分时不伪造数值', () => {
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '输入你的问题' }), { target: { value: '字'.repeat(600) } });
  expect(screen.getByRole('meter', { name: '上下文占用' })).toHaveAttribute('aria-valuenow', '10');
  expect(screen.queryByRole('meter', { name: '回答可信度' })).not.toBeInTheDocument();
  expect(screen.queryByRole('meter', { name: '好感度' })).not.toBeInTheDocument();
});
it('仅提及来源但未标注角标时不显示推荐卡片', async () => {
  const body = new Response([
    'event: sources\ndata: [{"number":1,"title":"终末阵列","section":"规则","category":"world","url":"https://world.sch-nie.com/articles/end","urlKind":"article"}]\n\n',
    'data: {"choices":[{"delta":{"content":"终末阵列是一套设定。\\n%status trust=80 affinity=70 mood=calm label=已核对 sources=show%"}}]}\n\n',
    'data: [DONE]\n\n',
  ].join('')).body;
  const fetcher = vi.fn().mockResolvedValue({ ok: true, body });
  vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '输入你的问题' }), { target: { value: '终末阵列是什么？' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await waitFor(() => expect(screen.getByText('终末阵列是一套设定。')).toBeInTheDocument());
  expect(screen.queryByRole('link', { name: /阅读《/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/参考资料 ·/)).not.toBeInTheDocument();
});
it('切换交流模式会同步更新简介、推荐入口和输入提示', () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.click(screen.getByRole('combobox', { name: '交流模式' }));
  fireEvent.click(screen.getByRole('option', { name: /资料考据/ }));
  expect(screen.getByRole('heading', { name: '世界终端' })).toBeInTheDocument();
  expect(screen.getByText('原文考据')).toBeInTheDocument();
  expect(screen.getByPlaceholderText('输入要核对的说法')).toBeInTheDocument();
  const cards = screen.getAllByRole('button').filter(b => b.className.includes('suggestion-card'));
  expect(cards.length).toBe(3);
  fireEvent.click(screen.getByRole('combobox', { name: '网站来源' }));
  fireEvent.click(screen.getByRole('option', { name: /BLOG/ }));
  const blogCards = screen.getAllByRole('button').filter(b => b.className.includes('suggestion-card'));
  expect(blogCards).toHaveLength(3);
  expect(blogCards.every(b => b.title.includes('原文依据') && !b.textContent?.includes('原文依据'))).toBe(true);
  fireEvent.click(blogCards[0]);
  expect(screen.getByRole('textbox', { name: '输入你的问题' })).toHaveValue(blogCards[0].title);
  expect(fetcher).not.toHaveBeenCalled();
  expect(blogCards.every(b => !b.textContent?.includes('核心设定'))).toBe(true);
});

it.each(['', ' sources=none'])('四条候选中只显示正文引用的第三条，遵守来源关闭控制：%s', async control => {
  const sources = Array.from({ length: 4 }, (_, i) => ({ number: i + 1, title: `测试资料${i + 1}`, section: '正文', category: 'world', url: `https://world.sch-nie.com/posts/${i + 1}`, urlKind: 'article' }));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body: new Response(
    `event: sources\ndata: ${JSON.stringify(sources)}\n\ndata: ${JSON.stringify({ choices: [{ delta: { content: `有依据的结论。［3］\n%status trust=80 label=已核对${control}%` } }] })}\n\ndata: [DONE]\n\n`
  ).body }));
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '输入你的问题' }), { target: { value: '测试引用' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '发送问题' })).toBeInTheDocument());
  if (control) expect(screen.queryByText(/参考资料 ·/)).not.toBeInTheDocument();
  else {
    expect(screen.getByText('参考资料 · 1')).toBeInTheDocument();
    fireEvent.click(screen.getByText('参考资料 · 1'));
    expect(screen.getByRole('link', { name: /测试资料3/ })).toHaveAttribute('href', sources[2].url);
    expect(screen.queryByRole('link', { name: /测试资料1|测试资料2|测试资料4/ })).not.toBeInTheDocument();
  }
});
it('连接中断后保留已生成内容的真实引用，仍标记为未完成', async () => {
  const source = { number: 1, title: '已用原文', section: '正文', category: 'world', url: 'https://world.sch-nie.com/posts/1', urlKind: 'article' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body: new Response(
    `event: sources\ndata: ${JSON.stringify([source])}\n\ndata: ${JSON.stringify({ choices: [{ delta: { content: '已生成的内容。［1］' } }] })}\n\nevent: error\ndata: {"error":"连接中断","phase":"读取模型流","code":"CHAT_STREAM_FAILED","requestId":"test-id"}\n\n`
  ).body }));
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '输入你的问题' }), { target: { value: '测试中断' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('连接中断'));
  expect(screen.getByRole('alert')).toHaveTextContent('读取模型流 · CHAT_STREAM_FAILED · 请求 test-id');
  expect(screen.getByText('世界终端 · 未完成')).toBeInTheDocument();
  expect(screen.getByText('参考资料 · 1')).toBeInTheDocument();
});

it('长回答保留在屏幕上，下一轮发送服务端能接受的历史', async () => {
  const content = '前'.repeat(4500) + '结尾';
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, body: new Response(
    'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n'
  ).body }).mockResolvedValueOnce({ ok: false, json: async () => ({ error: '测试结束' }) });
  vi.stubGlobal('fetch', fetcher);
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  const editor = screen.getByRole('textbox', { name: '输入你的问题' });
  fireEvent.change(editor, { target: { value: '解释世界模型' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await screen.findByText(content);
  fireEvent.change(editor, { target: { value: '再举个例子' } });
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
  await screen.findByRole('alert');
  const history = JSON.parse(fetcher.mock.calls[1][1].body).messages;
  expect(history).toHaveLength(3);
  expect(history[1].content.length).toBeLessThanOrEqual(4000);
  expect(history[1].content).toMatch(/^前.*结尾$/s);
  expect(screen.getByText(content)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('combobox', { name: '交流模式' }));
  fireEvent.click(screen.getByRole('option', { name: /资料考据/ }));
  expect(screen.getByText(content)).toBeInTheDocument();
});

it('退出设置丢弃未保存的参数，聊天草稿仍保留', () => {
  render(<WorldTerminal mobile />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  const editor = screen.getByRole('textbox', { name: '输入你的问题' });
  fireEvent.change(editor, { target: { value: '原来的问题' } });
  const trigger = screen.getByRole('button', { name: '模型设置' });
  fireEvent.click(trigger);
  expect(editor).not.toBeVisible();
  fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: 'draft-model' } });
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }));
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByLabelText('API Key')).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: '关闭模型设置' }));
  expect(trigger).toHaveFocus();
  expect(editor).toHaveValue('原来的问题');
  expect(localStorage.getItem('sch-nie:llm-config')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByLabelText('模型名称')).toHaveValue('');
});
it('每次打开设置都遮住密钥，恢复默认清除模型偏好', () => {
  render(<WorldTerminal />);
  fireEvent.click(screen.getByRole('button', { name: /打开世界终端/ }));
  const trigger = screen.getByRole('button', { name: '模型设置' });
  fireEvent.click(trigger);
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'test-key' } });
  fireEvent.click(screen.getByRole('button', { name: '显示密钥' }));
  expect(screen.getByLabelText('API Key')).toHaveAttribute('type', 'text');
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }));
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  expect(screen.getByLabelText('API Key')).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
  expect(localStorage.getItem('sch-nie:llm-config')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByLabelText('API Key')).toHaveValue('');
});
