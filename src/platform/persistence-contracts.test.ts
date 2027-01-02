import { describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { v7 as uuidv7 } from 'uuid';
import {
  AppearanceSettingPayloadSchema,
  ContextPresetStorePayloadSchema,
  KeymapBindingStorePayloadSchema,
  OperationHistoryStorePayloadSchema,
  PersistenceCardTypeSchema,
  SavePersistenceSettingArgsSchema,
  SmartViewStoreDocumentPayloadSchema,
  UsageSummaryStorePayloadSchema,
} from './commands';
import {
  buildPersistenceCardJson,
  deleteTypedPersistenceCard,
  loadTypedPersistenceCard,
  persistenceCardDirectoryByType,
  PlatformCommandValidationError,
  saveTypedPersistenceCard,
} from './tauri-client';

const mockWindow = {
  __TAURI_INTERNALS__: undefined as Record<string, unknown> | undefined,
  __TAURI_EVENT_PLUGIN_INTERNALS__: undefined as Record<string, unknown> | undefined,
  crypto: globalThis.crypto,
};
Object.assign(globalThis, { window: mockWindow });

const projectId = uuidv7();
const stableId = uuidv7();

const emptySmartViewStore = {
  version: 1,
  tagGroups: [{ groupId: stableId, name: '主要角色', tags: ['沈砚', '林清'], color: '#2f6f63' }],
  smartViews: [],
  activeFilter: null,
};

const emptyContextPresetStore = {
  presets: [{
    presetId: stableId,
    name: '长夜录默认',
    fixedSegmentIds: ['layer-viewpoint-full-card'],
    excludedSegmentIds: ['layer-manual-notes'],
    tokenBudget: 4096,
    reservedOutputTokens: 512,
  }],
};

const emptyOperationHistoryStore = {
  entries: [{
    entryId: stableId,
    operationId: stableId,
    projectId,
    rootOperationId: stableId,
    attemptNumber: 1,
    slotId: 'continue-prose',
    providerId: 'deepseek',
    modelId: 'deepseek-chat',
    snapshotId: stableId,
    autonomyLevel: 'L1',
    status: 'completed',
    startedAt: '2026-12-31T12:00:00.000Z',
    finishedAt: '2026-12-31T12:00:05.000Z',
    usage: { inputTokens: 120, outputTokens: 80, cacheWriteTokens: 0, cacheReadTokens: 0, costUsd: 0.001 },
    retryReason: null,
    parentOperationId: null,
    errorMessage: null,
    idempotencyKey: 'idem-1',
  }],
};

const emptyUsageSummaryStore = {
  records: [{
    operationId: stableId,
    projectId,
    slotId: 'continue-prose',
    providerId: 'deepseek',
    modelId: 'deepseek-chat',
    recordedAt: '2026-12-31T12:00:00.000Z',
    inputTokens: 120,
    outputTokens: 80,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    costUsd: 0.001,
    priced: true,
  }],
};

const emptyKeymapStore = {
  bindings: [{ commandId: 'save-scene', label: '保存当前场景', hotkey: 'Mod+S', enabled: true }],
};

const emptyAppearanceSetting = {
  themeName: 'dark',
  contrastMode: 'high',
  fontSize: 16,
  lineHeight: 1.8,
  paperColor: '#1c1f25',
  pageWidth: 960,
};

describe('F1.5/F8.3/F8.10/F12.3/F12.4 持久化契约', () => {
  it('六类持久化卡片类型与目录映射一一对应', () => {
    expect(PersistenceCardTypeSchema.options).toEqual([
      'smart_view_store',
      'context_preset_store',
      'operation_history_store',
      'usage_summary_store',
      'keymap_binding_store',
      'appearance_setting_store',
    ]);
    expect(Object.values(persistenceCardDirectoryByType)).toHaveLength(6);
  });

  it('每类文档 schema 校验合法载荷并拒绝夹带密钥或请求头', () => {
    expect(SmartViewStoreDocumentPayloadSchema.safeParse(emptySmartViewStore).success).toBe(true);
    expect(ContextPresetStorePayloadSchema.safeParse(emptyContextPresetStore).success).toBe(true);
    expect(OperationHistoryStorePayloadSchema.safeParse(emptyOperationHistoryStore).success).toBe(true);
    expect(UsageSummaryStorePayloadSchema.safeParse(emptyUsageSummaryStore).success).toBe(true);
    expect(KeymapBindingStorePayloadSchema.safeParse(emptyKeymapStore).success).toBe(true);
    expect(AppearanceSettingPayloadSchema.safeParse(emptyAppearanceSetting).success).toBe(true);

    expect(SmartViewStoreDocumentPayloadSchema.safeParse({ ...emptySmartViewStore, apiKey: 'sk-leak' }).success).toBe(false);
    expect(ContextPresetStorePayloadSchema.safeParse({ ...emptyContextPresetStore, authorization: 'Bearer sk-leak' }).success).toBe(false);
    expect(OperationHistoryStorePayloadSchema.safeParse({
      ...emptyOperationHistoryStore,
      entries: [{ ...emptyOperationHistoryStore.entries[0], secret: 'sk-leak' }],
    }).success).toBe(false);
    expect(UsageSummaryStorePayloadSchema.safeParse({
      ...emptyUsageSummaryStore,
      records: [{ ...emptyUsageSummaryStore.records[0], apiKey: 'sk-leak' }],
    }).success).toBe(false);
    expect(AppearanceSettingPayloadSchema.safeParse({ ...emptyAppearanceSetting, contrastMode: 'invalid' }).success).toBe(false);
  });

  it('拒绝固定段与排除段重叠及非法 settingKey', () => {
    expect(ContextPresetStorePayloadSchema.safeParse({
      presets: [{ ...emptyContextPresetStore.presets[0], excludedSegmentIds: ['layer-viewpoint-full-card'] }],
    }).success).toBe(false);
    expect(SavePersistenceSettingArgsSchema.safeParse({
      projectId,
      cardType: 'context_preset_store',
      settingKey: '../escape',
      document: emptyContextPresetStore,
    }).success).toBe(false);
  });

  it('saveTypedPersistenceCard 按类型校验并映射为 save_world_card 卡片 JSON', async () => {
    clearMocks();
    const calls: Array<{ command: string; args: Record<string, unknown> | undefined }> = [];
    mockIPC((command, args) => {
      calls.push({ command, args: args as Record<string, unknown> | undefined });
      return {
        cardType: 'smart_view_store',
        cardId: 'default',
        relativePath: 'settings/persistence/smart-view-store/default.json',
        version: 1,
        eventId: stableId,
      };
    });

    const saved = await saveTypedPersistenceCard({
      projectId,
      cardType: 'smart_view_store',
      settingKey: 'default',
      document: emptySmartViewStore,
    });
    expect(saved.cardType).toBe('smart_view_store');
    expect(calls[0]).toEqual({
      command: 'save_world_card',
      args: {
        projectId,
        cardType: 'smart_view_store',
        cardJson: { settingKey: 'default', cardType: 'smart_view_store', document: emptySmartViewStore },
      },
    });

    await expect(saveTypedPersistenceCard({
      projectId,
      cardType: 'smart_view_store',
      settingKey: 'default',
      document: { ...emptySmartViewStore, apiKey: 'sk-leak' },
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(calls).toHaveLength(1);
  });

  it('loadTypedPersistenceCard 与 deleteTypedPersistenceCard 按卡片类型与 settingKey 定位', async () => {
    clearMocks();
    const calls: Array<{ command: string; args: Record<string, unknown> | undefined }> = [];
    mockIPC((command, args) => {
      calls.push({ command, args: args as Record<string, unknown> | undefined });
      if (command === 'load_project_cards') {
        return {
          projectId,
          cards: [{
            cardType: 'appearance_setting_store',
            cardId: 'default',
            relativePath: 'settings/persistence/appearance-setting-store/default.json',
            content: { settingKey: 'default', cardType: 'appearance_setting_store', document: emptyAppearanceSetting },
          }],
        };
      }
      return {
        cardType: 'appearance_setting_store',
        cardId: 'default',
        relativePath: 'settings/persistence/appearance-setting-store/default.json',
        version: 2,
        eventId: stableId,
        deleted: true,
      };
    });

    expect(await loadTypedPersistenceCard({
      projectId,
      cardType: 'appearance_setting_store',
      settingKey: 'default',
    })).toEqual(emptyAppearanceSetting);
    expect(await deleteTypedPersistenceCard({
      projectId,
      cardType: 'appearance_setting_store',
      settingKey: 'default',
    })).toBe(true);
    expect(calls).toEqual([
      { command: 'load_project_cards', args: { projectId } },
      {
        command: 'delete_card',
        args: { projectId, cardType: 'appearance_setting_store', cardId: 'default' },
      },
    ]);
  });

  it('buildPersistenceCardJson 拒绝非法文档', () => {
    expect(() => buildPersistenceCardJson('keymap_binding_store', 'default', { apiKey: 'sk-leak' }))
      .toThrow(PlatformCommandValidationError);
    expect(buildPersistenceCardJson('keymap_binding_store', 'default', emptyKeymapStore))
      .toEqual({ settingKey: 'default', cardType: 'keymap_binding_store', document: emptyKeymapStore });
  });
});
