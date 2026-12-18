import type { IntlShape } from 'react-intl';
import { selectNativeText } from '../../utils/nativeLocalization';
import type { AgentPreset, AgentProfile, AgentTeam, TeamSlot } from './agentApi';

// The runtime owns the Simplified Chinese originals and all executable instructions.
// Translate display copies only. A user copy has a new ID, even when its name is unchanged.
type Label = { name: string; description: string; tags: string[] };
type TeamLabel = Label & { examples: string[]; duties: Record<string, string>; summary: string; positions?: Record<string, string> };
type Translation<T> = { revision: number; localized: (intl: IntlShape) => T; tw: T };
const language = (locale: string) => selectNativeText(locale, 'en', 'cn', 'tw') as 'en' | 'cn' | 'tw';
const label = (name: string, description: string, ...tags: string[]): Label => ({
  name, description, tags,
});

const roles: Record<string, Translation<Label>> = {
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de1': {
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
    default:
      return [];
  }
}

type Identity = Pick<AgentProfile, 'id' | 'revision' | 'name'>;

function translated<T>(table: Record<string, Translation<T>>, value: Identity, intl: IntlShape) {
  const entry = value.id && table[value.id];
  const lang = language(intl.locale);
  if (!entry || entry.revision !== value.revision || lang === 'cn') return undefined;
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
