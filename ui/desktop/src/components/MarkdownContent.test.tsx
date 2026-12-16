import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, type RenderOptions } from '@testing-library/react';
import { screen, waitFor } from '@testing-library/dom';
import MarkdownContent from './MarkdownContent';
import { AnswerFiles } from './remarkDeliveredFileLinks';
import { IntlTestWrapper } from '../i18n/test-utils';

const renderWithIntl = (ui: React.ReactElement, options?: RenderOptions) =>
  render(ui, { wrapper: IntlTestWrapper, ...options });

// Mock the icons to avoid import issues
vi.mock('./icons', () => ({
  Check: () => <div data-testid="check-icon">✓</div>,
  Copy: () => <div data-testid="copy-icon">📋</div>,
}));

describe('MarkdownContent', () => {
  it('keeps external app links pending until confirmed, including after reopening', async () => {
    const previous = window.electron;
    const openExternal = vi.fn();
    window.electron = { ...previous, openExternal };
    try {
      const content = '[First](demo-app://first) [Second](demo-app://second)';
      const { rerender } = renderWithIntl(<MarkdownContent content={content} />);
      fireEvent.click(screen.getByRole('link', { name: 'First' }));
      expect(screen.getByRole('dialog')).toHaveTextContent('demo-app://first');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      fireEvent.click(screen.getByRole('link', { name: 'Second' }));
      rerender(<MarkdownContent content={content + ' more'} />);
      expect(screen.getByRole('dialog')).toHaveTextContent('demo-app://second');
      expect(openExternal).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(openExternal).toHaveBeenCalledExactlyOnceWith('demo-app://second');
    } finally {
      window.electron = previous;
    }
  });

  it('shows standalone documents as cards with preview and open-with actions, leaving prose and web links inline', () => {
    const received = vi.fn();
    window.addEventListener('codebuddy:open-workspace-file', received);
    try {
      const { container } = renderWithIntl(<MarkdownContent sessionId="cards" content={'[销售报表.xlsx](<D:/工作 区/销售报表.xlsx>)\n\n[说明.md](./说明.md)\n\nRead [inline.txt](inline.txt) here.\n\n[web](https://example.com/file.xlsx)\n\n[line](src.ts:12)'} />);
      expect(container.querySelectorAll('.delivered-file-card')).toHaveLength(2);
      fireEvent.click(screen.getByRole('link', { name: '销售报表.xlsx' }));
      expect(received.mock.calls[0][0].detail).toMatchObject({ sessionId: 'cards', filePath: 'D:/工作 区/销售报表.xlsx' });
      fireEvent.click(screen.getAllByRole('button', { name: /Open with/ })[0]);
      expect(received.mock.calls[1][0].detail).toMatchObject({ sessionId: 'cards', filePath: 'D:/工作 区/销售报表.xlsx', action: 'file-menu' });
      expect(screen.getByRole('link', { name: 'web' }).closest('.delivered-file-card')).toBeNull();
      expect(screen.getByRole('link', { name: 'inline.txt' }).closest('.delivered-file-card')).toBeNull();
    } finally { window.removeEventListener('codebuddy:open-workspace-file', received); }
  });
  it('opens a mislabelled Windows report as a workspace file and keeps web links and quoted examples intact', () => {
    const received = vi.fn();
    const old = String.raw`[v1/report.md]<https://D:\repo\.local\v1\report.md>`;
    window.addEventListener('codebuddy:open-workspace-file', received);
    try {
      const view = renderWithIntl(<MarkdownContent sessionId="qa" content={[
        old, String.raw`[月结报告]<https://D:\工作 区\.local\报告.md>`, '[site](https://d.example/report.md)', '`' + old + '`',
      ].join('\n\n')} />);
      fireEvent.click(screen.getByRole('link', { name: 'v1/report.md' }));
      fireEvent.click(screen.getByRole('link', { name: '月结报告' }));
      expect(received.mock.calls.map(([e]) => e.detail.filePath)).toEqual(['D:/repo/.local/v1/report.md','D:/工作 区/.local/报告.md']);
      expect(screen.getByRole('link', { name: 'site' })).toHaveAttribute('href','https://d.example/report.md');
      expect(view.container.querySelector('code')?.textContent).toBe(old);
    } finally { window.removeEventListener('codebuddy:open-workspace-file', received); }
  });
  it('repairs historical file delivery from a matching turn receipt and preserves quoted examples', () => {
    const path = '/work/验收 笔记.txt';
    const file = { path, key: path, changes: [], added: 1, removed: 0, hasUnavailableDiff: false };
    const old = '[验收 笔记.txt](<absolute file path>' + path + ')';
    const { container } = renderWithIntl(
      <AnswerFiles.Provider value={[file]}>
        <MarkdownContent sessionId="office" content={old + '\n\n`' + old + '`'} />
      </AnswerFiles.Provider>
    );
    expect(decodeURIComponent(screen.getByRole('link', { name: '验收 笔记.txt' }).getAttribute('href')!)).toBe(path);
    expect(container.querySelector('code')?.textContent).toBe(old);
  });
  it('wraps long fenced code lines without a horizontal scroll container', () => {
    const text = 'long_identifier_'.repeat(30);
    const { container } = renderWithIntl(<MarkdownContent content={'```markdown\n' + text + '\n```'} />);
    const code = container.querySelector('code');
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' });
    expect(container.querySelector('.overflow-x-auto')).toBeNull();
    expect(code).toHaveTextContent(text);
  });
  it('opens qualified inline-code paths through the file panel without guessing basenames or converting commands', () => {
    const received = vi.fn();
    window.addEventListener('codebuddy:open-workspace-file', received);
    try {
      const view = renderWithIntl(
        <MarkdownContent
          sessionId="file-links"
          content={
            '`bench30/outputs/T01/aggregates.json` · `C:\\work dir\\中文.md:12` · `run.py`\n\n```sh\npython bench30/run.py\n```\n\n`python bench30/run.py`'
          }
        />
      );
      const links = view.container.querySelectorAll('a');
      expect(links).toHaveLength(2);
      fireEvent.click(links[0]);
      expect(received.mock.calls[0][0].detail).toMatchObject({
        sessionId: 'file-links',
        filePath: 'bench30/outputs/T01/aggregates.json',
      });
      fireEvent.click(links[1]);
      expect(received.mock.calls[1][0].detail).toMatchObject({
        filePath: 'C:/work dir/中文.md',
        line: 12,
      });
      expect(view.container.querySelector('pre')).toHaveTextContent('python bench30/run.py');
    } finally {
      window.removeEventListener('codebuddy:open-workspace-file', received);
    }
  });
  it.each([
    ['indented code', '    const value = 1;\n    console.log(value);'],
    ['nested list', '- parent\n  - child\n\n    continued child\n- sibling'],
    ['quotation', '> quoted\n>\n> - nested item'],
    ['setext heading', 'Heading\n-------'],
    ['math', '$$\nx^2 + y^2\n$$'],
    ['footnote', 'A claim[^note].\n\n[^note]: supporting text'],
  ])('preserves %s while appending and after settling', (_name, block) => {
    const prefix = 'First paragraph.\n\nSecond paragraph.\n\n';
    const view = renderWithIntl(<MarkdownContent animateIncoming content={prefix + block} />);
    const content = prefix + block + '\n\nAnother paragraph.\n\nLast paragraph.';
    view.rerender(<MarkdownContent animateIncoming content={content} />);
    const text = view.container.textContent;
    const structure = (container: HTMLElement) =>
      ['h2', 'li', 'blockquote', 'pre', 'code', '.katex', 'sup', 'a'].map(
        (selector) => container.querySelectorAll(selector).length
      );
    const tags = structure(view.container);
    view.rerender(<MarkdownContent content={content} />);
    expect(view.container.textContent).toBe(text);
    expect(structure(view.container)).toEqual(tags);
  });

  it('retains stable paragraphs while a table tail grows and resolves late references', () => {
    const prefix = 'Stable **first** paragraph.\n\nSecond paragraph.\n\n';
    const { container, rerender } = renderWithIntl(
      <MarkdownContent
        animateIncoming
        content={prefix + '| Name | Value |\n| --- | --- |\n| a | 1 |'}
      />
    );
    const first = container.querySelector('p');
    rerender(
      <MarkdownContent
        animateIncoming
        content={prefix + '| Name | Value |\n| --- | --- |\n| a | 1 |\n| b | 2 |'}
      />
    );
    expect(container.querySelector('p')).toBe(first);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    const refs =
      'Read [reference][target].\n\nSecond.\n\nThird.\n\n[target]: https://example.com/docs';
    rerender(<MarkdownContent animateIncoming content={refs} />);
    expect(screen.getByRole('link', { name: 'reference' })).toHaveAttribute(
      'href',
      'https://example.com/docs'
    );
    rerender(<MarkdownContent animateIncoming content={'Replacement **only**.'} />);
    expect(container).not.toHaveTextContent('Stable');
    expect(container.querySelector('strong')).toHaveTextContent('only');
  });

  it('keeps long live and historical code complete without blocking on highlighting', () => {
    const code = 'const answer = 42;\n'.repeat(600);
    const { container, rerender } = renderWithIntl(
      <MarkdownContent animateIncoming content={'```js\n' + code} />
    );
    expect(container.querySelector('code')?.textContent?.trim()).toBe(code.trim());
    expect(container.querySelector('code span')).toBeNull();
    rerender(<MarkdownContent content={'```js\n' + code + '```'} />);
    expect(container.querySelector('code')?.textContent?.trim()).toBe(code.trim());
    expect(container.querySelector('code span')).toBeNull();
  });
  it('shows all streaming code without syntax spans and keeps large history inexpensive', () => {
    const code = 'const enemy = { x: 1 };\n'.repeat(450);
    const content = `\`\`\`javascript\n${code}\`\`\``;
    const { container, rerender } = renderWithIntl(
      <MarkdownContent content={content} animateIncoming />
    );
    expect(container.querySelector('[data-plain-code] code')?.textContent).toBe(code.trimEnd());
    expect(container.querySelectorAll('.token')).toHaveLength(0);
    rerender(<MarkdownContent content={content} animateIncoming={false} />);
    expect(container.querySelector('[data-plain-code] code')?.textContent).toBe(code.trimEnd());
    rerender(<MarkdownContent content={'```javascript\nconst done = true;\n```'} />);
    expect(container.querySelector('[data-plain-code]')).toBeNull();
    expect(container).toHaveTextContent('const done = true;');
  });
  it('keeps numeric tilde ranges intact while retaining explicit double-tilde deletion', () => {
    const { container } = renderWithIntl(
      <MarkdownContent
        content={'宇航员上太空 40%~80% 前几天会吐，2~3 天后适应。\n\n~~明确删除~~'}
      />
    );
    expect(container).toHaveTextContent('40%~80% 前几天会吐，2~3 天后适应。');
    expect(container.querySelectorAll('del')).toHaveLength(1);
    expect(container.querySelector('del')).toHaveTextContent('明确删除');
  });
  it('keeps existing links and animated words mounted while streaming text grows', () => {
    const content = '开头 **加粗重点** 与 [参考文档](https://example.com/docs)，hello world。';
    const { container, rerender } = renderWithIntl(
      <MarkdownContent content={content} animateIncoming />
    );
    const link = screen.getByRole('link', { name: '参考文档' });
    const word = link.querySelector('.codepro-incoming-word');
    const strong = container.querySelector('strong');
    expect(word).not.toBeNull();

    rerender(<MarkdownContent content={`${content} 后续文字继续到达。`} animateIncoming />);

    expect(screen.getByRole('link', { name: '参考文档' })).toBe(link);
    expect(link.querySelector('.codepro-incoming-word')).toBe(word);
    expect(container.querySelector('strong')).toBe(strong);
    expect(container).toHaveTextContent('hello world。 后续文字继续到达。');
  });

  it('removes word wrappers after a long streamed answer settles without changing its Markdown', () => {
    const content = Array.from(
      { length: 120 },
      (_, index) =>
        `- 第 ${index + 1} 项：**加粗重点 ${index + 1}**，English review complete! [参考文档 ${index + 1}](https://example.com/docs/${index + 1})。`
    ).join('\n');
    const { container, rerender } = renderWithIntl(
      <MarkdownContent content={content} animateIncoming />
    );
    const streamedText = container.textContent;
    expect(container.querySelectorAll('.codepro-incoming-word').length).toBeGreaterThan(120);
    expect(container.querySelectorAll('li')).toHaveLength(120);

    rerender(<MarkdownContent content={content} animateIncoming={false} />);

    expect(container.querySelectorAll('.codepro-incoming-word')).toHaveLength(0);
    expect(container.querySelector('.codepro-incoming-text')).toBeNull();
    expect(container.textContent).toBe(streamedText);
    expect(container.querySelectorAll('li')).toHaveLength(120);
    expect(container.querySelectorAll('strong')).toHaveLength(120);
    expect(container.querySelector('strong')).toHaveTextContent('加粗重点 1');
    expect(screen.getAllByRole('link')).toHaveLength(120);
    expect(screen.getByRole('link', { name: '参考文档 120' })).toHaveAttribute(
      'href',
      'https://example.com/docs/120'
    );
  });

  it('keeps the zero-character first frame empty even when a full packet has arrived', () => {
    const { container } = renderWithIntl(
      <MarkdownContent content={'# 标题\n\n尚未开始显示的完整一段。'} revealAt={0} />
    );
    expect(container.textContent).toBe('');
  });
  it('does not reveal later lines when line-break conversion creates synthetic text nodes', () => {
    const { container } = renderWithIntl(
      <MarkdownContent content={'第一行\n第二行\n第三行'} revealAt={2} />
    );
    expect(container.textContent).toBe('第一');
    expect(container.querySelector('br')).toBeNull();
  });
  it('uses received Markdown structure while revealing only the visible prefix', () => {
    const content =
      '**加粗文字** 和 `some_code`\n\n| 名称 | 内容 |\n| --- | --- |\n| 文件 | 已读取 |';
    const { container, rerender } = renderWithIntl(
      <MarkdownContent content={content} revealAt={4} />
    );
    expect(container.querySelector('strong')?.textContent).toBe('加粗');
    expect(container.textContent).not.toContain('**');
    expect(container.querySelector('table')).toBeNull();
    rerender(
      <IntlTestWrapper>
        <MarkdownContent content={content} revealAt={content.indexOf('内容')} />
      </IntlTestWrapper>
    );
    expect(container.querySelectorAll('th')).toHaveLength(2);
    expect(container.querySelector('tbody')).toBeNull();
    rerender(
      <IntlTestWrapper>
        <MarkdownContent content={content} revealAt={content.length} />
      </IntlTestWrapper>
    );
    expect(container.querySelector('code')?.textContent).toBe('some_code');
    expect(container.textContent).toContain('已读取');
  });

  describe('HTML Security Integration', () => {
    it('renders the trusted CodePro technical evidence block as a native fold', async () => {
      const content = [
        '# CodePro 分析报告',
        '',
        '分析正文。',
        '',
        '<details>',
        '<summary>查看技术证据（读取路径和命令）</summary>',
        '',
        '- 路径：`D:/project/src/main.rs`',
        '- 命令：`rg --files`',
        '',
        '</details>',
      ].join('\n');

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(container.querySelector('details')).toBeInTheDocument();
      });
      expect(screen.getByText('查看运行记录')).toBeInTheDocument();
      expect(screen.queryByText('查看技术证据（读取路径和命令）')).not.toBeInTheDocument();
      expect(container).toHaveTextContent('D:/project/src/main.rs');
      expect(container).toHaveTextContent('rg --files');
      expect(container).not.toHaveTextContent('<details>');
      expect(container).not.toHaveTextContent('</details>');
    });

    it('renders UserReportV1 technical details as a native fold', async () => {
      const content = [
        '# 本次任务结果',
        '',
        '已完成。',
        '',
        '<details>',
        '<summary>技术详情</summary>',
        '',
        '- 验证 diagnostic：Passed（`node tests.js`；退出码：0）',
        '',
        '</details>',
      ].join('\n');

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => expect(container.querySelector('details')).toBeInTheDocument());
      expect(screen.getByText('查看运行记录')).toBeInTheDocument();
      expect(container).toHaveTextContent('node tests.js');
      expect(container).not.toHaveTextContent('<details>');
    });

    it('hides an unfinished CodePro technical evidence block while it is streaming', async () => {
      const content = [
        '# CodePro 分析报告',
        '',
        '分析正文。',
        '',
        '<details>',
        '<summary>查看技术证据（读取路径和命令）</summary>',
        '',
        '- `tree`：确认项目目录结构',
      ].join('\n');

      const { container, rerender } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('正在整理运行记录…')).toBeInTheDocument();
      });
      expect(container).not.toHaveTextContent('<details>');
      expect(container).not.toHaveTextContent('<summary>');
      expect(container).not.toHaveTextContent('</summary>');
      expect(container).not.toHaveTextContent('确认项目目录结构');

      rerender(<MarkdownContent content={`${content}\n\n</details>`} />);

      await waitFor(() => {
        expect(container.querySelector('details')).toBeInTheDocument();
      });
      expect(screen.queryByText('正在整理运行记录…')).not.toBeInTheDocument();
      expect(container).toHaveTextContent('确认项目目录结构');
    });

    it('hides a partially streamed CodePro evidence summary', async () => {
      const content = [
        '# CodePro 测试报告',
        '',
        '正在生成报告。',
        '',
        '<details>',
        '<summary>查看技术证',
      ].join('\n');

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('正在整理运行记录…')).toBeInTheDocument();
      });
      expect(container).not.toHaveTextContent('<details>');
      expect(container).not.toHaveTextContent('<summary>');
    });

    it('hides a partially streamed CodePro details opening tag', async () => {
      const content = ['# CodePro 修复报告', '', '正在生成报告。', '', '<detai'].join('\n');

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('正在整理运行记录…')).toBeInTheDocument();
      });
      expect(container).not.toHaveTextContent('<detai');
    });

    it('does not trust an unfinished details block in ordinary markdown', async () => {
      const content = ['# 普通说明', '', '<details>', '<summary>普通内容'].join('\n');

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      expect(screen.queryByText('正在整理运行记录…')).not.toBeInTheDocument();
      expect(container).toHaveTextContent('<details>');
      expect(container.querySelector('[role="status"]')).not.toBeInTheDocument();
    });

    it('renders safe markdown content normally', async () => {
      const content = `# Test Title

Visit <https://example.com> for more info.

Contact <admin@example.com> for support.

Use \`Array<T>\` for generics.`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('Test Title')).toBeInTheDocument();
        expect(screen.getByText(/Visit/)).toBeInTheDocument();
        expect(screen.getByText(/for more info/)).toBeInTheDocument();
        expect(screen.getByText(/Contact/)).toBeInTheDocument();
        expect(screen.getByText(/for support/)).toBeInTheDocument();
      });

      // Should not create extra code blocks for safe content
      const codeBlocks = screen.queryAllByText(/```html/);
      expect(codeBlocks).toHaveLength(0);
    });

    it('displays dangerous HTML as text without creating executable nodes or code blocks', async () => {
      const content = `# Security Test

This is safe text.

<script>alert('xss')</script>

More safe text.`;

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('Security Test')).toBeInTheDocument();
        expect(screen.getByText('This is safe text.')).toBeInTheDocument();
        expect(screen.getByText('More safe text.')).toBeInTheDocument();
      });

      expect(container.querySelector('script')).toBeNull();
      expect(container.querySelector('pre')).toBeNull();
      expect(container.textContent).toContain("<script>alert('xss')</script>");
    });

    it('handles HTML comments securely', async () => {
      const content = `# Comment Test

<!-- This is a malicious comment -->

Normal text continues.`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('Comment Test')).toBeInTheDocument();
        expect(screen.getByText('Normal text continues.')).toBeInTheDocument();
      });

      // Raw HTML remains visible text, including comments.
      await waitFor(() => {
        expect(screen.getByText(/This is a malicious comment/)).toBeInTheDocument();
      });
    });

    it('preserves existing code blocks', async () => {
      const content = `# Code Block Test

\`\`\`javascript
const html = "<div>This is safe in a code block</div>";
console.log(html);
\`\`\`

<div>This remains literal</div>`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('Code Block Test')).toBeInTheDocument();
      });

      // Should preserve the original JavaScript code block (text may be split)
      await waitFor(() => {
        expect(screen.getByText(/const/)).toBeInTheDocument();
        expect(screen.getAllByText(/html/)).toHaveLength(2); // Variable name and function parameter
      });

      // The div outside the code block remains literal text.
      await waitFor(() => {
        expect(screen.getByText(/This remains literal/)).toBeInTheDocument();
      });
    });

    it('handles mixed safe and unsafe content', async () => {
      const content = `# Mixed Content Test

1. Auto-link: <https://block.dev>
2. Inline code: \`const x = Array<T>();\`
3. Real markup: <input type="text" disabled>
4. Placeholder path: <project-root>/src`;

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('Mixed Content Test')).toBeInTheDocument();
        expect(screen.getByText(/Auto-link/)).toBeInTheDocument();
        expect(screen.getByText(/Inline code/)).toBeInTheDocument();
        expect(screen.getByText(/Real markup/)).toBeInTheDocument();
        expect(screen.getByText(/Placeholder path/)).toBeInTheDocument();
      });

      expect(container.querySelectorAll('li')).toHaveLength(4);
      expect(container.querySelector('pre')).toBeNull();
      // Markup is displayed, without replacing the enclosing list structure.
      await waitFor(() => {
        expect(screen.getByText(/input/)).toBeInTheDocument();
        expect(screen.getByText(/type/)).toBeInTheDocument();
        expect(screen.getByText(/disabled/)).toBeInTheDocument();
      });

      // Should not have actual input elements in the DOM
      const inputElements = document.querySelectorAll('input');
      expect(inputElements).toHaveLength(0);
    });

    it.each([false, true])(
      'preserves HTML in table, list, quote and inline code (streaming=%s)',
      (animateIncoming) => {
        const content = [
          '| Name | Value |',
          '| --- | --- |',
          '| A | <br> |',
          '| B | <span>中文🙂</span> |',
          '',
          '- first <div>x</div>',
          '- second',
          '',
          '> quote <b>literal</b>',
          '',
          '说明 ``<br>`` 完成。',
        ].join('\n');
        const { container } = renderWithIntl(
          <MarkdownContent content={content} animateIncoming={animateIncoming} />
        );
        expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
        expect(container.querySelectorAll('li')).toHaveLength(2);
        expect(container.querySelector('blockquote')).toHaveTextContent('quote <b>literal</b>');
        expect(container.querySelector('tbody tr')).toHaveTextContent('A<br>');
        expect(container.querySelector('li')).toHaveTextContent('first <div>x</div>');
        expect(container.querySelector('code')?.textContent).toBe('<br>');
        expect(container.querySelector('pre')).toBeNull();
        expect(container.querySelectorAll('br, span[onclick], b')).toHaveLength(0);
      }
    );

    it.each([false, true])(
      'leaves repeated raw HTML visible without generating thousands of code controls (streaming=%s)',
      (animateIncoming) => {
        const content = '<br>\n'.repeat(3315);
        const { container } = renderWithIntl(
          <MarkdownContent content={content} animateIncoming={animateIncoming} />
        );
        expect(container.textContent?.trimEnd()).toBe(content.trimEnd());
        expect(container.querySelectorAll('pre, code, br')).toHaveLength(0);
        expect(screen.queryByRole('button', { name: 'Copy code' })).toBeNull();
      }
    );

    it.each([false, true])(
      'keeps raw HTML inert in all rendering paths (streaming=%s)',
      (animateIncoming) => {
        const content = [
          '<script>window.__htmlExecuted = true</script>',
          '<style>body { display:none }</style>',
          '<img src="invalid" onerror="window.__htmlExecuted = true">',
          '<iframe srcdoc="<script>parent.__htmlExecuted = true</script>"></iframe>',
          '<object data="invalid"></object>',
          '<svg onload="window.__htmlExecuted = true"></svg>',
          '<input value="unsafe">',
          '<a href="javascript:alert(1)">unsafe</a>',
        ].join('\n\n');
        const { container, rerender } = renderWithIntl(
          <MarkdownContent content={content} animateIncoming={animateIncoming} />
        );
        const dangerous =
          'script, style, img, iframe, object, svg, input, [onerror], [onload], [onclick]';
        expect(container.querySelector(dangerous)).toBeNull();
        expect(container.querySelector('a')).toBeNull();
        for (const literal of content.split('\n\n'))
          expect(container.textContent).toContain(literal);
        rerender(
          <MarkdownContent
            content={content}
            revealAt={content.length}
            animateIncoming={animateIncoming}
          />
        );
        expect(container.querySelector(dangerous)).toBeNull();
        for (const literal of content.split('\n\n'))
          expect(container.textContent).toContain(literal);
      }
    );
  });

  describe('Code Block Functionality', () => {
    it.each([
      ['tilde fence', '~~~html\n<div>中文🙂</div>\n<br>\n~~~', '<div>中文🙂</div>\n<br>'],
      ['long backtick fence', '````html\n```inner\n<br>\n```\n````', '```inner\n<br>\n```'],
      ['indented code', '    <br>\r\n    <span>x</span>', '<br>\r\n<span>x</span>'],
    ])(
      'preserves and copies %s payload through streaming and reveal',
      async (_name, content, expected) => {
        const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
        const { container, rerender } = renderWithIntl(
          <MarkdownContent content={content} animateIncoming />
        );
        expect(container.querySelectorAll('pre')).toHaveLength(1);
        expect(container.querySelector('code')?.textContent).toBe(expected);
        fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
        await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(expected));
        rerender(<MarkdownContent content={content} revealAt={content.length} />);
        expect(container.querySelector('code')?.textContent).toBe(expected);
        fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
        await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(expected));
        writeText.mockRestore();
      }
    );

    it.each(['```html\n```', '~~~python\n~~~', '```html', '~~~html'])(
      'does not invent undefined for empty code: %s',
      async (content) => {
        const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
        const { container, rerender } = renderWithIntl(
          <MarkdownContent content={content} animateIncoming />
        );
        expect(container.textContent).not.toContain('undefined');
        fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
        await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(''));
        rerender(<MarkdownContent content={content} revealAt={content.length} />);
        expect(container.textContent).not.toContain('undefined');
        writeText.mockRestore();
      }
    );

    it('renders code blocks with syntax highlighting', async () => {
      const content = `\`\`\`javascript
console.log('Hello, World!');
\`\`\``;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText(/console/)).toBeInTheDocument();
        expect(screen.getByText(/log/)).toBeInTheDocument();
        expect(screen.getByText(/Hello, World!/)).toBeInTheDocument();
      });
    });

    it('preserves highlighted code when plain text and HTML occur together', async () => {
      const plain = 'hello <span>world</span>';
      const html = '<style>body { color:red; }</style><script>const ready = true;</script>';
      const content = ['```text', plain, '```', '', '```html', html, '```'].join('\n');
      const { container } = renderWithIntl(<MarkdownContent content={content} />);
      expect(container.querySelector('[data-plain-code] code')?.textContent).toBe(plain);
      await waitFor(() => {
        const tokens = Array.from(container.querySelectorAll('code .token'), (node) => node.textContent);
        expect(tokens).toEqual(expect.arrayContaining(['const', 'color']));
      });
      expect(container.querySelectorAll('pre code')[1].textContent).toBe(html);
    });

    it('renders language-less fenced code as a block instead of inline code', async () => {
      const content = `\`\`\`
React + Electron + Vite
|-- session management
\`-- tool approval
\`\`\``;

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        const code = container.querySelector('pre code');
        expect(code).toBeInTheDocument();
        expect(code).not.toHaveClass('bg-inline-code');
        expect(code).toHaveTextContent('React + Electron + Vite');
        expect(code).toHaveTextContent('tool approval');
      });
    });

    it('renders inline code', async () => {
      const content = 'Use `console.log()` to debug.';

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText(/Use/)).toBeInTheDocument();
        expect(screen.getByText(/to debug/)).toBeInTheDocument();
        expect(screen.getByText('console.log()')).toBeInTheDocument();
        expect(container.querySelector('code')).toHaveClass('bg-inline-code');
      });
    });
  });

  describe('Markdown Features', () => {
    it('renders headers correctly', async () => {
      const content = `# H1 Header
## H2 Header
### H3 Header`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'H1 Header' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: 'H2 Header' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 3, name: 'H3 Header' })).toBeInTheDocument();
      });
    });

    it('renders lists correctly', async () => {
      const content = `- Item 1
- Item 2
- Item 3

1. Numbered 1
2. Numbered 2`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('Item 1')).toBeInTheDocument();
        expect(screen.getByText('Item 2')).toBeInTheDocument();
        expect(screen.getByText('Item 3')).toBeInTheDocument();
        expect(screen.getByText('Numbered 1')).toBeInTheDocument();
        expect(screen.getByText('Numbered 2')).toBeInTheDocument();
      });
    });

    it('renders links with correct attributes', async () => {
      const content = '[Visit Block](https://block.dev)';

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        const link = screen.getByRole('link', { name: 'Visit Block' });
        expect(link).toBeInTheDocument();
        expect(link).toHaveAttribute('href', 'https://block.dev');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      });
    });

    it('renders tables correctly', async () => {
      const content = `| Name | Value |
|------|-------|
| Test | 123   |
| Demo | 456   |`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText('Name')).toBeInTheDocument();
        expect(screen.getByText('Value')).toBeInTheDocument();
        expect(screen.getByText('Test')).toBeInTheDocument();
        expect(screen.getByText('123')).toBeInTheDocument();
        expect(screen.getByText('Demo')).toBeInTheDocument();
        expect(screen.getByText('456')).toBeInTheDocument();
      });
    });
  });

  describe('Error Handling', () => {
    it('handles empty content gracefully', async () => {
      renderWithIntl(<MarkdownContent content="" />);

      // Should not throw and should render the component
      const container = document.querySelector('.w-full.overflow-x-hidden');
      expect(container).toBeInTheDocument();
    });

    it('handles malformed markdown gracefully', async () => {
      const content = `# Unclosed header
[Unclosed link(https://example.com
\`\`\`
Unclosed code block`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        // Should still render what it can
        expect(screen.getByText('Unclosed header')).toBeInTheDocument();
      });
    });
  });

  describe('Line Break Functionality', () => {
    it('preserves single line breaks with remark-breaks plugin', async () => {
      const content = `First line
Second line
Third line`;

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        // Check that all text content is present (text may be split by <br> tags)
        expect(container).toHaveTextContent('First line');
        expect(container).toHaveTextContent('Second line');
        expect(container).toHaveTextContent('Third line');
      });

      // Check that line breaks are preserved (rendered as <br> tags)
      const brElements = container.querySelectorAll('br');
      expect(brElements.length).toBeGreaterThan(0);
    });

    it('handles mixed content with line breaks', async () => {
      const content = `# Header
Paragraph with
line breaks.

- List item 1
- List item 2`;

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'Header' })).toBeInTheDocument();

        // Check that text content is present (text may be split by <br> tags)
        expect(container).toHaveTextContent('Paragraph with');
        expect(container).toHaveTextContent('line breaks.');
        expect(screen.getByText('List item 1')).toBeInTheDocument();
        expect(screen.getByText('List item 2')).toBeInTheDocument();
      });
    });

    it('maintains existing markdown features with line breaks', async () => {
      const content = `**Bold text**
with line break

\`code\` and
more text`;

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        // Bold text should still work
        const boldElement = container.querySelector('strong');
        expect(boldElement).toBeInTheDocument();
        expect(boldElement).toHaveTextContent('Bold text');

        // Code should still work
        expect(screen.getByText('code')).toBeInTheDocument();
      });
    });
  });

  describe('URL Overflow Handling', () => {
    it('handles very long URLs without overflow', async () => {
      const longUrl =
        'https://example-docs.com/document/d/1oruk3lcrnhoOXMFzBJB8X6qQ5AtQTmj4XXxXk3xK-3g/edit?usp=sharing&mode=edit&version=1';
      const content = `Check out this document: ${longUrl}

Another very long URL: https://www.example.com/very/long/path/with/many/segments/and/parameters?param1=value1&param2=value2&param3=value3&param4=value4&param5=value5`;

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText(/Check out this document/)).toBeInTheDocument();
        expect(screen.getByText(/Another very long URL/)).toBeInTheDocument();
      });

      // Check that URLs are rendered as links
      const links = container.querySelectorAll('a');
      expect(links.length).toBeGreaterThan(0);

      // Check that links have proper CSS classes for word breaking
      links.forEach((link) => {
        // The CSS should allow the text to break
        expect(link).toBeInTheDocument();
      });
    });

    it('handles markdown links with long URLs', async () => {
      const longUrl =
        'https://example-docs.com/document/d/1oruk3lcrnhoOXMFzBJB8X6qQ5AtQTmj4XXxXk3xK-3g/edit?usp=sharing&mode=edit&version=1';
      const content = `[Click here for the document](${longUrl})`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        const link = screen.getByRole('link', { name: 'Click here for the document' });
        expect(link).toBeInTheDocument();
        expect(link).toHaveAttribute('href', longUrl);
      });
    });

    it('handles multiple long URLs in the same message', async () => {
      const content = `Here are some long URLs:

1. Example Doc: https://example-docs.com/document/d/1oruk3lcrnhoOXMFzBJB8X6qQ5AtQTmj4XXxXk3xK-3g/edit?usp=sharing&mode=edit&version=1
2. Another long URL: https://www.example.com/very/long/path/with/many/segments/and/parameters?param1=value1&param2=value2&param3=value3
3. Third URL: https://api.example.com/v1/users/12345/documents/67890/attachments/abcdef123456789?format=json&include=metadata&sort=created_at`;

      renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(screen.getByText(/Here are some long URLs/)).toBeInTheDocument();
        expect(screen.getByText(/Example Doc/)).toBeInTheDocument();
        expect(screen.getByText(/Another long URL/)).toBeInTheDocument();
        expect(screen.getByText(/Third URL/)).toBeInTheDocument();
      });
    });

    it('applies word-break CSS classes to the container', () => {
      const content = 'Test content';
      renderWithIntl(<MarkdownContent content={content} />);

      const markdownContainer = document.querySelector('.prose');
      expect(markdownContainer).toBeInTheDocument();
      expect(markdownContainer).toHaveClass('prose-a:break-all');
      expect(markdownContainer).toHaveClass('prose-a:overflow-wrap-anywhere');
    });
  });

  describe('KaTeX Math Rendering - singleDollarTextMath: false', () => {
    it('treats single dollar signs as plain text', async () => {
      const content = 'The formula $x_i$ represents the i-th element.';

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        const katexElements = container.querySelectorAll('.katex');
        expect(katexElements.length).toBe(0);
        expect(container).toHaveTextContent('$x_i$');
      });
    });

    it('renders double dollar signs as display math', async () => {
      const content = `Calculate

$$
x^2 + y^2
$$

for the result.`;

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        const katexDisplay = container.querySelector('.katex-display');
        expect(katexDisplay).toBeInTheDocument();
      });
    });

    it('handles shell commands without triggering math mode', async () => {
      const content = 'Run echo "$FOO_BAR" to see the value.';

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        const katexElements = container.querySelectorAll('.katex');
        expect(katexElements.length).toBe(0);
        expect(container).toHaveTextContent('$FOO_BAR');
      });
    });

    it('preserves math in code blocks', async () => {
      const content = 'The formula `math\nx^2\n` uses inline code.';

      const { container } = renderWithIntl(<MarkdownContent content={content} />);

      await waitFor(() => {
        expect(container).toHaveTextContent('x^2');
      });
    });
  });
});

it('routes legacy file image syntax and local links to the scoped right panel without loading file URLs', () => {
  const opened = vi.fn();
  window.addEventListener('codebuddy:open-workspace-file', opened);
  try {
    const view = renderWithIntl(
      <MarkdownContent
        sessionId="media"
        content={'![Video](file:///D:/fixture/a%20b.mp4)\n\n[Image](D:/fixture/image.png)'}
      />
    );
    expect(view.container.querySelector('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Video' }));
    expect(opened.mock.calls[0][0].detail).toEqual({
      sessionId: 'media',
      filePath: 'D:/fixture/a b.mp4',
    });
    fireEvent.click(screen.getByRole('link', { name: 'Image' }));
    expect(opened.mock.calls[1][0].detail.filePath).toBe('D:/fixture/image.png');
  } finally {
    window.removeEventListener('codebuddy:open-workspace-file', opened);
  }
});

it.each([false, true])(
  'offers scoped actions on local image links (streaming=%s)',
  (animateIncoming) => {
    const opened = vi.fn();
    const oldMenu = window.electron.webLinkMenu;
    window.electron.webLinkMenu = vi.fn().mockResolvedValue({ action: null });
    window.addEventListener('codebuddy:open-workspace-file', opened);
    try {
      renderWithIntl(
        <MarkdownContent
          sessionId="media-menu"
          animateIncoming={animateIncoming}
          content={
            '![Sunshine](generated-images/sun%20shine.png)\n\n[Local image](generated-images/other.png)\n\n[Web](https://example.com)'
          }
        />
      );
      const image = screen.getByRole('button', { name: 'Sunshine' });
      fireEvent.click(image);
      expect(opened.mock.lastCall?.[0].detail).toEqual({
        sessionId: 'media-menu',
        filePath: 'generated-images/sun shine.png',
      });
      fireEvent.click(image, { ctrlKey: true });
      expect(opened.mock.lastCall?.[0].detail.action).toBe('open-external');
      fireEvent.contextMenu(image);
      expect(opened.mock.lastCall?.[0].detail).toEqual({
        sessionId: 'media-menu',
        filePath: 'generated-images/sun shine.png',
        action: 'file-menu',
      });
      const link = screen.getByRole('link', { name: /Local\s*image/ });
      fireEvent.contextMenu(link);
      expect(opened.mock.lastCall?.[0].detail).toEqual({
        sessionId: 'media-menu',
        filePath: 'generated-images/other.png',
        action: 'file-menu',
      });
      fireEvent.click(link, { metaKey: true });
      expect(opened.mock.lastCall?.[0].detail.action).toBe('open-external');
      opened.mockClear();
      fireEvent.contextMenu(screen.getByRole('link', { name: 'Web' }));
      expect(opened).not.toHaveBeenCalled();
      expect(window.electron.webLinkMenu).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://example.com', allowPreview: true })
      );
    } finally {
      window.removeEventListener('codebuddy:open-workspace-file', opened);
      window.electron.webLinkMenu = oldMenu;
    }
  }
);

it('opens HTTP links in a workspace browser only after selecting that web-menu action', async () => {
  const oldMenu = window.electron.webLinkMenu;
  const opened = vi.fn();
  window.addEventListener('codebuddy:open-workspace-web', opened);
  const menu = vi
    .fn()
    .mockResolvedValueOnce({ action: null })
    .mockResolvedValueOnce({ action: 'preview' })
    .mockRejectedValueOnce(new Error('offline'));
  window.electron.webLinkMenu = menu;
  try {
    renderWithIntl(
      <MarkdownContent sessionId="web-menu" content="[Web](https://example.com/docs?q=one#top)" />
    );
    fireEvent.contextMenu(screen.getByRole('link', { name: 'Web' }));
    await waitFor(() => expect(menu).toHaveBeenCalledOnce());
    expect(opened).not.toHaveBeenCalled();
    fireEvent.contextMenu(screen.getByRole('link', { name: 'Web' }));
    await waitFor(() => expect(opened).toHaveBeenCalledOnce());
    expect(opened.mock.lastCall?.[0].detail).toEqual({
      sessionId: 'web-menu',
      url: 'https://example.com/docs?q=one#top',
    });
    fireEvent.contextMenu(screen.getByRole('link', { name: 'Web' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not complete the link action. Please try again.'
    );
  } finally {
    window.removeEventListener('codebuddy:open-workspace-web', opened);
    window.electron.webLinkMenu = oldMenu;
  }
});

it.each([false, true])(
  'opens web links in the side panel on left click and in the default browser on modified click (streaming=%s)',
  (animateIncoming) => {
    const opened = vi.fn();
    const external = vi.fn();
    const previous = window.electron.openExternal;
    window.electron.openExternal = external;
    window.addEventListener('codebuddy:open-workspace-web', opened);
    try {
      renderWithIntl(
        <MarkdownContent
          sessionId="web-click"
          animateIncoming={animateIncoming}
          content="[Web](https://example.com/docs?q=one#top)"
        />
      );
      const link = screen.getByRole('link', { name: 'Web' });
      fireEvent.click(link);
      expect(opened.mock.lastCall?.[0].detail).toEqual({
        sessionId: 'web-click',
        url: 'https://example.com/docs?q=one#top',
      });
      expect(external).not.toHaveBeenCalled();
      for (const modifier of [{ ctrlKey: true }, { metaKey: true }])
        fireEvent.click(link, modifier);
      expect(opened).toHaveBeenCalledOnce();
      expect(external).toHaveBeenCalledTimes(2);
      expect(external).toHaveBeenCalledWith('https://example.com/docs?q=one#top');
    } finally {
      window.removeEventListener('codebuddy:open-workspace-web', opened);
      window.electron.openExternal = previous;
    }
  }
);

it.each([false, true])(
  'opens Windows backslash links produced by the model (streaming=%s)',
  (animateIncoming) => {
    const opened = vi.fn();
    window.addEventListener('codebuddy:open-workspace-file', opened);
    try {
      const filePath = String.raw`D:\CodeBuddy-v1\.local\acceptance\merge-acceptance.md`;
      renderWithIntl(
        <MarkdownContent
          sessionId="windows-files"
          animateIncoming={animateIncoming}
          content={`[File](${filePath})`}
        />
      );
      fireEvent.click(screen.getByRole('link', { name: 'File' }));
      expect(opened).toHaveBeenCalledTimes(1);
      expect(opened.mock.calls[0][0].detail).toEqual({
        sessionId: 'windows-files',
        filePath: filePath.replace(/\\/g, '/'),
      });
    } finally {
      window.removeEventListener('codebuddy:open-workspace-file', opened);
    }
  }
);

it('keeps Windows links in a growing table relative to the block after a multi-line prefix', () => {
  const prefix = '标题😀\r\n\r\n前言\r\n\r\n| 资料 |\r\n| --- |\r\n';
  const row = String.raw`| [File](D:\docs\note.md) |`;
  const view = renderWithIntl(<MarkdownContent sessionId="table" streaming content={prefix + row} />);
  const link = screen.getByRole('link', { name: 'File' });
  const content = prefix + row + '\r\n| 第二行 |';
  view.rerender(<MarkdownContent sessionId="table" streaming content={content} />);
  expect(screen.getByRole('link', { name: 'File' })).toBe(link);
  expect(link.getAttribute('href')).toContain('D:/docs/note.md');
  view.rerender(<MarkdownContent sessionId="table" content={content} />);
  expect(screen.getByRole('link', { name: 'File' })).toBe(link);
  expect(screen.getByRole('cell', { name: '第二行' })).toBeVisible();
});

it.each(['C:/project/src/main.ts:141', 'C:/project/src/main.ts#L141'])(
  'preserves the source location for preview, editor and context menu: %s',
  (href) => {
    const opened = vi.fn();
    window.addEventListener('codebuddy:open-workspace-file', opened);
    try {
      renderWithIntl(<MarkdownContent sessionId="source-location" content={`[Source](${href})`} />);
      const link = screen.getByRole('link', { name: 'Source' });
      fireEvent.click(link);
      fireEvent.click(link, { ctrlKey: true });
      fireEvent.contextMenu(link);
      const target = {
        sessionId: 'source-location',
        filePath: 'C:/project/src/main.ts',
        line: 141,
      };
      expect(opened.mock.calls.map(([event]) => event.detail)).toEqual([
        target,
        { ...target, action: 'open-external' },
        { ...target, action: 'file-menu' },
      ]);
    } finally {
      window.removeEventListener('codebuddy:open-workspace-file', opened);
    }
  }
);

it.each([false, true])(
  'opens workspace-relative links while preserving web and URL boundaries (streaming=%s)',
  (animateIncoming) => {
    const opened = vi.fn();
    const previousElectron = window.electron;
    const external = vi.fn();
    window.electron = { ...previousElectron, openExternal: external };
    window.addEventListener('codebuddy:open-workspace-file', opened);
    try {
      const view = renderWithIntl(
        <MarkdownContent
          sessionId="relative-files"
          animateIncoming={animateIncoming}
          content={
            '[Source](acceptance/maximum.cjs)\n\n[Unicode](./acceptance/%E4%B8%AD%E6%96%87%20%23.cjs)\n\n[Code line](../../../../../runtime/providers.mjs#L644)\n\n[Web](https://example.com/docs)\n\n[Network](//server/share/file.cjs)\n\n[Encoded network](%2F%2Fserver/share/file.cjs)\n\n[Anchor](#section)\n\n[Query](file.cjs?download=1)'
          }
        />
      );
      fireEvent.click(screen.getByRole('link', { name: 'Source' }));
      fireEvent.click(screen.getByRole('link', { name: 'Unicode' }));
      fireEvent.click(screen.getByRole('link', { name: /Code\s*line/ }));
      expect(opened.mock.calls.map(([event]) => event.detail)).toEqual([
        { sessionId: 'relative-files', filePath: 'acceptance/maximum.cjs' },
        { sessionId: 'relative-files', filePath: './acceptance/中文 #.cjs' },
        {
          sessionId: 'relative-files',
          filePath: '../../../../../runtime/providers.mjs',
          line: 644,
        },
      ]);
      fireEvent.click(screen.getByRole('link', { name: 'Web' }));
      expect(external).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('link', { name: 'Web' }), { ctrlKey: true });
      expect(external).toHaveBeenCalledWith('https://example.com/docs');
      for (const href of [
        '//server/share/file.cjs',
        '%2F%2Fserver/share/file.cjs',
        '#section',
        'file.cjs?download=1',
      ]) {
        fireEvent.click(view.container.querySelector(`a[href="${href}"]`)!);
      }
      expect(opened).toHaveBeenCalledTimes(3);
    } finally {
      window.removeEventListener('codebuddy:open-workspace-file', opened);
      window.electron = previousElectron;
    }
  }
);

describe('streaming document identity', () => {
  it('keeps plain streaming prose on settlement and parses newly appended markup', () => {
    const text = '核对结果，保留用户修改。'.repeat(120);
    const view = renderWithIntl(<MarkdownContent content={text} streaming />);
    const paragraph = view.container.querySelector('p');
    expect(paragraph?.textContent).toBe(text);
    view.rerender(<MarkdownContent content={text} />);
    expect(view.container.querySelector('p')).toBe(paragraph);
    view.rerender(<MarkdownContent content={text + ' **完成** [说明](https://example.org)'} streaming />);
    expect(view.container.querySelector('strong')).toHaveTextContent('完成');
    expect(screen.getByRole('link', { name: '说明' })).toHaveAttribute('href', 'https://example.org');
  });

  const source =
    'First.\n\n[focused](https://example.com/focus).\n\nRead [guide][g].\n\nFourth.\n\nFifth.';
  it.each([
    [false, true],
    [true, false],
  ])('keeps the focused link when thinking streaming changes %s to %s', (before, after) => {
    const view = renderWithIntl(<MarkdownContent content={source} streaming={before} />);
    const link = screen.getByRole('link', { name: 'focused' });
    link.focus();
    view.rerender(<MarkdownContent content={source} streaming={after} />);
    expect(screen.getByRole('link', { name: 'focused' })).toBe(link);
    expect(document.activeElement).toBe(link);
  });
  it.each([0, 30])('preserves focus with %i preceding paragraphs and a late reference', (count) => {
    const message = 'Earlier paragraph.\n\n'.repeat(count) + source;
    const view = renderWithIntl(<MarkdownContent content={message} streaming />);
    const link = screen.getByRole('link', { name: 'focused' });
    link.focus();
    view.rerender(
      <MarkdownContent content={message + '\n\n[g]: https://example.com/guide'} streaming />
    );
    expect(screen.getByRole('link', { name: 'guide' })).toHaveAttribute(
      'href',
      'https://example.com/guide'
    );
    expect(screen.getByRole('link', { name: 'focused' })).toBe(link);
    expect(document.activeElement).toBe(link);
  });
});

it('renders live thinking without word animation and honors explicit settled state independently', () => {
  const content =
    'First.\n\nSecond.\n\n' + String.fromCharCode(96).repeat(3) + 'js\nconst n = 1;\n';
  const view = renderWithIntl(
    <MarkdownContent content={content} streaming animateIncoming={false} />
  );
  expect(view.container.querySelector('.codepro-incoming-word')).toBeNull();
  expect(view.container.querySelector('[data-plain-code] code')).toHaveTextContent('const n = 1;');
  view.rerender(<MarkdownContent content={content} streaming={false} animateIncoming />);
  expect(view.container.querySelector('[data-plain-code]')).toBeNull();
});

it('reapplies trusted file receipts to a cached raw document without retaining revoked repairs', () => {
  const path = '/work/笔记.txt';
  const source = '[笔记](<absolute file path>' + path + ')\n\nSecond.\n\nThird.\n\nFourth.';
  const tree = (files: React.ContextType<typeof AnswerFiles>) => (
    <AnswerFiles.Provider value={files}>
      <MarkdownContent sessionId="cached-files" content={source} streaming />
    </AnswerFiles.Provider>
  );
  const view = renderWithIntl(tree([]));
  const before = view.container.querySelector('a')?.getAttribute('href');
  view.rerender(
    tree([{ path, key: path }])
  );
  expect(decodeURIComponent(screen.getByRole('link', { name: '笔记' }).getAttribute('href')!)).toBe(
    path
  );
  view.rerender(tree([]));
  expect(view.container.querySelector('a')?.getAttribute('href')).toBe(before);
});

it('does not let reveal clipping mutate a cached complete source document', () => {
  const source = 'First😀.\r\n\r\nSecond.\r\n\r\n[说明](D:/目录/_file.md)';
  const view = renderWithIntl(
    <MarkdownContent
      content={source}
      sessionId="revealed"
      streaming
      revealAt={source.indexOf('Second')}
    />
  );
  expect(view.container).not.toHaveTextContent('Second.');
  view.rerender(<MarkdownContent content={source} sessionId="revealed" streaming />);
  expect(view.container).toHaveTextContent('Second.');
  expect(decodeURIComponent(screen.getByRole('link', { name: '说明' }).getAttribute('href')!)).toBe(
    'D:/目录/_file.md'
  );
});
