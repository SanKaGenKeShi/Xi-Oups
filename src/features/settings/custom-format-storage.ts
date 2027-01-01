import { validateCustomFormat, type CustomFormat } from '../../core/manuscript/custom-format-schema';
import { createLocalStorageAdapter, type WorkspaceStorageAdapter } from '../app-state/workspace-persistence';

export const CUSTOM_FORMAT_STORAGE_KEY = 'xiopus.custom-format.v1';

export interface CustomFormatStorageResult {
  readonly format: CustomFormat | null;
  readonly issues: readonly string[];
}

export function loadCustomFormat(
  storage: WorkspaceStorageAdapter,
  key: string = CUSTOM_FORMAT_STORAGE_KEY,
): CustomFormatStorageResult {
  const rawText = storage.getItem(key);
  if (rawText === null) {
    return { format: null, issues: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    return {
      format: null,
      issues: [error instanceof Error ? `JSON 语法错误：${error.message}` : 'JSON 语法错误'],
    };
  }
  const validation = validateCustomFormat(parsed);
  if (!validation.success || validation.format === null) {
    return {
      format: null,
      issues: validation.issues.map((issue) => (issue.path.length > 0 ? `${issue.path}：${issue.message}` : issue.message)),
    };
  }
  return { format: validation.format, issues: [] };
}

export function saveCustomFormat(
  storage: WorkspaceStorageAdapter,
  input: unknown,
  key: string = CUSTOM_FORMAT_STORAGE_KEY,
): CustomFormatStorageResult {
  const validation = validateCustomFormat(input);
  if (!validation.success || validation.format === null) {
    return {
      format: null,
      issues: validation.issues.map((issue) => (issue.path.length > 0 ? `${issue.path}：${issue.message}` : issue.message)),
    };
  }
  storage.setItem(key, JSON.stringify(validation.format));
  return { format: validation.format, issues: [] };
}

export function resolveCustomFormatStorage(): WorkspaceStorageAdapter | null {
  return createLocalStorageAdapter();
}
