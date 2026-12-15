# CodeBuddy 桌面端视觉规范

## Overview

优先让用户认出主操作、当前选项和输入焦点。新页面复用 src/components/ui 下的 Button、Input、Select 和 Dialog。旧页面迁移时保留已有交互、快捷键、权限和用户字体设置。

## Colors

桌面控件颜色集中在 src/styles/main.css，浅色与深色成对维护。页面底色和正文沿用 theme-tokens.ts，外部 MCP 主题协议保持原样。

| 用途 | Tailwind 色名 | 浅色 | 深色 |
| --- | --- | --- | --- |
| 主操作、焦点 | action | #4059c4 | #afc1ff |
| 主操作悬停 | action-hover | #344bad | #c4d1ff |
| 主按钮文字 | on-action | #ffffff | #19254c |
| 选项背景 | choice | #edf2ff | #344368 |
| 已选文字、链接 | choice-text | #304ba9 | #e0e8ff |
| 控件边界 | control-border | #cdd4e0 | #5c6574 |
| 提示和说明 | control-muted | #616d80 | #b6c0d1 |

## Typography

继承应用字体和缩放。以下像素值按 16px 根字号示例，组件用 rem。表单、按钮、说明使用 text-sm，默认 14px、行高 20px。弹窗标题使用 text-lg leading-6 font-semibold，默认 18px、行高 24px。用户内容与代码保留各自的阅读设置。

## Layout

采用 4px 间距刻度。同组按钮间隔 8px，字段标签距输入框 8px，控件左右内边距 12px，弹窗区块间隔 20px，内边距 24px。窄窗口标题保持靠左，操作区纵向排列，主操作在上。

## Elevation & Depth

表单控件用细边界，浮动菜单和弹窗复用 shadow-default。弹窗遮罩使用 dialog-scrim，浅色透明度 28%，深色 56%。

## Shapes

默认控件圆角 8px，菜单 12px，弹窗 16px。图标按钮保留独立点击区域，关闭按钮 32px，图标 16px。

## Components

- Button 每组操作优先保留一个主按钮。取消用 outline，低频操作用 ghost，危险操作沿用 destructive。常用高度 36px，紧凑 32px，大号 40px，24px 仅用于密集工具区。
- Input 与普通 Select 对齐，默认高度 36px。Select 允许内容撑高，智能体选择框最小高度 40px。选中项用浅色底和强调文字，悬停用次级底色。
- Dialog 用标题描述当前动作，说明写用户需要知道的后果。标题右侧为关闭按钮留出空间。键盘焦点要清晰。

## Do's and Don'ts

- 优先使用语义色和现有间距刻度。禁止为统一外观而全局覆盖所有原生按钮、下拉和输入框。
- 迁移自绘控件时检查长文、禁用、键盘、窄窗口、明暗主题和字体缩放。每处视觉修改保留同尺寸、同内容、同状态的前后截图。
- 本轮覆盖公共组件默认外观。页面自绘控件、原生 select、显式覆盖的样式需逐页确认。
