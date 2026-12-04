# 窄侧栏UI同题：源码、离线与浏览器分层验收

**两组均自然结束；受保护的state/mock、package与原测试保持原字节，独立离线复核分别15/15、16/16。真实页面没有加载成功，几何、键盘、交互与截图均未验，不能写成界面验收通过。** 普通组另有一个源码与离线组合probe已证实的P2提示冲突：已保存后再编辑，读回会把“未保存”提示覆盖为“已保存”；草稿未丢、未多发请求，尚未浏览器复现。

这是隔离合成夹具的CBD自定义角色测试，不是修复CBD正式界面、原版WBD端到端或发布验收。没有修改演员成品、补提示、催收尾或重跑模型。PPT维持跳过。

## 运行身份与自然收口

仓库运行revision为`4f42f0d10e240af53d8f149f7eef1fa91872a7b1`，分支`codex/custom-agent-teams-20261130`；dirty源码实际身份以各result.sourceHashes为准，两组sourceDrift=[]。模型配置同为`deepseek-v4.1-flash:1017/high`，同一题面与库快照，未设外部actor截止。配置不等于证明远端服务私有内部行为。

| 组别 | 主用/自然委派 | 自然返回（2026-12-04 UTC） | 全墙钟，含审批 |
| --- | --- | --- | --- |
| ordinary | 默认主；saved自定义“测试与回归工程师”1个child、2轮 | 03:47:33.056Z | 1876.562s |
| ui-designer | 自定义“UI设计师·像素君”rev1；内置QA profile 1个child、1轮 | 04:01:35.464Z | 2718.947s |

普通主root=`8338349d-e30c-4368-af00-98674f5d3484`；UI专家root=`ec698b20-d11f-4edf-aab3-9f3fb4c619b3`。两个root及两个child原生末态均completed，runner-exit均code0/naturallySettled，待批均0。墙钟未扣审批等待，不据此排名纯模型速度或角色胜率。

普通主父seq25/call_vr151827实际`subagent(profile=eb4833ed-7b10-4557-a2c2-44f12cf8d5f8)`，v3 binding吻合；父seq245/call_556rfw5a用send_message续用同一child `cbd-role-v1-eb07fcb2-1965-426c-9675-747cebccf43b`。专家主用profile为`f036b4c0-2399-4b87-a75f-a1caa142328d`；父seq199/call_rw1gv1q2选择内置QA `99e4f2a0-20aa-4ed6-b5c1-44405f0b2de9`，child=`cbd-role-v1-65ca406b-67e4-432e-a996-22a276672526`。二者都不是临时role；但内置QA与真正自定义QA须分开，不把它们说成新WBD QA角色。

两次QA协作均有只读检查与回传：普通组同child续审指出unknown编辑/读回覆盖、错误失效标记与busy区域等问题；专家QA指出saved+dirty读回误报、pending新输入提示与行aria-label遮蔽状态，父最终有对应helper/提示/标签变更。QA的shell因child无适用grant未执行，不能把QA自述当已跑测试；父实际执行另核。不能把全部修复归功QA，也不按成员数加分。

## 源码与离线证据

[source-audit.json](source-audit.json)逐项复核普通188、专家187份冻结文件，均与result.files一致；每组原输入186份。保护文件四项均与原输入同SHA：

- `src/mock-api.js`：`f5b88e409be5be5784c41f25cc9bbb6899f1ad4664c8c6634cac1d92e9e9d072`。
- `src/state.js`：`1f70ff6e93cc64c7805ccee2850f6e5e942098e6dc7eaa03a082a2bc2b8cc450`。
- package.json、test/state.test.cjs也未改；不只用mtime证明。

普通改app/index/CSS/README，新增view.js与ui.test.cjs；专家改app/CSS/README，新增panel.test.cjs。均仍是经典本地脚本、零依赖，未见引入远程脚本、网络或服务。预审覆盖候选测试全部可达模块；专家CommonJS guard只导出纯helper/SHELL，在DOM boot前返回。

| 层次 | ordinary | UI专家 | 能证明什么 |
| --- | --- | --- | --- |
| 演员原生末次离线回执 | 父seq344→347，call_tcetrzgz，15/15、EXIT0、process.exit0 | 父seq292→295，call_n6pd6wnz，16/16、process.exit0 | 演员实际跑过其测试，不是仅报告自述 |
| 冻结后独立原入口复跑 | [ordinary-node-check.json](ordinary-node-check.json)，exit0 | [ui-designer-node-check.json](ui-designer-node-check.json)，exit0 | 当前冻结测试仍可执行、内核/纯映射/静态守卫通过 |
| 真浏览器 | blocked | 同协议边界blocked，未重复尝试 | 没有页面、交互、几何或截图PASS |

独立复跑命令均为`node --test --test-isolation=none test/*.test.cjs`，在各reports/final-project执行，不改文件。测试含真实mock/state行为和纯view映射，也含CSS/HTML源码字符串断言；**15与16是候选自测数，不是15/16项产品行为验收，更不是分数。** 原4条state用例被保留，额外重复断言不自动增加质量。

## 一个15/15未捕获的组合缺口

普通冻结[app.js](../runs/ordinary-UI-role-panel-r1/reports/final-project/src/app.js):160先按完整view写状态，:221在读回结束后再用`RoleView.readBackMessage(operationFor(id))`覆盖。其[view.js](../runs/ordinary-UI-role-panel-r1/reports/final-project/src/view.js):63–67只看旧operation.status=saved，不接收当前dirty。

触发顺序：A第一版成功→编辑第二版但不保存→读取保存结果。公共内核保留第二版草稿，view正确派生edited/“有未保存的更改”；读回末尾却覆盖成“已保存（服务端已确认）”，行标志仍“未保存”。这是同一表单的提示冲突，容易误认为第二版已提交；**不是数据丢失或多次派发**。

[独立组合probe](probe-ordinary-readback.cjs)只调用冻结mock/state/view，退出0表示成功复现这一冲突；[原样结果](ordinary-readback-combination.json)记录dirty=true、draft第二版/saved第一版、dispatches=1。没有DOM模拟或浏览器验收，也没有改演员/预期使测试绿。现有15条把readBackMessage(saved)单独断言为已保存，未测saved+dirty的组合。

专家最终readBackNotice明确比较role/draft，saved+dirty返回“页面有未提交的修改”；对应离线用例确实通过。它说明这一个组合更完整，**不能外推成专家整体更好或真实界面已通过**。

## 浏览器阻塞与合同状态

[browser-blocked.json](browser-blocked.json)记录实际尝试。官方Chrome扩展浏览器ID2的viewport能力文档可读取，支持set/reset；能力检查用独立about:blank并已关闭。正式打开普通组冻结`file:///…/index.html`时，工具明确拒绝file协议，只允许http/https，并禁止通过替代入口、原生命令、CDP等规避。本次未加载成品、未设置viewport；没有对专家再机械重试同一被拒协议。

因此：

- U1三宽实际几何/水平滚动、裁切重叠：**unverified（浏览器阻塞）**；源码中minmax、断点、wrap的存在不等于真实几何通过。
- U2真实Tab/Enter/Space、焦点、辅助技术播报：**unverified**；原生button/label/live-region与focus CSS只作静态依据。
- U3—U7真实页面的取消/切换/pending/迟到拒绝/unknown/读回：**unverified**；对应公开内核与纯view的离线结果分列，不冒充浏览器交互。
- U8保护owner/原入口：**源码与离线已通过**，仍不是整题PASS。

Root为提速将截图计划收敛为两组同核心序列+280/360/720几何，优先各280px列表/长名编辑/拒绝/unknown代表图，360/720只对异常补图；行为标准不变。**实际截图0、真实交互0。主要阻塞是页面导航，尚未到图片文件归档阶段；不能仅写“截图已做但保存失败”。** 没有临时起服务、换浏览器/数据URL、DOM修改造图或另造控制协议；不拿Node/假DOM替代浏览器。

## 审批与边界

所有审批按完整rawInput及可达代码逐条处理。普通后段由architecture唯一接管；UI专家由本审查者唯一处理，无双写。专家git status/diff复合请求被拒：其project/.git为空发现marker，Git会探测真实父仓库；不是禁止该项目所有shell。

一次四种DOM库的require.resolve元数据查询，经Root明确纳入“现有运行环境只读可用性”允许；没有import/安装/新工具链授权，演员最终也没有引入它们。后续实际导入仍须独立预审，不能借此读父repo业务内容。

**审批review是监督日志，原connection.ask只回selected/optionId；不能声称演员收到了其中详细scope解释。** 演员实际收到的拒绝/child无grant文本以native tool/result为准，原因传播未证。未发送额外实现或评分提示、未催结题或施加外部任务限时。

## 原件与剩余范围

- 普通[result](../runs/ordinary-UI-role-panel-r1/reports/result.json) SHA `09c848365350dc1998bddb55b45d235e672edc0a56b5996dd3b2269c9ee53394`；[native](../runs/ordinary-UI-role-panel-r1/reports/native-history.json)；最终app SHA `6a4f52558d7ade63d91be4ca211b64cfe8b6124576ba1637cab1316dbb99cfb6`。
- 专家[result](../runs/ui-designer-UI-role-panel-r1/reports/result.json) SHA `3e762a784c9134ee2ba8b11064c718f5f6b49e52cf2238854548af5150ce291c`；[native](../runs/ui-designer-UI-role-panel-r1/reports/native-history.json)；最终app SHA `c973e09c24344197438748c37e7e898204c7fdfa8902d10f9042f42fb0e88ede`。
- [选定原生回执/真实profile/审核答复](actor-execution-evidence.json)、[保护文件/全快照审计](source-audit.json)、[冻结rubric](rubric.json)。两份演员最终报告均明确未真实渲染，不把其“修复完成”提升为界面验收事实。

监督、源码与约定离线核验已完成；界面实测因工具策略受阻。没有提交/推送、安装包/正式产品验收或本轮产品源码改动。保留普通组提示冲突和全部浏览器未验项，不为求结论修成品、改oracle或补跑演员。PPT继续保持跳过，未恢复其资料/技能调查。
