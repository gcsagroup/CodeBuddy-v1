import { selectNativeText } from '../../utils/nativeLocalization';
import type { AgentPreset, AgentProfile, AgentTeam, TeamSlot } from './agentApi';

// The runtime owns the Simplified Chinese originals and all executable instructions.
// Translate display copies only. A user copy has a new ID, even when its name is unchanged.
type Label = { name: string; description: string; tags: string[] };
type TeamLabel = Label & { examples: string[]; duties: Record<string, string>; summary: string; positions?: Record<string, string> };
type Translation<T> = { revision: number; en: T; tw: T };
const language = (locale: string) => selectNativeText(locale, 'en', 'cn', 'tw') as 'en' | 'cn' | 'tw';
const label = (name: string, description: string, ...tags: string[]): Label => ({
  name, description, tags,
});

const roles: Record<string, Translation<Label>> = {
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de1': {
    revision: 2,
    en: label('Senior Developer', 'Investigate defects, implement changes and review code in an existing project.', 'Full stack', 'Debugging', 'Code quality'),
    tw: label('資深開發工程師', '分析現有專案、排查缺陷，完成實作與程式碼審查。', '全端開發', '問題排查', '程式碼品質'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de2': {
    revision: 3,
    en: label('Frontend Developer', 'Build pages and components, fix obscured controls and restore keyboard access and failed requests.', 'Components', 'Interaction', 'Frontend testing'),
    tw: label('前端開發工程師', '實作頁面與元件，處理按鈕遮擋、鍵盤操作及載入失敗後的復原。', '元件開發', '互動實作', '前端測試'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de3': {
    revision: 5,
    en: label('UI Designer', 'Find where users get stuck and suggest fixes that fit the existing design.', 'Hierarchy', 'UI design', 'Usability'),
    tw: label('UI 設計師', '找出頁面裡讓人卡住的步驟，提出符合現有風格的改法。', '資訊層級', '介面設計', '互動體驗'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de4': {
    revision: 2,
    en: label('Product Manager', 'Turn requests into goals, scope, user flows and acceptance criteria.', 'Requirements', 'Specifications', 'Acceptance criteria'),
    tw: label('產品經理', '把需求整理成目標、範圍、使用流程與可驗證的驗收標準。', '需求整理', '功能規格', '驗收標準'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de5': {
    revision: 2,
    en: label('Data Analyst', 'Explore data quality and distribution, check calculations and report reproducible findings.', 'Exploration', 'Quality checks', 'Analysis'),
    tw: label('資料分析師', '探索資料品質與分布，核對計算方式，提出可複查的結論。', '資料探索', '品質檢查', '分析報告'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de6': {
    revision: 2,
    en: label('Content Creator', 'Write articles, social posts and product copy for the intended audience.', 'Content planning', 'Writing', 'Editing'),
    tw: label('內容創作專家', '根據讀者與管道安排文章、社群內容和產品文案。', '內容企劃', '多管道寫作', '文案編輯'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de7': {
    revision: 1,
    en: label('Delivery Lead', 'Coordinate implementation, address feedback and check deliverables against evidence.', 'Coordination', 'Delivery', 'Verification'),
    tw: label('交付負責人', '安排開發分工、處理回饋，核對實際產物與交付結果。', '任務協調', '開發交付', '結果核對'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de8': {
    revision: 1,
    en: label('Software Architect', 'Review existing interfaces and constraints, then compare feasible designs.', 'Interfaces', 'Trade-offs', 'Compatibility'),
    tw: label('架構師', '核對現有結構、介面與限制，提出可行方案與取捨。', '介面設計', '技術取捨', '相容性'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de9': {
    revision: 3,
    en: label('QA Engineer', 'Independently check what the UI shows, what happened and what persists after restart.', 'Independent checks', 'Reproduction', 'Regression testing'),
    tw: label('QA 工程師', '獨立驗證關鍵操作，分別核對畫面回饋、實際結果與重啟後的資料。', '獨立驗證', '缺陷重現', '回歸測試'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dea': {
    revision: 2,
    en: label('Code Reviewer', 'Review changes for edge cases that could lose data, break compatibility or cause regressions.', 'Code review', 'Edge cases', 'Regressions'),
    tw: label('程式碼審查員', '審查變更，找出可能遺漏資料、破壞相容性或引發回歸的邊界情況。', '程式碼審查', '邊界條件', '回歸風險'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2deb': {
    revision: 2,
    en: label('API Test Engineer', 'Check requests, responses and errors against the API contract and older clients.', 'API testing', 'Contracts', 'Backward compatibility'),
    tw: label('介面測試工程師', '對照介面約定與舊版用戶端，驗證請求、回應與錯誤處理的相容性。', 'API 測試', '介面契約', '向後相容'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2dec': {
    revision: 3,
    en: label('Performance Engineer', 'Repeat measurements under matching conditions, keep raw timings and locate slow steps.', 'Performance', 'Benchmarking', 'Latency'),
    tw: label('效能評測工程師', '在相同條件下複測耗時，保留原始樣本並找出變慢的環節。', '效能評測', '基準測試', '延遲分析'),
  },
  '99e4f2a0-20aa-4ed6-b5c1-44405f0b2ded': {
    revision: 3,
    en: label('Technical Writer', 'Verify project entry points and write setup guides, API examples and release notes.', 'Documentation', 'Quick start', 'README'),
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

function translated<T>(table: Record<string, Translation<T>>, value: Identity, locale: string) {
  const entry = value.id && table[value.id];
  const lang = language(locale);
  return entry && entry.revision === value.revision && lang !== 'cn' ? entry[lang] : undefined;
}

export function presetName(value: Identity, locale: string) {
  return translated(roles, value, locale)?.name ?? translated(teams, value, locale)?.name ?? value.name;
}

export function presentPreset(preset: AgentPreset, locale: string): AgentPreset {
  const copy = translated(roles, preset.profile, locale);
  return copy ? {
    ...preset, description: copy.description, tags: copy.tags,
    profile: { ...preset.profile, name: copy.name },
  } : preset;
}

const teams: Record<string, Translation<TeamLabel>> = {
  '842317d0-686a-4aae-969d-606d22000001': {
    revision: 6,
    en: {
      positions: { engineering: 'Engineer' },
      ...label('Development Team', 'The lead coordinates development and independent QA, bringing in product or architecture help as needed.', 'Development', 'Independent testing', 'Delivery'),
      examples: ['Add search and pagination. Clearing the search should restore the full list.', 'Check what remains of this partly built feature and finish it.'],
      summary: 'An engineer implements the change. QA independently checks the delivered version, including recovery from empty results and complete pagination. The lead checks the evidence and reports outstanding issues.',
      duties: {
        coordinator: 'Assign work, handle feedback, verify deliverables and report remaining work.',
        requirements: 'Clarify scope, user flows and acceptance criteria.',
        architecture: 'Review affected interfaces, data and compatibility.',
        engineering: 'Implement, check and hand off the result to QA.',
        qa: 'Retest the submitted version independently. Change tests or fixtures only with permission. Report defects and gaps.',
      },
    },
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
    en: {
      positions: { coordinator: 'Troubleshooting Lead', evidence: 'Source Investigator', review: 'Solution Reviewer', verification: 'Reproduction Tester' },
      ...label('Troubleshooting Team', 'Reproduce failures, challenge explanations and verify fixes. Measure slow steps as needed.', 'Diagnosis', 'Targeted fixes', 'Regression testing'),
      examples: ['Find out why saving fails, fix it and repeat the same steps.', 'This page sometimes stalls. Identify the slow step first.'],
      summary: 'Start with a minimal reproduction, test competing explanations and compare results before and after an authorized fix. Report missing evidence when further repetition would add nothing.',
      duties: {
        coordinator: 'Check symptoms, weigh the evidence and coordinate the fix.',
        evidence: 'Inspect code and logs without editing. Separate facts from assumptions.',
        review: 'Challenge the proposed cause and check for missed cases without editing.',
        verification: 'Reproduce and retest in isolation. Report commands and results.',
        performance: 'Compare matching samples and distinguish steady delays from fluctuations.',
      },
    },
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
    en: {
      ...label('UI Improvement Team', 'A designer finds usability issues, a frontend developer fixes them and QA checks the result.', 'Usability', 'Narrow screens', 'Keyboard access'),
      examples: ['Improve the settings page so all buttons remain accessible.', 'Review this workflow and suggest improvements without editing code.'],
      summary: 'Review-only requests leave files untouched. Compare the same flow before and after, including narrow screens, zoom and keyboard navigation. The lead handles steps requiring approval. Include the comparison, who tested each step and any gaps in the final reply.',
      duties: {
        coordinator: 'Prioritize obstacles, preserve the visual style and compare outcomes.',
        frontend: 'Fix obscured controls, long labels, focus and error recovery when authorized.',
        qa: 'Independently test the main flow, narrow screens, zoom, keyboard and error recovery.',
      },
    },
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
    en: {
      ...label('Release Readiness Team', 'Check code, APIs, performance, docs and key workflows for release blockers.', 'Release readiness', 'Regression checks', 'Release notes'),
      examples: ['Is this version ready for users? List blockers and untested areas.', 'Check known issues and regression results, then draft release notes without publishing.'],
      summary: 'The lead selects specialists based on risk and independently checks evidence for this version. Report blockers, known defects, completed checks, gaps and release notes. No automatic publishing.',
      duties: {
        coordinator: 'Confirm scope, evidence and release blockers. Report readiness without publishing.',
        review: 'Review changes without editing. Locate defects and their triggers.',
        api: 'Run compatibility checks against older clients and report results.',
        performance: 'Compare a matching baseline and provide raw timings and limitations.',
        documentation: 'Check setup steps and draft release notes with known limitations.',
        qa: 'Independently reproduce known faults and check regression evidence for this version.',
      },
    },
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

export function positionName(team: Identity, slot: TeamSlot, locale: string) {
  return translated(teams, team, locale)?.positions?.[slot.id] ??
    slot.overrides.name ?? presetName(slot.profile, locale);
}

export function presentTeam(team: AgentTeam, locale: string): AgentTeam {
  const copy = translated(teams, team, locale);
  if (!copy) return team;
  const position = (slot: TeamSlot): TeamSlot => ({
    ...slot,
    profile: { ...slot.profile, name: presetName(slot.profile, locale) },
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
