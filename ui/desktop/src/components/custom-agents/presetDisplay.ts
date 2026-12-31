import type { IntlShape } from 'react-intl';
import { selectNativeText } from '../../utils/nativeLocalization';
import type { AgentPreset, AgentProfile, AgentTeam, TeamSlot } from './agentApi';

// The runtime owns the Simplified Chinese originals and all executable instructions.
// Translate display copies only. A user copy has a new ID, even when its name is unchanged.
type Label = { name: string; description: string; tags: string[] };
type TeamLabel = Label & { examples: string[]; duties: Record<string, string>; summary: string; positions?: Record<string, string> };
type Translation<T> = { revision: number | readonly number[]; localized: (intl: IntlShape) => T; tw: T };
// The second specialist revision changed instructions only. Existing chats still show v1.
const specialistLabelRevisions = [1, 2] as const;
const language = (locale: string) => selectNativeText(locale, 'en', 'cn', 'tw') as 'en' | 'cn' | 'tw';
const label = (name: string, description: string, ...tags: string[]): Label => ({
  name, description, tags,
});

const roles: Record<string, Translation<Label> & { brief: [string, string, string] }> = {
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de1': {
    brief: ['Fix bugs and deliver changes.', '从现有代码入手，定位问题并交付修复。', '閱讀現有程式碼，找出問題並交付修正。'],
    revision: 2,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.SeniorDeveloper.name', defaultMessage: 'Senior Developer' }),
      intl.formatMessage({ id: 'presetLabel.SeniorDeveloper.description', defaultMessage: 'Investigate defects, implement changes and review code in an existing project.' }),
      intl.formatMessage({ id: 'presetLabel.SeniorDeveloper.tag1', defaultMessage: 'Full stack' }),
      intl.formatMessage({ id: 'presetLabel.SeniorDeveloper.tag2', defaultMessage: 'Debugging' }),
      intl.formatMessage({ id: 'presetLabel.SeniorDeveloper.tag3', defaultMessage: 'Code quality' }),
    ),
    tw: label('資深開發工程師', '分析現有專案、排查缺陷，完成實作與程式碼審查。', '全端開發', '問題排查', '程式碼品質'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de2': {
    brief: ['Build responsive pages and components.', '实现页面与组件，处理响应式布局和交互细节。', '實作頁面與元件，處理響應式版面與互動。'],
    revision: 3,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.FrontendDeveloper.name', defaultMessage: 'Frontend Developer' }),
      intl.formatMessage({ id: 'presetLabel.FrontendDeveloper.description', defaultMessage: 'Build pages and components, fix obscured controls and restore keyboard access and failed requests.' }),
      intl.formatMessage({ id: 'presetLabel.FrontendDeveloper.tag1', defaultMessage: 'Components' }),
      intl.formatMessage({ id: 'presetLabel.FrontendDeveloper.tag2', defaultMessage: 'Interaction' }),
      intl.formatMessage({ id: 'presetLabel.FrontendDeveloper.tag3', defaultMessage: 'Frontend testing' }),
    ),
    tw: label('前端開發工程師', '實作頁面與元件，處理按鈕遮擋、鍵盤操作及載入失敗後的復原。', '元件開發', '互動實作', '前端測試'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de3': {
    brief: ['Simplify flows and improve the UI.', '梳理操作流程，给出界面和交互改进建议。', '梳理操作流程，提出介面與互動改進建議。'],
    revision: 5,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.UIDesigner.name', defaultMessage: 'UI Designer' }),
      intl.formatMessage({ id: 'presetLabel.UIDesigner.description', defaultMessage: 'Find where users get stuck and suggest fixes that fit the existing design.' }),
      intl.formatMessage({ id: 'presetLabel.UIDesigner.tag1', defaultMessage: 'Hierarchy' }),
      intl.formatMessage({ id: 'presetLabel.UIDesigner.tag2', defaultMessage: 'UI design' }),
      intl.formatMessage({ id: 'presetLabel.UIDesigner.tag3', defaultMessage: 'Usability' }),
    ),
    tw: label('UI 設計師', '找出頁面裡讓人卡住的步驟，提出符合現有風格的改法。', '資訊層級', '介面設計', '互動體驗'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de4': {
    brief: ['Define scope and acceptance criteria.', '把想法整理成需求、范围与验收标准。', '把想法整理成需求、範圍與驗收標準。'],
    revision: 2,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.ProductManager.name', defaultMessage: 'Product Manager' }),
      intl.formatMessage({ id: 'presetLabel.ProductManager.description', defaultMessage: 'Turn requests into goals, scope, user flows and acceptance criteria.' }),
      intl.formatMessage({ id: 'presetLabel.ProductManager.tag1', defaultMessage: 'Requirements' }),
      intl.formatMessage({ id: 'presetLabel.ProductManager.tag2', defaultMessage: 'Specifications' }),
      intl.formatMessage({ id: 'presetLabel.ProductManager.tag3', defaultMessage: 'Acceptance criteria' }),
    ),
    tw: label('產品經理', '把需求整理成目標、範圍、使用流程與可驗證的驗收標準。', '需求整理', '功能規格', '驗收標準'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de5': {
    brief: ['Check data and explain trends.', '核对数据，解释趋势和异常。', '核對資料，解釋趨勢和異常。'],
    revision: 2,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.DataAnalyst.name', defaultMessage: 'Data Analyst' }),
      intl.formatMessage({ id: 'presetLabel.DataAnalyst.description', defaultMessage: 'Explore data quality and distribution, check calculations and report reproducible findings.' }),
      intl.formatMessage({ id: 'presetLabel.DataAnalyst.tag1', defaultMessage: 'Exploration' }),
      intl.formatMessage({ id: 'presetLabel.DataAnalyst.tag2', defaultMessage: 'Quality checks' }),
      intl.formatMessage({ id: 'presetLabel.DataAnalyst.tag3', defaultMessage: 'Analysis' }),
    ),
    tw: label('資料分析師', '探索資料品質與分布，核對計算方式，提出可複查的結論。', '資料探索', '品質檢查', '分析報告'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de6': {
    brief: ['Tailor copy to each audience.', '围绕渠道与读者，创作更合适的文案。', '根據管道與讀者，撰寫適合的文案。'],
    revision: 2,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.ContentCreator.name', defaultMessage: 'Content Creator' }),
      intl.formatMessage({ id: 'presetLabel.ContentCreator.description', defaultMessage: 'Write articles, social posts and product copy for the intended audience.' }),
      intl.formatMessage({ id: 'presetLabel.ContentCreator.tag1', defaultMessage: 'Content planning' }),
      intl.formatMessage({ id: 'presetLabel.ContentCreator.tag2', defaultMessage: 'Writing' }),
      intl.formatMessage({ id: 'presetLabel.ContentCreator.tag3', defaultMessage: 'Editing' }),
    ),
    tw: label('內容創作專家', '根據讀者與管道安排文章、社群內容和產品文案。', '內容企劃', '多管道寫作', '文案編輯'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de7': {
    brief: ['Coordinate delivery and flag risks.', '协调开发与验收，梳理交付风险。', '協調開發與驗收，整理交付風險。'],
    revision: 1,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.DeliveryLead.name', defaultMessage: 'Delivery Lead' }),
      intl.formatMessage({ id: 'presetLabel.DeliveryLead.description', defaultMessage: 'Coordinate implementation, address feedback and check deliverables against evidence.' }),
      intl.formatMessage({ id: 'presetLabel.DeliveryLead.tag1', defaultMessage: 'Coordination' }),
      intl.formatMessage({ id: 'presetLabel.DeliveryLead.tag2', defaultMessage: 'Delivery' }),
      intl.formatMessage({ id: 'presetLabel.DeliveryLead.tag3', defaultMessage: 'Verification' }),
    ),
    tw: label('交付負責人', '安排開發分工、處理回饋，核對實際產物與交付結果。', '任務協調', '開發交付', '結果核對'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de8': {
    brief: ['Compare architectures and trade-offs.', '梳理系统边界，比较架构方案。', '梳理系統邊界，比較架構方案。'],
    revision: 1,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.SoftwareArchitect.name', defaultMessage: 'Software Architect' }),
      intl.formatMessage({ id: 'presetLabel.SoftwareArchitect.description', defaultMessage: 'Review existing interfaces and constraints, then compare feasible designs.' }),
      intl.formatMessage({ id: 'presetLabel.SoftwareArchitect.tag1', defaultMessage: 'Interfaces' }),
      intl.formatMessage({ id: 'presetLabel.SoftwareArchitect.tag2', defaultMessage: 'Trade-offs' }),
      intl.formatMessage({ id: 'presetLabel.SoftwareArchitect.tag3', defaultMessage: 'Compatibility' }),
    ),
    tw: label('架構師', '核對現有結構、介面與限制，提出可行方案與取捨。', '介面設計', '技術取捨', '相容性'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de9': {
    brief: ['Reproduce bugs in real workflows.', '按真实流程验证结果，复现问题。', '按實際流程驗證結果，重現問題。'],
    revision: 3,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.QAEngineer.name', defaultMessage: 'QA Engineer' }),
      intl.formatMessage({ id: 'presetLabel.QAEngineer.description', defaultMessage: 'Independently check what the UI shows, what happened and what persists after restart.' }),
      intl.formatMessage({ id: 'presetLabel.QAEngineer.tag1', defaultMessage: 'Independent checks' }),
      intl.formatMessage({ id: 'presetLabel.QAEngineer.tag2', defaultMessage: 'Reproduction' }),
      intl.formatMessage({ id: 'presetLabel.QAEngineer.tag3', defaultMessage: 'Regression testing' }),
    ),
    tw: label('QA 工程師', '獨立驗證關鍵操作，分別核對畫面回饋、實際結果與重啟後的資料。', '獨立驗證', '缺陷重現', '回歸測試'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dea': {
    brief: ['Review changes for missed edge cases.', '审查变更，找出遗漏的边界条件。', '審查變更，找出遺漏的邊界條件。'],
    revision: 2,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.CodeReviewer.name', defaultMessage: 'Code Reviewer' }),
      intl.formatMessage({ id: 'presetLabel.CodeReviewer.description', defaultMessage: 'Review changes for edge cases that could lose data, break compatibility or cause regressions.' }),
      intl.formatMessage({ id: 'presetLabel.CodeReviewer.tag1', defaultMessage: 'Code review' }),
      intl.formatMessage({ id: 'presetLabel.CodeReviewer.tag2', defaultMessage: 'Edge cases' }),
      intl.formatMessage({ id: 'presetLabel.CodeReviewer.tag3', defaultMessage: 'Regressions' }),
    ),
    tw: label('程式碼審查員', '審查變更，找出可能遺漏資料、破壞相容性或引發回歸的邊界情況。', '程式碼審查', '邊界條件', '回歸風險'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2deb': {
    brief: ['Test API behavior and errors.', '设计正反用例，核对接口行为。', '設計正反案例，核對 API 行為。'],
    revision: 2,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.APITestEngineer.name', defaultMessage: 'API Test Engineer' }),
      intl.formatMessage({ id: 'presetLabel.APITestEngineer.description', defaultMessage: 'Check requests, responses and errors against the API contract and older clients.' }),
      intl.formatMessage({ id: 'presetLabel.APITestEngineer.tag1', defaultMessage: 'API testing' }),
      intl.formatMessage({ id: 'presetLabel.APITestEngineer.tag2', defaultMessage: 'Contracts' }),
      intl.formatMessage({ id: 'presetLabel.APITestEngineer.tag3', defaultMessage: 'Backward compatibility' }),
    ),
    tw: label('介面測試工程師', '對照介面約定與舊版用戶端，驗證請求、回應與錯誤處理的相容性。', 'API 測試', '介面契約', '向後相容'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dec': {
    brief: ['Measure and isolate slowdowns.', '测量性能差异，分析耗时瓶颈。', '量測效能差異，分析耗時瓶頸。'],
    revision: 3,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.PerformanceEngineer.name', defaultMessage: 'Performance Engineer' }),
      intl.formatMessage({ id: 'presetLabel.PerformanceEngineer.description', defaultMessage: 'Repeat measurements under matching conditions, keep raw timings and locate slow steps.' }),
      intl.formatMessage({ id: 'presetLabel.PerformanceEngineer.tag1', defaultMessage: 'Performance' }),
      intl.formatMessage({ id: 'presetLabel.PerformanceEngineer.tag2', defaultMessage: 'Benchmarking' }),
      intl.formatMessage({ id: 'presetLabel.PerformanceEngineer.tag3', defaultMessage: 'Latency' }),
    ),
    tw: label('效能評測工程師', '在相同條件下複測耗時，保留原始樣本並找出變慢的環節。', '效能評測', '基準測試', '延遲分析'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2ded': {
    brief: ['Write setup guides and API docs.', '依据项目内容整理上手指南与接口说明。', '依專案內容整理入門指南與 API 說明。'],
    revision: 3,
    localized: intl => label(
      intl.formatMessage({ id: 'presetLabel.TechnicalWriter.name', defaultMessage: 'Technical Writer' }),
      intl.formatMessage({ id: 'presetLabel.TechnicalWriter.description', defaultMessage: 'Verify project entry points and write setup guides, API examples and release notes.' }),
      intl.formatMessage({ id: 'presetLabel.TechnicalWriter.tag1', defaultMessage: 'Documentation' }),
      intl.formatMessage({ id: 'presetLabel.TechnicalWriter.tag2', defaultMessage: 'Quick start' }),
      intl.formatMessage({ id: 'presetLabel.TechnicalWriter.tag3', defaultMessage: 'README' }),
    ),
    tw: label('技術文件工程師', '根據專案實際入口撰寫入門指南、介面範例與版本說明。', '技術文件', '快速入門', 'README'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dee': {
    brief: ['Debug desktop startup and packaging.', '梳理客户端启动、窗口、通信与打包问题。', '排查桌面啟動、視窗、通訊與打包問題。'],
    revision: specialistLabelRevisions,
    localized: () => label('Desktop App Engineer', 'Diagnose Electron startup, IPC, packaging and auto-update issues.', 'Electron', 'Desktop apps', 'Updates'),
    tw: label('桌面應用程式工程師', '排查 Electron 啟動、視窗通訊、封裝及自動更新問題。', 'Electron', '桌面應用程式', '安裝升級'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2def': {
    brief: ['Plan mobile and offline behavior.', '梳理移动端交互、离线使用与状态恢复。', '梳理行動裝置互動、離線使用與狀態復原。'],
    revision: specialistLabelRevisions,
    localized: () => label('Mobile App Developer', 'Build Android, iOS and cross-platform apps that handle poor connectivity, permissions and backgrounding.', 'Android', 'iOS', 'Flutter'),
    tw: label('行動應用程式工程師', '開發 Android、iOS 和跨平台應用程式，處理弱網、權限與前後台切換。', 'Android', 'iOS', 'Flutter'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df0': {
    brief: ['Tune queries and indexes.', '定位慢查询，优化索引与执行计划。', '找出慢查詢，改善索引與執行計畫。'],
    revision: specialistLabelRevisions,
    localized: () => label('Database Optimizer', 'Use SQL, indexes and execution plans to diagnose slow queries and assess write costs.', 'SQL', 'Slow queries', 'Index tuning'),
    tw: label('資料庫最佳化專家', '根據 SQL、索引與執行計畫找出查詢緩慢的原因，評估讀寫成本。', 'SQL', '慢查詢', '索引最佳化'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df1': {
    brief: ['Plan safe Git integrations.', '核对分支和本地改动，规划安全的集成步骤。', '核對分支和本機變更，規劃整合步驟。'],
    revision: specialistLabelRevisions,
    localized: () => label('Git Workflow Specialist', 'Compare branches and commits, explain conflicts and protect uncommitted work.', 'Git', 'Branch comparison', 'Merge conflicts'),
    tw: label('Git 工作流程專家', '整理分支與提交差異，分析合併衝突，保護尚未提交的變更。', 'Git', '分支比較', '衝突處理'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df2': {
    brief: ['Trace unfamiliar code from entry points.', '从入口追到实现，读懂陌生项目。', '從進入點追到實作，讀懂陌生專案。'],
    revision: specialistLabelRevisions,
    localized: () => label('Codebase Guide', 'Trace an unfamiliar project from its entry points to key calls and data flows.', 'Onboarding', 'Call paths', 'Project structure'),
    tw: label('專案程式碼導讀專家', '帶你讀懂陌生專案，從啟動入口追蹤關鍵呼叫與資料流。', '程式碼導讀', '呼叫鏈', '專案結構'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df3': {
    brief: ['Cover key flows with regression tests.', '为关键路径和异常输入补充回归测试。', '為關鍵流程與異常輸入補上回歸測試。'],
    revision: specialistLabelRevisions,
    localized: () => label('Test Automation Engineer', 'Turn user journeys into reliable automated tests and diagnose intermittent failures.', 'End-to-end tests', 'Playwright', 'Reliability'),
    tw: label('自動化測試工程師', '將操作流程寫成穩定的 Playwright 等自動化測試，找出偶發失敗的原因。', '端對端測試', 'Playwright', '穩定性'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df4': {
    brief: ['Write clear, testable prompts.', '把模糊任务写成可验证的提示词。', '把模糊任務寫成可驗證的提示詞。'],
    revision: specialistLabelRevisions,
    localized: () => label('Prompt Engineer', 'Improve model instructions and compare outputs on positive and negative examples.', 'Prompts', 'Model evaluation', 'Output format'),
    tw: label('提示詞工程師', '改善大語言模型提示詞，用正反範例比較改寫前後的輸出。', '提示詞', '模型評測', '輸出格式'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df5': {
    brief: ['Design tools, arguments and errors.', '设计工具定义、调用参数与错误响应。', '設計工具定義、呼叫參數與錯誤回應。'],
    revision: specialistLabelRevisions,
    localized: () => label('MCP Developer', 'Build and test MCP servers, tool inputs, error handling and permissions.', 'MCP', 'Tool integration', 'Protocol tests'),
    tw: label('MCP 開發專家', '設計、串接及測試 MCP 服務，檢查工具參數、錯誤回應與權限。', 'MCP', '工具串接', '協定測試'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df6': {
    brief: ['Check retrieval, sources and citations.', '检查检索质量、引用与回答依据。', '檢查檢索品質、引用與回答依據。'],
    revision: specialistLabelRevisions,
    localized: () => label('RAG Engineer', 'Diagnose missed results and inaccurate citations in chunking, retrieval and reranking.', 'RAG', 'Knowledge base', 'Retrieval evaluation'),
    tw: label('RAG 知識庫工程師', '分析知識庫漏查與錯誤引用，改善切片、檢索與重新排序。', 'RAG', '知識庫', '檢索評測'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df7': {
    brief: ['Design agent roles and handoffs.', '设计分工、交接和版本验收机制。', '設計分工、交接與版本驗收機制。'],
    revision: specialistLabelRevisions,
    localized: () => label('Multi-Agent Architect', 'Design work assignments, handoffs, recovery and independent acceptance checks.', 'Multi-agent systems', 'Handoffs', 'Recovery'),
    tw: label('多智慧體架構師', '設計協作分工、任務交接、失敗復原與獨立驗收流程。', '多智慧體', '任務交接', '失敗復原'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df8': {
    brief: ['Create Word, Excel or PowerPoint files.', '把材料整理成 Word、Excel 或 PPT。', '將材料整理成 Word、Excel 或簡報。'],
    revision: specialistLabelRevisions,
    localized: () => label('Office Document Specialist', 'Turn source material into Word, Excel, PowerPoint or PDF files and check layout and figures.', 'Word', 'Excel', 'PowerPoint'),
    tw: label('辦公文件製作專家', '將素材製成 Word、Excel、PPT 或 PDF，核對版面與資料。', 'Word', 'Excel', 'PPT'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2df9': {
    brief: ['Extract decisions and action items.', '从会议记录中提取决议与待办事项。', '從會議記錄中提取決議與待辦事項。'],
    revision: specialistLabelRevisions,
    localized: () => label('Meeting Notes Assistant', 'Extract decisions, owners, due dates and open questions from transcripts and notes.', 'Minutes', 'Action items', 'Decisions'),
    tw: label('會議紀錄助手', '從逐字稿或會議筆記擷取決議、負責人、期限與待確認事項。', '會議紀錄', '待辦事項', '決議'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfa': {
    brief: ['Summarize progress, risks and next steps.', '整合阶段进展、风险和下一步计划。', '整合進度、風險和下一步計畫。'],
    revision: specialistLabelRevisions,
    localized: () => label('Executive Summary Writer', 'Turn scattered updates into weekly reports and executive briefs with progress and risks.', 'Weekly reports', 'Status updates', 'Summaries'),
    tw: label('工作報告摘要專家', '將零散紀錄整理成週報、工作報告或主管摘要，突顯進度與風險。', '週報', '工作報告', '摘要'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfb': {
    brief: ['Compare sources and verify claims.', '按来源对照材料，分清证据和推断。', '按來源比對材料，分清證據與推斷。'],
    revision: specialistLabelRevisions,
    localized: () => label('Research Synthesist', 'Compare sources, assess evidence and explain disagreements and limitations.', 'Research', 'Source checks', 'Comparisons'),
    tw: label('資料研究專家', '比較多份資料，標明來源、證據強弱、分歧與結論的適用範圍。', '資料研究', '來源查證', '方案比較'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfc': {
    brief: ['Choose charts and highlight findings.', '选择图表，说明数据里的重点。', '選擇圖表，說明資料中的重點。'],
    revision: specialistLabelRevisions,
    localized: () => label('Data Visualization Specialist', 'Choose charts, build dashboards and verify scales, units and calculations.', 'Charts', 'Dashboards', 'Visualization'),
    tw: label('資料視覺化專家', '依問題選圖，製作圖表與儀表板，檢查座標與統計方式。', '圖表', '儀表板', '視覺化'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfd': {
    brief: ['Describe framing, textures and lighting.', '描述构图、材质、光照与画面细节。', '描述構圖、材質、光線與畫面細節。'],
    revision: specialistLabelRevisions,
    localized: () => label('AI Image Prompt Designer', 'Describe subjects, composition, lighting and style in prompts for image generation.', 'Image prompts', 'Composition', 'Lighting'),
    tw: label('AI 繪圖提示詞專家', '將創意寫成圖像提示詞，細化主體、構圖、光影與風格。', 'AI 繪圖', '構圖', '光影'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfe': {
    brief: ['Plan cuts, pacing and captions.', '安排镜头、节奏和字幕时间。', '安排鏡頭、節奏和字幕時間。'],
    revision: specialistLabelRevisions,
    localized: () => label('Short Video Editor', 'Plan shot lengths, transitions, pacing and subtitle timing for short videos.', 'Short video', 'Storyboards', 'Editing'),
    tw: label('短影音剪輯企劃師', '拆解短影音分鏡、鏡頭長度、轉場節奏與字幕安排。', '短影音', '分鏡', '剪輯'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dff': {
    brief: ['Find usability issues in user research.', '从访谈和使用记录中提炼体验问题。', '從訪談和使用記錄中提煉體驗問題。'],
    revision: specialistLabelRevisions,
    localized: () => label('UX Researcher', 'Design usability studies and interviews to uncover where users struggle.', 'Interviews', 'Usability', 'UX research'),
    tw: label('使用者體驗研究員', '設計易用性測試與訪談，找出使用者操作受阻的原因。', '使用者訪談', '易用性', '體驗研究'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2e00': {
    brief: ['Plan topics, covers and post layouts.', '规划选题、封面与图文结构。', '規劃選題、封面與圖文結構。'],
    revision: specialistLabelRevisions,
    localized: () => label('Xiaohongshu Strategist', 'Plan topics, cover text, titles and visual sequences for Xiaohongshu posts.', 'Xiaohongshu', 'Photo posts', 'Covers'),
    tw: label('小紅書營運專家', '規劃小紅書主題，撰寫筆記標題、封面文案與圖文結構。', '小紅書', '圖文筆記', '封面'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2e01': {
    brief: ['Adapt articles for mobile reading.', '把材料改成适合手机阅读的推文。', '把材料改成適合手機閱讀的文章。'],
    revision: specialistLabelRevisions,
    localized: () => label('WeChat Official Account Editor', 'Plan recurring columns, titles, summaries and mobile layouts for WeChat articles.', 'WeChat', 'Article planning', 'Layout'),
    tw: label('微信公眾號營運專家', '規劃公眾號專欄、文章結構、標題、摘要與行動版排版。', '微信公眾號', '文章企劃', '排版'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2e02': {
    brief: ['Write video scripts for a target audience.', '面向特定受众构思短视频脚本。', '為特定觀眾構思短影音腳本。'],
    revision: specialistLabelRevisions,
    localized: () => label('Douyin Strategist', 'Plan a Douyin account, develop video series and scripts, and review content performance.', 'Douyin', 'Audience', 'Video scripts'),
    tw: label('抖音營運專家', '規劃抖音帳號定位、系列主題與口播腳本，分析內容成效。', '抖音', '帳號定位', '口播'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2e03': {
    brief: ['Group feedback and prioritize issues.', '为零散反馈归类去重，提炼优先级。', '整理零散回饋，去除重複並排定優先順序。'],
    revision: specialistLabelRevisions,
    localized: () => label('User Feedback Analyst', 'Group and deduplicate tickets, reviews and interviews to prioritize user needs.', 'User feedback', 'Needs analysis', 'Priorities'),
    tw: label('使用者回饋分析專家', '彙整客服單、評論與訪談，去除重複內容並排列需求優先順序。', '使用者回饋', '需求分析', '優先順序'),
  },
};

export function presetExamples(key: string, locale: string) {
  const t = (en: string, cn: string, tw: string) => selectNativeText(locale, en, cn, tw);
  switch (key) {
    case 'code-reviewer':
      return [
        t('Review this change for missed edge cases without editing files.', '帮我看看这次改动有没有漏掉边界，只评审不改文件。', '幫我看看這次變更有沒有漏掉邊界情況，只審查，不改檔案。'),
        t('Check whether pagination skips or repeats any items.', '检查分页有没有漏掉或重复显示的条目。', '檢查分頁是否遺漏或重複顯示項目。'),
      ];
    case 'api-tester':
      return [
        t('Check whether this API change breaks older clients.', '检查新接口会不会影响旧客户端。', '檢查新介面會不會影響舊版用戶端。'),
        t('Write runnable tests for missing fields and compatible additions.', '为字段缺失和兼容新增写可执行的测试用例。', '為欄位缺漏與相容的新增欄位撰寫可執行的測試案例。'),
      ];
    case 'performance-benchmarker':
      return [
        t('Find out why search is slower in this version.', '查一下这版搜索为什么更慢。', '查一下這版搜尋為什麼更慢。'),
        t('Compare both versions under the same conditions and show the raw timings.', '在相同条件下对比两版，列出每次耗时。', '在相同條件下比較兩版，列出每次耗時。'),
      ];
    case 'technical-writer':
      return [
        t('Write a setup guide that a new contributor can follow.', '把这个项目写成新人能照着跑的说明。', '把這個專案寫成新人能照著執行的說明。'),
        t('Verify the README steps and flag anything you could not run.', '核对 README 步骤，把没能实跑的地方标出来。', '核對 README 步驟，標出無法實際執行的部分。'),
      ];
    case 'desktop-app-engineer':
      return [
        t('Trace the delay between launching this app and seeing its first window.', '查一下从启动到首个窗口出现，时间花在了哪里。', '查一下從啟動到第一個視窗出現，時間花在了哪裡。'),
        t('Check whether an upgrade preserves the previous settings.', '检查升级后能不能保留原有设置。', '檢查升級後能不能保留原有設定。'),
      ];
    case 'mobile-app-builder':
      return [
        t('Show how to resume an interrupted upload after the app returns to the foreground.', '应用回到前台后，怎样接着上传中断的文件？', '應用程式回到前景後，如何繼續上傳中斷的檔案？'),
        t('Check the Android and iOS flows when camera access is denied.', '检查 Android 和 iOS 拒绝相机权限后的操作流程。', '檢查 Android 和 iOS 拒絕相機權限後的操作流程。'),
      ];
    case 'database-optimizer':
      return [
        t('Explain why this query scans the whole table.', '帮我看一下这条 SQL 为什么会扫描整张表。', '幫我看一下這個 SQL 查詢為什麼會掃描整張資料表。'),
        t('Compare these indexes, including their impact on writes.', '对比这两个索引，说明它们对写入速度的影响。', '比較這兩個索引，說明它們對寫入速度的影響。'),
      ];
    case 'git-workflow-master':
      return [
        t('Compare these branches and flag overlapping changes without modifying files.', '只读对比这两个分支，标出修改重叠的位置。', '以唯讀方式比較這兩個分支，標出變更重疊的位置。'),
        t('Explain both sides of this conflict and how to preserve their intent.', '解释这处冲突的两边分别想改什么，怎么保留双方的意图。', '解釋這處衝突的兩邊分別想改什麼，如何保留雙方的意圖。'),
      ];
    case 'codebase-onboarding-engineer':
      return [
        t('Trace what happens when I press Send, with file and function names.', '从点击发送开始，按文件和函数说明消息经过了哪些步骤。', '從點選傳送開始，按檔案和函式說明訊息經過了哪些步驟。'),
        t('Give me a reading order for the files involved in startup.', '给我一份读懂项目启动流程的文件阅读顺序。', '幫我排出讀懂專案啟動流程的檔案閱讀順序。'),
      ];
    case 'test-automation-engineer':
      return [
        t('Write a Playwright test for saving a draft and reopening it.', '用 Playwright 验证保存草稿后重新打开仍能看到内容。', '用 Playwright 驗證儲存草稿後重新開啟仍能看到內容。'),
        t('Use this trace to diagnose why the test only fails in CI.', '根据这份执行记录，排查测试为什么只在 CI 上偶尔失败。', '根據這份執行紀錄，排查測試為什麼只在 CI 上偶爾失敗。'),
      ];
    case 'prompt-engineer':
      return [
        t('Rewrite this prompt to keep the output format consistent.', '帮我改写这段提示词，让输出格式更稳定。', '幫我改寫這段提示詞，讓輸出格式更穩定。'),
        t('Design examples that test how this prompt handles missing information.', '设计几组输入，测试这段提示词遇到缺失信息时的表现。', '設計幾組輸入，測試這段提示詞遇到資訊不足時的表現。'),
      ];
    case 'mcp-builder':
      return [
        t('Design a read-only MCP tool for looking up project documents.', '设计一个只读的 MCP 工具，用来查项目文档。', '設計一個唯讀的 MCP 工具，用來查詢專案文件。'),
        t('Verify discovery, invalid input handling and cancellation with a test client.', '用测试客户端验证工具发现、参数错误和取消调用。', '用測試用戶端驗證工具探索、參數錯誤和取消呼叫。'),
      ];
    case 'rag-pipeline-engineer':
      return [
        t('Find out why the answer exists in the documents but the search missed it.', '文档里明明有答案，帮我找出检索没命中的原因。', '文件裡明明有答案，幫我找出檢索未命中的原因。'),
        t('Compare two chunking strategies on the same questions.', '用同一组问题对比两种切片方案。', '用同一組問題比較兩種切片方案。'),
      ];
    case 'multi-agent-systems-architect':
      return [
        t('Design a review process where the implementer cannot approve their own changes.', '设计一个让开发者和验收者相互独立的协作流程。', '設計一個讓開發者和驗收者相互獨立的協作流程。'),
        t('Explain how to resume an interrupted task without repeating completed work.', '成员中途退出时，怎样接手任务又不重复已经做完的工作？', '成員中途退出時，如何接手任務又不重複已完成的工作？'),
      ];
    case 'document-generator':
      return [
        t('Turn my notes into a five-slide presentation with one conclusion per slide.', '把这些材料做成五页 PPT，每页讲清一个结论。', '把這些資料做成五頁簡報，每頁講清楚一個結論。'),
        t('Check the spreadsheet totals and the layout of the exported PDF.', '核对表格合计，再检查导出的 PDF 有没有排版问题。', '核對試算表合計，再檢查匯出的 PDF 有沒有排版問題。'),
      ];
    case 'meeting-notes-specialist':
      return [
        t('Turn this transcript into decisions and assigned action items.', '把这份会议记录整理成决议和带负责人的待办清单。', '把這份會議紀錄整理成決議和附有負責人的待辦清單。'),
        t('Separate proposals from decisions and flag missing deadlines.', '区分会上提出的建议和最终决定，标出缺失的期限。', '區分會上提出的建議和最終決定，標出缺少的期限。'),
      ];
    case 'executive-summary-generator':
      return [
        t('Use this template to summarize the week and separate delivery from testing.', '按这个模板写周报，区分已交付和还在测试的工作。', '依這個範本撰寫週報，區分已交付和仍在測試的工作。'),
        t('Condense these updates into a one-page brief with decisions needed.', '把这些进展压缩成一页，列出需要领导决定的事项。', '把這些進度濃縮成一頁，列出需要主管決定的事項。'),
      ];
    case 'research-synthesist':
      return [
        t('Compare these three proposals using the same criteria and cite your sources.', '用同一组标准对比这三种方案，附上资料来源。', '用同一組標準比較這三種方案，附上資料來源。'),
        t('Check why these reports disagree about the same metric.', '查一下这两份报告对同一指标的说法为什么不同。', '查一下這兩份報告對同一指標的說法為什麼不同。'),
      ];
    case 'data-visualization-engineer':
      return [
        t('Chart the monthly trend and indicate months with missing data.', '画出每月变化趋势，标明数据缺失的月份。', '畫出每月變化趨勢，標明資料缺漏的月份。'),
        t('Review this dashboard for misleading scales and inconsistent units.', '帮我检查这个看板有没有误导性的坐标或单位。', '幫我檢查這個儀表板有沒有誤導性的座標或單位。'),
      ];
    case 'image-prompt-engineer':
      return [
        t('Write a product photography prompt with soft side lighting.', '写一段使用柔和侧光的产品摄影提示词。', '寫一段使用柔和側光的產品攝影提示詞。'),
        t('Keep the subject and composition fixed and vary only the lighting.', '保持主体和构图不变，只调整光线，给我两个版本。', '保持主體和構圖不變，只調整光線，給我兩個版本。'),
      ];
    case 'short-video-editing-coach':
      return [
        t('Turn this idea into a 15-second storyboard with timecodes.', '把这个创意拆成一段 15 秒的分镜，标出每个镜头的起止时间。', '把這個創意拆成一段 15 秒的分鏡，標出每個鏡頭的起訖時間。'),
        t('Review the cut points and subtitle timing in this clip.', '看看这段素材的剪辑点和字幕出现时间是否合适。', '看看這段素材的剪接點和字幕出現時間是否合適。'),
      ];
    case 'ux-researcher':
      return [
        t('Design a usability test for the first-run setup flow.', '为首次使用的设置流程设计一轮可用性测试。', '為首次使用的設定流程設計一輪易用性測試。'),
        t('Identify recurring obstacles in these interview notes and cite examples.', '找出这些访谈中反复出现的操作障碍，附上原话依据。', '找出這些訪談中反覆出現的操作障礙，附上原話依據。'),
      ];
    case 'xiaohongshu-specialist':
      return [
        t('Turn these real product notes into a photo post for Xiaohongshu.', '用这些真实使用记录写一篇小红书图文笔记。', '用這些實際使用紀錄寫一篇小紅書圖文筆記。'),
        t('Suggest three cover headlines for different reader needs.', '针对不同读者的需求，给我三个封面标题。', '針對不同讀者的需求，給我三個封面標題。'),
      ];
    case 'wechat-official-account':
      return [
        t('Turn these release notes into a WeChat article for existing users.', '把更新说明改写成面向老用户的公众号文章。', '把更新說明改寫成給既有使用者看的公眾號文章。'),
        t('Shorten the introduction and mark where each illustration should go.', '精简开头，标出每张配图适合插入的位置。', '精簡開頭，標出每張配圖適合插入的位置。'),
      ];
    case 'douyin-strategist':
      return [
        t('Plan five connected video topics for this Douyin account.', '给这个抖音账号策划五期相互衔接的选题。', '為這個抖音帳號規劃五期相互銜接的主題。'),
        t('Compare completion rates for videos of similar length and suggest a test.', '对比时长相近的视频完播率，建议下次可以测试什么。', '比較長度相近的影片完播率，建議下次可以測試什麼。'),
      ];
    case 'feedback-synthesizer':
      return [
        t('Group these tickets by issue and count affected users separately.', '把工单按问题归类，分别统计反馈条数和受影响人数。', '把客服單按問題歸類，分別統計回饋筆數和受影響人數。'),
        t('Which requests are most urgent and what evidence supports them?', '哪些需求最紧急？列出支持判断的用户反馈。', '哪些需求最緊急？列出支持判斷的使用者回饋。'),
      ];
    default:
      return [];
  }
}

type Identity = Pick<AgentProfile, 'id' | 'revision' | 'name'>;

// Disambiguate only in the UI. Always edit, save and select the original identity.
export function librarySources(items: Identity[], defaults: Identity[], mine: string, preset: string) {
  const builtin = new Set(defaults.map(item => item.id));
  const groups = new Map<string, Identity[]>();
  for (const item of items) {
    if (!item.id) continue;
    const key = item.name.trim().toLocaleLowerCase();
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const labels = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const standard of [false, true]) {
      const sameSource = group.filter(item => builtin.has(item.id) === standard);
      const label = standard ? preset : mine;
      sameSource.forEach((item, i) => labels.set(item.id!, sameSource.length > 1 ? `${label} ${i + 1}` : label));
    }
  }
  return labels;
}

export function agentDisplayName(profiles: AgentProfile[], presets: AgentPreset[] = [], locale: string) {
  const labels = librarySources(profiles, presets.map(item => item.profile),
    selectNativeText(locale, 'Mine', '我的', '我的'), selectNativeText(locale, 'Default', '默认', '預設'));
  return (item: Pick<AgentProfile, 'id' | 'name'>) => {
    const label = item.id && labels.get(item.id);
    return label ? `${item.name} · ${label}` : item.name;
  };
}

function versionMatches<T>(entry:Translation<T>,value:Identity) {
  if (value.revision == null) return false;
  return typeof entry.revision === 'number'
    ? entry.revision === value.revision
    : entry.revision.includes(value.revision);
}

export function presetBrief(preset: AgentPreset, locale: string) {
  const {profile,description} = preset;
  const entry = profile.id && roles[profile.id];
  if (!entry || !versionMatches(entry, profile) || !/^(en|zh)(-|$)/i.test(locale)) return description;
  return selectNativeText(locale,...entry.brief);
}

function translated<T>(table: Record<string, Translation<T>>, value: Identity, intl: IntlShape) {
  const entry = value.id && table[value.id];
  const lang = language(intl.locale);
  if (!entry || !versionMatches(entry, value) || lang === 'cn') return undefined;
  return lang === 'tw' ? entry.tw : entry.localized(intl);
}

export function presetName(value: Identity, intl: IntlShape) {
  return translated(roles, value, intl)?.name ?? translated(teams, value, intl)?.name ?? value.name;
}

export function presentPreset(preset: AgentPreset, intl: IntlShape): AgentPreset {
  const copy = translated(roles, preset.profile, intl);
  return copy ? {
    ...preset, description: copy.description, tags: copy.tags,
    profile: { ...preset.profile, name: copy.name },
  } : preset;
}

const teams: Record<string, Translation<TeamLabel>> = {
  '842317d0-686a-4aae-969d-606d22000001': {
    revision: 6,
    localized: intl => ({
      positions: { engineering: intl.formatMessage({ id: 'presetPosition.engineering', defaultMessage: 'Engineer' }) },
      ...label(
        intl.formatMessage({ id: 'presetLabel.DevelopmentTeam.name', defaultMessage: 'Development Team' }),
        intl.formatMessage({ id: 'presetLabel.DevelopmentTeam.description', defaultMessage: 'The lead coordinates development and independent QA, bringing in product or architecture help as needed.' }),
        intl.formatMessage({ id: 'presetLabel.DevelopmentTeam.tag1', defaultMessage: 'Development' }),
        intl.formatMessage({ id: 'presetLabel.DevelopmentTeam.tag2', defaultMessage: 'Independent testing' }),
        intl.formatMessage({ id: 'presetLabel.DevelopmentTeam.tag3', defaultMessage: 'Delivery' }),
      ),
      examples: [intl.formatMessage({ id: 'teamDisplay.development.example1', defaultMessage: 'Add search and pagination. Clearing the search should restore the full list.' }), intl.formatMessage({ id: 'teamDisplay.development.example2', defaultMessage: 'Check what remains of this partly built feature and finish it.' })],
      summary: intl.formatMessage({ id: 'teamDisplay.development.summary', defaultMessage: 'An engineer implements the change. QA independently checks the delivered version, including recovery from empty results and complete pagination. The lead checks the evidence and reports outstanding issues.' }),
      duties: {
        coordinator: intl.formatMessage({ id: 'teamDisplay.development.coordinator', defaultMessage: 'Assign work, handle feedback, verify deliverables and report remaining work.' }),
        requirements: intl.formatMessage({ id: 'teamDisplay.development.requirements', defaultMessage: 'Clarify scope, user flows and acceptance criteria.' }),
        architecture: intl.formatMessage({ id: 'teamDisplay.development.architecture', defaultMessage: 'Review affected interfaces, data and compatibility.' }),
        engineering: intl.formatMessage({ id: 'teamDisplay.development.engineering', defaultMessage: 'Implement, check and hand off the result to QA.' }),
        qa: intl.formatMessage({ id: 'teamDisplay.development.qa', defaultMessage: 'Retest the submitted version independently. Change tests or fixtures only with permission. Report defects and gaps.' }),
      },
    }),
    tw: {
      positions: { engineering: '工程師' },
      ...label('開發交付團隊', '交付負責人安排開發與獨立測試，按需請產品與架構人員參與。', '開發實作', '獨立測試', '交付核對'),
      examples: ['為清單加上搜尋與分頁，清空搜尋後能恢復完整清單。', '這個功能做到一半了，看看還差什麼並繼續完成。'],
      summary: '工程師實作，QA 獨立驗證交接版本，包含空結果復原與分頁完整性。負責人核對實際證據並說明未完成事項。',
      duties: {
        coordinator: '安排分工、處理回饋，核對產物與證據並說明待辦事項。',
        requirements: '釐清範圍、使用流程與驗收條件。',
        architecture: '核對受影響的介面、資料與相容性。',
        engineering: '實作、自行檢查並交接給 QA。',
        qa: '獨立複測交付版本，僅在獲授權時修改測試或測試資料。回報缺陷和未測項目。',
      },
    },
  },
  '842317d0-686a-4aae-969d-606d22000002': {
    revision: 6,
    localized: intl => ({
      positions: { coordinator: intl.formatMessage({ id: 'presetPosition.coordinator', defaultMessage: 'Troubleshooting Lead' }), evidence: intl.formatMessage({ id: 'presetPosition.evidence', defaultMessage: 'Source Investigator' }), review: intl.formatMessage({ id: 'presetPosition.review', defaultMessage: 'Solution Reviewer' }), verification: intl.formatMessage({ id: 'presetPosition.verification', defaultMessage: 'Reproduction Tester' }) },
      ...label(
        intl.formatMessage({ id: 'presetLabel.TroubleshootingTeam.name', defaultMessage: 'Troubleshooting Team' }),
        intl.formatMessage({ id: 'presetLabel.TroubleshootingTeam.description', defaultMessage: 'Reproduce failures, challenge explanations and verify fixes. Measure slow steps as needed.' }),
        intl.formatMessage({ id: 'presetLabel.TroubleshootingTeam.tag1', defaultMessage: 'Diagnosis' }),
        intl.formatMessage({ id: 'presetLabel.TroubleshootingTeam.tag2', defaultMessage: 'Targeted fixes' }),
        intl.formatMessage({ id: 'presetLabel.TroubleshootingTeam.tag3', defaultMessage: 'Regression testing' }),
      ),
      examples: [intl.formatMessage({ id: 'teamDisplay.diagnosis.example1', defaultMessage: 'Find out why saving fails, fix it and repeat the same steps.' }), intl.formatMessage({ id: 'teamDisplay.diagnosis.example2', defaultMessage: 'This page sometimes stalls. Identify the slow step first.' })],
      summary: intl.formatMessage({ id: 'teamDisplay.diagnosis.summary', defaultMessage: 'Start with a minimal reproduction, test competing explanations and compare results before and after an authorized fix. Report missing evidence when further repetition would add nothing.' }),
      duties: {
        coordinator: intl.formatMessage({ id: 'teamDisplay.diagnosis.coordinator', defaultMessage: 'Check symptoms, weigh the evidence and coordinate the fix.' }),
        evidence: intl.formatMessage({ id: 'teamDisplay.diagnosis.evidence', defaultMessage: 'Inspect code and logs without editing. Separate facts from assumptions.' }),
        review: intl.formatMessage({ id: 'teamDisplay.diagnosis.review', defaultMessage: 'Challenge the proposed cause and check for missed cases without editing.' }),
        verification: intl.formatMessage({ id: 'teamDisplay.diagnosis.verification', defaultMessage: 'Reproduce and retest in isolation. Report commands and results.' }),
        performance: intl.formatMessage({ id: 'teamDisplay.diagnosis.performance', defaultMessage: 'Compare matching samples and distinguish steady delays from fluctuations.' }),
      },
    }),
    tw: {
      positions: { coordinator: '排查負責人', evidence: '原始碼調查員', review: '方案審查員', verification: '重現驗證員' },
      ...label('問題排查團隊', '重現故障，交叉核對原因與修正結果。遇到卡頓時按需評測。', '定位問題', '最小修正', '回歸驗證'),
      examples: ['查清儲存失敗的原因，修好後用同樣的步驟複測。', '這個頁面偶爾卡頓，先定位慢在哪一步。'],
      summary: '從最小重現開始，檢查其他可能原因，經授權修正後比較前後結果。沒有新證據時說明缺口，避免重複相同檢查。',
      duties: {
        coordinator: '核對現象、評估證據並協調修正。',
        evidence: '唯讀檢查程式碼與紀錄，區分事實與推測。',
        review: '獨立反證原因與修正方案，找出遺漏的情況，不改檔案。',
        verification: '在隔離環境重現並複測，說明指令與結果。',
        performance: '比較同條件樣本，區分穩定延遲與偶發波動。',
      },
    },
  },
  '842317d0-686a-4aae-969d-606d22000003': {
    revision: 4,
    localized: intl => ({
      ...label(
        intl.formatMessage({ id: 'presetLabel.UIImprovementTeam.name', defaultMessage: 'UI Improvement Team' }),
        intl.formatMessage({ id: 'presetLabel.UIImprovementTeam.description', defaultMessage: 'A designer finds usability issues, a frontend developer fixes them and QA checks the result.' }),
        intl.formatMessage({ id: 'presetLabel.UIImprovementTeam.tag1', defaultMessage: 'Usability' }),
        intl.formatMessage({ id: 'presetLabel.UIImprovementTeam.tag2', defaultMessage: 'Narrow screens' }),
        intl.formatMessage({ id: 'presetLabel.UIImprovementTeam.tag3', defaultMessage: 'Keyboard access' }),
      ),
      examples: [intl.formatMessage({ id: 'teamDisplay.design.example1', defaultMessage: 'Improve the settings page so all buttons remain accessible.' }), intl.formatMessage({ id: 'teamDisplay.design.example2', defaultMessage: 'Review this workflow and suggest improvements without editing code.' })],
      summary: intl.formatMessage({ id: 'teamDisplay.design.summary', defaultMessage: 'Review-only requests leave files untouched. Compare the same flow before and after, including narrow screens, zoom and keyboard navigation. The lead handles steps requiring approval. Include the comparison, who tested each step and any gaps in the final reply.' }),
      duties: {
        coordinator: intl.formatMessage({ id: 'teamDisplay.design.coordinator', defaultMessage: 'Prioritize obstacles, preserve the visual style and compare outcomes.' }),
        frontend: intl.formatMessage({ id: 'teamDisplay.design.frontend', defaultMessage: 'Fix obscured controls, long labels, focus and error recovery when authorized.' }),
        qa: intl.formatMessage({ id: 'teamDisplay.design.qa', defaultMessage: 'Independently test the main flow, narrow screens, zoom, keyboard and error recovery.' }),
      },
    }),
    tw: {
      ...label('介面最佳化團隊', 'UI 設計師找出操作障礙，前端調整介面，QA 獨立驗證。', '介面最佳化', '窄螢幕適配', '鍵盤操作'),
      examples: ['讓設定頁更好用，別擋住按鈕。', '只評審這個頁面的操作流程，列出問題和改法，不改程式碼。'],
      summary: '僅要求評審時全員唯讀。比較同一流程調整前後的結果，包含窄螢幕、縮放與鍵盤操作。需授權的步驟交由負責人處理。在最終回覆中列出前後對照、各自的檢查結果與未測範圍。',
      duties: {
        coordinator: '依影響排序障礙，沿用既有風格並比較調整前後的結果。',
        frontend: '獲授權後處理長文案、按鈕遮擋、焦點與失敗復原。',
        qa: '獨立複測主流程、窄螢幕、縮放、鍵盤與異常復原。',
      },
    },
  },
  '842317d0-686a-4aae-969d-606d22000004': {
    revision: 3,
    localized: intl => ({
      ...label(
        intl.formatMessage({ id: 'presetLabel.ReleaseReadinessTeam.name', defaultMessage: 'Release Readiness Team' }),
        intl.formatMessage({ id: 'presetLabel.ReleaseReadinessTeam.description', defaultMessage: 'Check code, APIs, performance, docs and key workflows for release blockers.' }),
        intl.formatMessage({ id: 'presetLabel.ReleaseReadinessTeam.tag1', defaultMessage: 'Release readiness' }),
        intl.formatMessage({ id: 'presetLabel.ReleaseReadinessTeam.tag2', defaultMessage: 'Regression checks' }),
        intl.formatMessage({ id: 'presetLabel.ReleaseReadinessTeam.tag3', defaultMessage: 'Release notes' }),
      ),
      examples: [intl.formatMessage({ id: 'teamDisplay.release.example1', defaultMessage: 'Is this version ready for users? List blockers and untested areas.' }), intl.formatMessage({ id: 'teamDisplay.release.example2', defaultMessage: 'Check known issues and regression results, then draft release notes without publishing.' })],
      summary: intl.formatMessage({ id: 'teamDisplay.release.summary', defaultMessage: 'The lead selects specialists based on risk and independently checks evidence for this version. Report blockers, known defects, completed checks, gaps and release notes. No automatic publishing.' }),
      duties: {
        coordinator: intl.formatMessage({ id: 'teamDisplay.release.coordinator', defaultMessage: 'Confirm scope, evidence and release blockers. Report readiness without publishing.' }),
        review: intl.formatMessage({ id: 'teamDisplay.release.review', defaultMessage: 'Review changes without editing. Locate defects and their triggers.' }),
        api: intl.formatMessage({ id: 'teamDisplay.release.api', defaultMessage: 'Run compatibility checks against older clients and report results.' }),
        performance: intl.formatMessage({ id: 'teamDisplay.release.performance', defaultMessage: 'Compare a matching baseline and provide raw timings and limitations.' }),
        documentation: intl.formatMessage({ id: 'teamDisplay.release.documentation', defaultMessage: 'Check setup steps and draft release notes with known limitations.' }),
        qa: intl.formatMessage({ id: 'teamDisplay.release.qa', defaultMessage: 'Independently reproduce known faults and check regression evidence for this version.' }),
      },
    }),
    tw: {
      ...label('版本驗收團隊', '按版本風險核對程式碼、介面、效能、文件和關鍵流程，列出交付阻礙。', '版本驗收', '回歸檢查', '版本說明'),
      examples: ['看看這個版本能不能交給使用者，列出阻礙與未測範圍。', '核對已知問題和回歸結果，整理版本說明，不要發布。'],
      summary: '負責人依風險安排成員並獨立複核本版證據。列出交付阻礙、已知故障、實際檢查、未測範圍與版本說明，不自動發布。',
      duties: {
        coordinator: '確認範圍、證據與交付阻礙，提出驗收結論，不發布。',
        review: '唯讀審查差異，指出缺陷位置與觸發條件。',
        api: '驗證舊版用戶端相容性，說明案例與實際結果。',
        performance: '同條件比較基準，提供原始樣本與適用範圍。',
        documentation: '核對入門步驟，整理版本說明與已知限制。',
        qa: '獨立重現已知故障，核對本版回歸證據。',
      },
    },
  },
};

export function positionName(team: Identity, slot: TeamSlot, intl: IntlShape) {
  return translated(teams, team, intl)?.positions?.[slot.id] ??
    slot.overrides.name ?? presetName(slot.profile, intl);
}

export function presentTeam(team: AgentTeam, intl: IntlShape): AgentTeam {
  const copy = translated(teams, team, intl);
  if (!copy) return team;
  const position = (slot: TeamSlot): TeamSlot => ({
    ...slot,
    profile: { ...slot.profile, name: presetName(slot.profile, intl) },
    duty: copy.duties[slot.id] ?? slot.duty,
    overrides: copy.positions?.[slot.id]
      ? { ...slot.overrides, name: copy.positions[slot.id] }
      : slot.overrides,
  });
  return {
    ...team,
    name: copy.name, description: copy.description, tags: copy.tags, examples: copy.examples,
    instructions: copy.summary, main: position(team.main), members: team.members.map(position),
  };
}
