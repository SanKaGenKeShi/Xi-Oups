import {
  APPEARANCE_ALERT_CODE_LABELS,
  APPEARANCE_ALERT_KIND_LABELS,
  type AppearanceAlert,
} from "../../core/character-extra";

export { APPEARANCE_ALERT_CODE_LABELS, APPEARANCE_ALERT_KIND_LABELS };

/** 提醒文案只做只读派生展示，不改动角色卡或正文真源。 */
export function formatAppearanceAlert(alert: AppearanceAlert): string {
  const label = APPEARANCE_ALERT_CODE_LABELS[alert.code];
  return `${label}：${alert.message}`;
}

export function formatAppearanceAlerts(alerts: readonly AppearanceAlert[]): string[] {
  return alerts.map((alert) => formatAppearanceAlert(alert));
}
