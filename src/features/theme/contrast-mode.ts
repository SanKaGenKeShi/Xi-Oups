export type ContrastMode = "normal" | "high";

export const HIGH_CONTRAST_ATTRIBUTE = "data-contrast";
export const HIGH_CONTRAST_CLASS = "xi-high-contrast";

/** 手动高对比度开关的宿主挂载约定：在根节点同时设置 class 与 data 属性。 */
export function contrastAttributes(mode: ContrastMode): {
  readonly className: string;
  readonly "data-contrast": ContrastMode;
} {
  return {
    className: mode === "high" ? HIGH_CONTRAST_CLASS : "",
    "data-contrast": mode,
  };
}
