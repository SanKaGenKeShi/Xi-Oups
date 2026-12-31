import type { ReactNode } from 'react';
import './PanelFrame.css';

export interface PanelFrameProps {
  title: string;
  scope: string;
  responsibilities: readonly string[];
  children?: ReactNode;
}

/** 提供统一面板头；只有无内容时才显示职责空状态，去掉骨架阶段的视觉噪声。 */
export function PanelFrame({ title, scope, responsibilities, children }: PanelFrameProps) {
  const hasContent = children !== undefined && children !== null;

  return (
    <section className="feature-panel" aria-label={title}>
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">{title}</h2>
        <p className="feature-panel__scope">{scope}</p>
      </header>
      {hasContent ? (
        children
      ) : responsibilities.length > 0 ? (
        <section className="feature-panel__empty" aria-label="功能范围">
          <h3 className="feature-panel__empty-title">功能范围</h3>
          <ul className="feature-panel__list">
            {responsibilities.map((responsibility) => (
              <li className="feature-panel__item" key={responsibility}>
                {responsibility}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="feature-panel__note">暂无内容。</p>
      )}
    </section>
  );
}
