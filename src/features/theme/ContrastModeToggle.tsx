import { contrastAttributes, type ContrastMode } from './contrast-mode';

export interface ContrastModeToggleProps {
  readonly mode: ContrastMode;
  readonly onChange: (mode: ContrastMode) => void;
  readonly disabled?: boolean;
}

export function ContrastModeToggle({ mode, onChange, disabled = false }: ContrastModeToggleProps) {
  const attributes = contrastAttributes(mode);
  return (
    <div
      className={`xi-feature-toolbar ${attributes.className}`.trim()}
      data-contrast={attributes['data-contrast']}
      role="group"
      aria-label="高对比度切换"
    >
      <button
        className={`xi-feature-button${mode === 'normal' ? ' xi-feature-button--active' : ''}`}
        type="button"
        aria-pressed={mode === 'normal'}
        disabled={disabled}
        onClick={() => onChange('normal')}
      >
        标准对比度
      </button>
      <button
        className={`xi-feature-button${mode === 'high' ? ' xi-feature-button--active' : ''}`}
        type="button"
        aria-pressed={mode === 'high'}
        disabled={disabled}
        onClick={() => onChange('high')}
      >
        高对比度
      </button>
    </div>
  );
}
