# 工作区复验错误用例的异步观察时点

## 结论

本次输入框可见性断言失败不是新增共享活动行引起，也不是 grid 或 jsdom 把 `hidden` 解析错。已有测试在子组件错误提示出现后，立即断言由父组件控制的输入框也已隐藏，跨组件 effect 提交尚未完成。

未修改任何产品或正式测试源码。所有探针仅在本目录，通过 Vite pre-transform loader 临时替换加载内容，真实文件未回滚/覆盖。

## 对照证据

| 加载内容 | 原不可见断言 | 结果 |
|---|---|---|
| 当前 BaseChat + 当前测试，仅插入 DOM 观察 | 立即检查 | exit 1，同一失败 |
| 活动区 JSX 仅替换回 HEAD 的旧布局 | 立即检查 | exit 1，同一失败 |
| BaseChat.tsx 与 readonly 测试均完整使用 HEAD `4f42f0d1` 内容（无新 mock/import/共享行） | 立即检查 | exit 1，同一失败 |
| 当前内容，在错误提示后 flush 一次 React async act | 保留原 `queryByRole(...) === null` 及原后续断言 | exit 0，1/1 通过 |

失败时 DOM 祖先 `hidden=false`、display:block，证明真实属性还没提交；并非 Testing Library 漏掉已设的 hidden。

## 机制

`CodeProWorkspaceReconfirmation` 持有自己的 `inspecting` 与错误状态；异步检查失败时先设置错误，finally 结束 inspecting，因此它能先渲染 alert。其 `useEffect` 再用 `onBusyChange(false)` 通知 BaseChat 更新 `workspaceInspecting`。父级随后计算 `loadingHistory=false`，才将 composer 的 `hidden` 从 false 改为 true。

探针状态顺序：

1. 父级：workspaceInspecting=true，loadingHistory=true，hidden=false。
2. 子级 effect：inspecting=false、confirming=false，调用 onBusyChange(false)。
3. 父级下一次提交：workspaceInspecting=false，loadingHistory=false，hidden=true。

`findByRole('alert')` 只保证步骤 2 附近的子级 DOM 已出现，不保证步骤 3 已提交。期间 textarea 始终 disabled，工作区未确认始终阻止提交。

## 最小修正建议

保留测试原有严格合同，只将输入框不可见断言等待至相应父级结果提交：

```tsx
await waitFor(() => {
  expect(screen.queryByRole('textbox', { name: 'Compose message' })).toBeNull();
});
```

这不是把不可见改成 disabled，也不应加任意 sleep 或修改 CSS/权限逻辑。正式修改及统一回归由 root 决定。本诊断只证明现有异步前提，不声称旧桌面视觉表现或当前整体验收通过。

## 记录

- `readonly-probe-current.log`
- `readonly-probe-baseline.log`
- `readonly-probe-full-head.log`
- `readonly-probe-flush.log`
- `readonly-probe-trace.log`
- `readonly-probe.config.mts` 及加载模式 JSON：仅隔离探针，不提交。
