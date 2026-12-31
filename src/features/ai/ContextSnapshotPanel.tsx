import { PanelFrame } from '../shared/PanelFrame';

const responsibilities = [
  '上下文装配器按分层优先级与 token 预算组装角色卡、设定、场景卡与前后文。',
  '上下文快照展示一次调用实际发送内容，带来源标签与 token 计数。',
  '支持逐条增删与保存上下文配置预设；角色卡与知识边界不裁剪。',
] as const;

export function ContextSnapshotPanel() {
  return <PanelFrame title="上下文快照" scope="F8.2–F8.3 上下文装配" responsibilities={responsibilities} />;
}
