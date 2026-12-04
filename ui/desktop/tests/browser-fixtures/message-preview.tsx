import React from 'react';
import { createRoot } from 'react-dom/client';
import { ScrollArea } from '../../src/components/ui/scroll-area';
import { MessageTextPreview } from '../../src/components/MessageTextPreview';
import { IntlTestWrapper } from '../../src/i18n/test-utils';

const text = [
  '在这个项目检查聊天、网页读取和权限审批的稳定性，先不要修改文件。',
  ...Array.from({ length: 32 }, (_, index) =>
    `交接材料 ${index + 1}：读取现有入口，核对实际状态和结果。 Keep the original request and report what is known.`
  ),
].join('\n\n');

createRoot(document.getElementById('root')!).render(
  <IntlTestWrapper><main style={{ width: 360, padding: 12 }}>
    <ScrollArea autoScroll style={{ height: 600, border: '1px solid #ddd' }}>
      <div style={{ padding: 12 }}>
        <div data-testid="long-user-message" style={{ marginLeft: 30, padding: 14, borderRadius: 14, background: '#3d424b', color: 'white' }}>
          <MessageTextPreview content={text} />
        </div>
        <p style={{ marginTop: 16 }}>正在核对项目入口，并保留当前阅读位置。</p>
        <p style={{ marginTop: 16 }}>工具调用和实际结果显示在这里。</p>
        <div style={{ height: 160 }} />
      </div>
    </ScrollArea>
  </main></IntlTestWrapper>
);
