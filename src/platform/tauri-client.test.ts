import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { v7 as uuidv7 } from 'uuid';
import {
  AI_STATUS_EVENT_NAME,
  EXTERNAL_SCENE_CHANGE_EVENT_NAME,
  PLATFORM_COMMAND_NAMES,
  type AiStreamCompletion,
  type ExternalSceneChangeEvent,
  type PlatformCommandName,
} from './commands';
import {
  cancelOperation,
  getPendingAiOperationIds,
  isPendingAiOperation,
  startAiStream,
} from './ai-stream';
import {
  invokePlatformCommand,
  listenExternalSceneChanges,
  platformClient,
  PlatformCommandValidationError,
} from './tauri-client';

const projectId = uuidv7();
const sceneId = uuidv7();
const hitId = uuidv7();
const operationId = uuidv7();
const snapshotId = uuidv7();
const importPreviewId = uuidv7();
const timestamp = '2026-12-31T12:00:00.000Z';
const projectDirectory = 'D:/文稿/长夜录';
const sceneRelativePath = 'scenes/003-夜雨.md';
const trashId = uuidv7();
const contentHash = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6';
const manifestHash = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const mockWindow = {
  __TAURI_INTERNALS__: undefined as Record<string, unknown> | undefined,
  __TAURI_EVENT_PLUGIN_INTERNALS__: undefined as Record<string, unknown> | undefined,
  crypto: globalThis.crypto,
};
Object.assign(globalThis, { window: mockWindow });

function deliverChannelMessage(channelId: number, payload: unknown, index = 0): void {
  const internals = mockWindow.__TAURI_INTERNALS__ as {
    runCallback: (callbackId: number, envelope: unknown) => void;
  };
  internals.runCallback(channelId, { index, message: payload });
}

const sampleResults: Record<PlatformCommandName, unknown> = {
  load_project_cards: { projectId, cards: [] },
  save_character_card: { cardType: 'character', cardId: projectId, relativePath: 'characters/card.json', version: 1, eventId: projectId },
  save_scene_card: { cardType: 'scene', cardId: projectId, relativePath: 'outline/cards/card.json', version: 1, eventId: projectId },
  save_world_card: { cardType: 'item', cardId: projectId, relativePath: 'settings/item/card.json', version: 1, eventId: projectId },
  delete_card: { cardType: 'item', cardId: projectId, relativePath: 'settings/item/card.json', version: 2, eventId: projectId, deleted: true },
  check_backend_connection: { connected: true, backendVersion: '0.1.0' },
  fetch_sqlite_compile_options: ['ENABLE_FTS5'],
  load_scene_text: '沈砚把茶杯放在桌上。',
  save_scene_text: 'a1b2c3',
  list_projects: [
    {
      projectId,
      title: '长夜录',
      creationMode: 'novel',
      projectDirectory: projectDirectory,
      defaultFormatPresetId: 'novel-default',
      updatedAt: timestamp,
    },
  ],
  create_project: {
    projectId,
    title: '长夜录',
    creationMode: 'novel',
    projectDirectory: projectDirectory,
    defaultFormatPresetId: 'novel-default',
  },
  search_manuscript: {
    hits: [
      {
        hitId,
        sceneId,
        scope: 'manuscript',
        matchedText: '沈砚',
        snippet: '沈砚把茶杯放在桌上。',
        startUtf16Offset: 0,
        endUtf16Offset: 2,
        replacementPreview: '林清',
      },
    ],
    totalCount: 1,
  },
  replace_manuscript: {
    undoSnapshotId: snapshotId,
    replacedCount: 1,
    affectedSceneIds: [sceneId],
  },
  import_external_manuscript: {
    importPreviewId,
    detectedEncoding: 'utf-8',
    nodes: [
      {
        levelKind: 'scene',
        displayTitle: '第三章·夜雨',
        sourcePathHint: '第一卷/第三章·夜雨.md',
        characterCount: 128,
      },
    ],
    applied: false,
  },
  fetch_word_count: {
    buckets: [
      {
        nodeId: sceneId,
        displayTitle: '第三章·夜雨',
        proseCount: 120,
        dialogueCount: 48,
        annotationCount: 6,
        totalCount: 174,
      },
    ],
    totalCount: 174,
  },
  create_snapshot: {
    snapshot_id: snapshotId,
    content_hash: 'a1b2c3',
    deduplicated: false,
    created_at: timestamp,
  },
  restore_snapshot: 1,
  start_ai_operation: { operationId, accepted: true },
  cancel_ai_operation: { operationId, cancelled: true },
  load_project_structure: [
    {
      nodeId: sceneId,
      parentNodeId: null,
      levelKind: 'scene',
      displayTitle: '第三章·夜雨',
      summary: '沈砚与林清夜谈',
      status: 'draft',
      narrativeOrder: 3,
      sceneFileRelativePath: sceneRelativePath,
    },
  ],
  save_project_structure: 3,
  list_project_snapshots: [
    {
      snapshotId: snapshotId,
      sceneId: sceneId,
      sceneTitle: '第三章·夜雨',
      label: '定稿前',
      reason: 'before_ai_acceptance',
      isLocked: false,
      createdAt: timestamp,
      version: 7,
    },
  ],
  export_manuscript_file: 'D:/导出/长夜录.md',
  export_manuscript_file_bytes: 'D:/导出/长夜录.docx',
  list_draft_recovery_candidates: [
    {
      projectId,
      sceneRelativePath: sceneRelativePath,
      markedAt: timestamp,
      status: 'modified',
      currentHash: contentHash,
      markerHash: '1111',
    },
  ],
  apply_snapshot_retention_policy: {
    removedCount: 2,
    remainingCount: 8,
    removedSnapshotIds: [snapshotId],
  },
  set_snapshot_lock: true,
  clear_dirty_marker: true,
  create_card_snapshot: {
    manifestHash,
    fileCount: 3,
  },
  restore_card_snapshot: {
    manifestHash,
    fileCount: 2,
    beforeRestoreManifestHash: manifestHash,
  },
  list_project_event_log: [
    {
      eventId: snapshotId,
      entityId: sceneId,
      entityType: 'scene',
      version: 1,
      occurredAt: timestamp,
      source: 'human',
      autonomyLevel: 'L1',
      adoptionStatus: 'accepted',
      sourceOperationId: operationId,
      summary: '保存场景正文',
    },
  ],
  get_scheduled_checkpoint_policy: {
    enabled: false,
    intervalMinutes: 15,
    onlyWhenSceneDirty: true,
    excludeLockedSnapshots: true,
  },
  set_scheduled_checkpoint_policy: {
    enabled: true,
    intervalMinutes: 10,
    onlyWhenSceneDirty: true,
    excludeLockedSnapshots: false,
  },
  save_printable_html_payload: {
    outputPath: 'D:/导出/长夜录.html',
    htmlBytes: 128,
    producedPdf: false,
  },
  print_printable_html: true,
  archive_project_backup: 'D:/备份/长夜录.zip',
  check_index_integrity: { consistent: true, discrepancyCount: 0, detail: '索引与正文一致' },
  set_provider_secret: { providerId: 'deepseek', status: 'configured' },
  delete_provider_secret: { providerId: 'deepseek', status: 'missing' },
  get_provider_secret_status: { providerId: 'deepseek', status: 'configured', fingerprint: 'fp-1234' },
  list_unclean_drafts: [
    {
      projectId,
      sceneRelativePath,
      contentHash: 'a1b2c3',
      markedAt: timestamp,
    },
  ],
  list_trash_entries: [
    {
      trash_id: trashId,
      project_id: projectId,
      original_relative_path: sceneRelativePath,
      trashed_relative_path: `.trash/trashed-${trashId}.md`,
      content_hash: contentHash,
      deleted_at: timestamp,
      reference_impact: {
        referencing_card_paths: ['characters/沈砚.json'],
        referencing_scene_paths: ['scenes/001-候船室.md'],
        referencing_scene_card_paths: ['outline/cards/夜雨.json'],
      },
    },
  ],
  soft_delete_scene: {
    trash_id: trashId,
    project_id: projectId,
    original_relative_path: sceneRelativePath,
    trashed_relative_path: `.trash/trashed-${trashId}.md`,
    content_hash: contentHash,
    deleted_at: timestamp,
    reference_impact: {
      referencing_card_paths: [],
      referencing_scene_paths: [],
      referencing_scene_card_paths: [],
    },
  },
  restore_from_trash: {
    trash_id: trashId,
    project_id: projectId,
    original_relative_path: sceneRelativePath,
    trashed_relative_path: `.trash/trashed-${trashId}.md`,
    content_hash: contentHash,
    deleted_at: timestamp,
    reference_impact: {
      referencing_card_paths: [],
      referencing_scene_paths: [],
      referencing_scene_card_paths: [],
    },
  },
  purge_expired_trash: { removedCount: 1, remainingCount: 2, removedTrashIds: [trashId] },
  check_external_scene_changes: [
    {
      projectDirectory,
      relativePath: sceneRelativePath,
      expectedContentHash: contentHash,
      observedContentHash: null,
      status: 'missing',
    },
  ],
  test_provider_connection: {
    connected: true,
    providerId: 'deepseek',
    statusMessage: '连接正常',
    latencyMs: 128,
  },
  load_persistence_setting: { version: 1, tagGroups: [], smartViews: [], activeFilter: null },
  save_persistence_setting: { version: 1, tagGroups: [], smartViews: [], activeFilter: null },
  delete_persistence_setting: true,
};

function installCommandRecorder(): {
  recordedCalls: Array<{ command: string; args: Record<string, unknown> | undefined }>;
} {
  const recordedCalls: Array<{ command: string; args: Record<string, unknown> | undefined }> = [];
  mockIPC((command, args) => {
    recordedCalls.push({
      command,
      args: args as Record<string, unknown> | undefined,
    });
    return sampleResults[command as PlatformCommandName];
  }, { shouldMockEvents: true });
  return { recordedCalls };
}

beforeEach(() => {
  clearMocks();
});

afterEach(() => {
  clearMocks();
});

describe('IPC 命令契约与入参校验', () => {
  it('全部声明命令均有入参与返回 schema', () => {
    expect(PLATFORM_COMMAND_NAMES).toHaveLength(50);
  });

  it('按命令名发送参数并返回经校验的结果', async () => {
    const { recordedCalls } = installCommandRecorder();

    const loaded = await platformClient.loadSceneText({
      projectDirectory,
      sceneRelativePath,
    });
    expect(loaded).toBe('沈砚把茶杯放在桌上。');
    expect(recordedCalls[0]).toEqual({
      command: 'load_scene_text',
      args: { projectDirectory, sceneRelativePath },
    });
  });

  it('保存场景文本时透传纯文本与中文相对路径', async () => {
    const { recordedCalls } = installCommandRecorder();

    const saved = await platformClient.saveSceneText({
      projectDirectory,
      projectId,
      sceneId,
      sceneRelativePath,
      text: '沈砚推开门。',
    });
    expect(saved).toBe('a1b2c3');
    expect(recordedCalls[0].args).toEqual({
      projectDirectory,
      projectId,
      sceneId,
      sceneRelativePath,
      text: '沈砚推开门。',
    });
  });

  it('场景文本入参缺少字段时抛入参校验错误且不发 IPC', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(
      invokePlatformCommand('load_scene_text', { projectDirectory } as never),
    ).rejects.toMatchObject({
      name: 'PlatformCommandValidationError',
      direction: 'args',
      commandName: 'load_scene_text',
    });
    expect(recordedCalls).toHaveLength(0);
  });

  it('严格 schema 拒绝附带 apiKey 或 Authorization 的入参', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(
      invokePlatformCommand('start_ai_operation', {
        operationId,
        projectId,
        providerId: 'openai-compatible',
        taskKind: 'continue_writing',
        prompt: '续写下一段',
        onChunkCallbackId: 1,
        apiKey: 'sk-secret',
        Authorization: 'Bearer sk-secret',
      } as never),
    ).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);
  });

  it('拒绝非法 UUID 与越界检索数量', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(
      platformClient.searchManuscript({ projectId: '不是UUID', query: '沈砚' }),
    ).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(
      platformClient.searchManuscript({ projectId, query: '沈砚', limit: 500 }),
    ).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);
  });

  it('主进程返回含密钥字段时按返回契约拒绝且不暴露密钥', async () => {
    mockIPC(() => ({
      connected: true,
      backendVersion: '0.1.0',
      apiKey: 'sk-should-not-cross-ipc',
    }));

    await expect(platformClient.checkBackendConnection()).rejects.toMatchObject({
      direction: 'result',
      commandName: 'check_backend_connection',
    });
  });

  it('create_project 返回 camelCase 摘要且不接受 snake_case 键', async () => {
    const { recordedCalls } = installCommandRecorder();

    const created = await platformClient.createProject({
      title: '长夜录',
      creationMode: 'novel',
      parentDirectory: 'D:/文稿',
    });
    expect(created).toEqual({
      projectId,
      title: '长夜录',
      creationMode: 'novel',
      projectDirectory,
      defaultFormatPresetId: 'novel-default',
    });
    expect(recordedCalls[0].args).toEqual({
      title: '长夜录',
      creationMode: 'novel',
      parentDirectory: 'D:/文稿',
    });

    mockIPC(() => ({
      project_id: projectId,
      title: '长夜录',
      creation_mode: 'novel',
      project_directory: projectDirectory,
    }));
    await expect(platformClient.createProject({
      title: '长夜录',
      creationMode: 'novel',
      parentDirectory: 'D:/文稿',
    })).rejects.toMatchObject({ direction: 'result', commandName: 'create_project' });
  });

  it('校验所有 14 个命令的调用与返回', async () => {
    const { recordedCalls } = installCommandRecorder();

    await platformClient.checkBackendConnection();
    await platformClient.fetchSqliteCompileOptions();
    await platformClient.listProjects();
    await platformClient.createProject({
      title: '长夜录',
      creationMode: 'novel',
      parentDirectory: 'D:/文稿',
    });
    await platformClient.searchManuscript({ projectId, query: '沈砚' });
    await platformClient.replaceManuscript({
      projectId,
      hitIds: [hitId],
      replacementText: '林清',
    });
    await platformClient.importExternalManuscript({
      projectId,
      sourcePath: 'D:/导入/第一卷/第三章·夜雨.md',
      format: 'markdown',
    });
    await platformClient.fetchWordCount({ projectId, granularity: 'book' });
    await platformClient.createSnapshot({
      projectDirectory,
      projectId,
      sceneId,
      label: '定稿前',
      reason: 'before_ai_acceptance',
    });
    await platformClient.restoreSnapshot({
      projectDirectory,
      projectId,
      snapshotId,
    });
    await platformClient.startAiOperation({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '续写',
      onChunkCallbackId: 7,
    });
    await platformClient.cancelOperation(operationId);
    await platformClient.loadProjectStructure({ projectId });
    await platformClient.saveProjectStructure({ projectId, nodes: [] });
    await platformClient.listProjectSnapshots({ projectId });
    await platformClient.exportManuscriptFile({
      targetPath: 'D:/导出/长夜录.md',
      content: '沈砚把茶杯放在桌上。',
    });
    await platformClient.exportManuscriptFileBytes({
      targetPath: 'D:/导出/长夜录.docx',
      contentBase64: 'UEsDBAoAAAA=',
    });
    await platformClient.listDraftRecoveryCandidates({ dataDirectory: 'D:/应用数据/XiOpus' });
    await platformClient.clearDirtyMarker({ sceneRelativePath });
    await platformClient.applySnapshotRetentionPolicy({ projectId });
    await platformClient.setSnapshotLock({ projectId, snapshotId, locked: true });
    await platformClient.createCardSnapshot({ projectId });
    await platformClient.restoreCardSnapshot({ projectId, manifestHash });
    await platformClient.listProjectEventLog({ projectId, limit: 10 });
    await platformClient.getScheduledCheckpointPolicy({});
    await platformClient.setScheduledCheckpointPolicy({ enabled: true, intervalMinutes: 10 });
    await platformClient.archiveProjectBackup({
      projectId,
      targetPath: 'D:/备份/长夜录.zip',
    });
    await platformClient.checkIndexIntegrity({ projectId });
    await platformClient.setProviderSecret({ providerId: 'deepseek', secret: 'sk-local-secret' });
    await platformClient.deleteProviderSecret({ providerId: 'deepseek' });
    await platformClient.getProviderSecretStatus({ providerId: 'deepseek' });
    await platformClient.listUncleanDrafts({ dataDirectory: 'D:/应用数据/XiOpus' });
    await platformClient.listTrashEntries({ projectId });
    await platformClient.softDeleteScene({ projectId, originalRelativePath: sceneRelativePath });
    await platformClient.restoreFromTrash({ projectId, trashId });
    await platformClient.purgeExpiredTrash({ projectId });
    await platformClient.checkExternalSceneChanges({
      projectDirectory,
      expectedHashes: { [sceneRelativePath]: contentHash },
    });
    await platformClient.testProviderConnection({ providerId: 'deepseek' });

    expect(recordedCalls.map((call) => call.command)).toEqual([
      'check_backend_connection',
      'fetch_sqlite_compile_options',
      'list_projects',
      'create_project',
      'search_manuscript',
      'replace_manuscript',
      'import_external_manuscript',
      'fetch_word_count',
      'create_snapshot',
      'restore_snapshot',
      'start_ai_operation',
      'cancel_ai_operation',
      'load_project_structure',
      'save_project_structure',
      'list_project_snapshots',
      'export_manuscript_file',
      'export_manuscript_file_bytes',
      'list_draft_recovery_candidates',
      'clear_dirty_marker',
      'apply_snapshot_retention_policy',
      'set_snapshot_lock',
      'create_card_snapshot',
      'restore_card_snapshot',
      'list_project_event_log',
      'get_scheduled_checkpoint_policy',
      'set_scheduled_checkpoint_policy',
      'archive_project_backup',
      'check_index_integrity',
      'set_provider_secret',
      'delete_provider_secret',
      'get_provider_secret_status',
      'list_unclean_drafts',
      'list_trash_entries',
      'soft_delete_scene',
      'restore_from_trash',
      'purge_expired_trash',
      'check_external_scene_changes',
      'test_provider_connection',
    ]);
  });
});

describe('F8.1 连通性测试命令', () => {
  it('customBaseUrl 可选，latencyMs 可为 null，且只返回连通性状态', async () => {
    const { recordedCalls } = installCommandRecorder();

    expect(await platformClient.testProviderConnection({ providerId: 'deepseek' })).toEqual({
      connected: true,
      providerId: 'deepseek',
      statusMessage: '连接正常',
      latencyMs: 128,
    });
    expect(recordedCalls[0]).toEqual({
      command: 'test_provider_connection',
      args: { providerId: 'deepseek' },
    });

    mockIPC(() => ({
      connected: false,
      providerId: 'openai',
      statusMessage: '连接超时',
      latencyMs: null,
    }));
    expect(await platformClient.testProviderConnection({
      providerId: 'openai',
      customBaseUrl: 'https://api.example.com/v1',
    })).toEqual({
      connected: false,
      providerId: 'openai',
      statusMessage: '连接超时',
      latencyMs: null,
    });
  });

  it('拒绝非法 customBaseUrl、负延迟与夹带密钥/请求头的返回', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(platformClient.testProviderConnection({
      providerId: 'deepseek',
      customBaseUrl: 'not-a-url',
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.testProviderConnection({
      providerId: 'deepseek',
      customBaseUrl: 'https://api.example.com/v1',
      secret: 'sk-leak',
    } as never)).rejects.toBeInstanceOf(PlatformCommandValidationError);

    mockIPC(() => ({
      connected: true,
      providerId: 'deepseek',
      statusMessage: 'ok',
      latencyMs: -1,
    }));
    await expect(platformClient.testProviderConnection({ providerId: 'deepseek' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);

    mockIPC(() => ({
      connected: true,
      providerId: 'deepseek',
      statusMessage: 'ok',
      latencyMs: 12,
      apiKey: 'sk-leak',
    }));
    await expect(platformClient.testProviderConnection({ providerId: 'deepseek' }))
      .rejects.toMatchObject({ direction: 'result', commandName: 'test_provider_connection' });

    mockIPC(() => ({
      connected: true,
      providerId: 'deepseek',
      statusMessage: 'ok',
      latencyMs: 12,
      authorization: 'Bearer sk-leak',
    }));
    await expect(platformClient.testProviderConnection({ providerId: 'deepseek' }))
      .rejects.toMatchObject({ direction: 'result', commandName: 'test_provider_connection' });
    expect(recordedCalls).toHaveLength(0);
  });
});

describe('回收站与外部变更检测', () => {
  const chineseTrashPath = 'scenes/0007-沈砚·夜雨.md';
  const chineseFormulaPath = 'scenes/0008-沈砚·夜雨=1+1，公式样文本.md';

  it('回收站列表与软删除/还原返回引用影响和中文路径', async () => {
    const { recordedCalls } = installCommandRecorder();

    const listed = await platformClient.listTrashEntries({ projectId });
    expect(listed[0].reference_impact.referencing_card_paths).toEqual(['characters/沈砚.json']);
    expect(listed[0].original_relative_path).toBe(sceneRelativePath);

    expect(await platformClient.softDeleteScene({
      projectId,
      originalRelativePath: chineseTrashPath,
    })).toMatchObject({ trash_id: trashId, original_relative_path: sceneRelativePath });
    expect(recordedCalls[1]).toEqual({
      command: 'soft_delete_scene',
      args: { projectId, originalRelativePath: chineseTrashPath },
    });

    expect(await platformClient.restoreFromTrash({ projectId, trashId }))
      .toMatchObject({ trash_id: trashId, project_id: projectId });
    expect(recordedCalls[2]).toEqual({
      command: 'restore_from_trash',
      args: { projectId, trashId },
    });
  });

  it('回收站入参拒绝 .. 路径逃逸、非法 UUID 与拒绝夹带密钥的返回', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(platformClient.softDeleteScene({
      projectId,
      originalRelativePath: 'scenes/../outside.md',
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.softDeleteScene({
      projectId,
      originalRelativePath: 'C:/outside.md',
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.restoreFromTrash({ projectId, trashId: 'bad-id' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);

    mockIPC(() => ({
      ...(sampleResults.list_trash_entries as Array<Record<string, unknown>>)[0],
      secret: 'sk-leak',
    }));
    await expect(platformClient.listTrashEntries({ projectId }))
      .rejects.toMatchObject({ direction: 'result', commandName: 'list_trash_entries' });
  });

  it('清理过期回收站默认 30 天并返回清理统计', async () => {
    const { recordedCalls } = installCommandRecorder();

    expect(await platformClient.purgeExpiredTrash({ projectId })).toEqual({
      removedCount: 1,
      remainingCount: 2,
      removedTrashIds: [trashId],
    });
    expect(recordedCalls[0]).toEqual({
      command: 'purge_expired_trash',
      args: { projectId, retentionDays: 30 },
    });
    await expect(platformClient.purgeExpiredTrash({ projectId, retentionDays: -1 }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(1);
  });

  it('外部变更检测透传中文路径与公式样文本且拒绝 .. 与密钥返回', async () => {
    const { recordedCalls } = installCommandRecorder();
    const events = await platformClient.checkExternalSceneChanges({
      projectDirectory,
      expectedHashes: { [chineseTrashPath]: contentHash, [chineseFormulaPath]: contentHash },
    });
    expect(events[0]).toEqual({
      projectDirectory,
      relativePath: sceneRelativePath,
      expectedContentHash: contentHash,
      observedContentHash: null,
      status: 'missing',
    });
    expect(recordedCalls[0].args).toEqual({
      projectDirectory,
      expectedHashes: { [chineseTrashPath]: contentHash, [chineseFormulaPath]: contentHash },
    });

    await expect(platformClient.checkExternalSceneChanges({
      projectDirectory,
      expectedHashes: { 'scenes/../outside.md': contentHash },
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);

    mockIPC(() => [{
      projectDirectory,
      relativePath: sceneRelativePath,
      expectedContentHash: contentHash,
      observedContentHash: null,
      status: 'missing',
      authorization: 'Bearer sk-leak',
    }]);
    await expect(platformClient.checkExternalSceneChanges({
      projectDirectory,
      expectedHashes: {},
    })).rejects.toMatchObject({ direction: 'result', commandName: 'check_external_scene_changes' });
    expect(recordedCalls).toHaveLength(1);
  });
});

describe('结构树落盘与快照列表', () => {
  it('保存结构树透传中文路径、可空 parentNodeId 并返回落库节点数', async () => {
    const { recordedCalls } = installCommandRecorder();

    const nodes = [
      {
        nodeId: projectId,
        parentNodeId: null,
        levelKind: 'act',
        displayTitle: '第一卷·夜雨',
        summary: '',
        status: 'concept',
        narrativeOrder: 1,
        sceneFileRelativePath: null,
      },
      {
        nodeId: sceneId,
        parentNodeId: projectId,
        levelKind: 'scene',
        displayTitle: '第三章·夜雨',
        summary: '沈砚与林清夜谈',
        status: 'draft',
        narrativeOrder: 3,
        sceneFileRelativePath: sceneRelativePath,
      },
    ] as const;

    expect(await platformClient.saveProjectStructure({ projectId, nodes: [...nodes] })).toBe(3);
    expect(recordedCalls[0]).toEqual({
      command: 'save_project_structure',
      args: { projectId, nodes: [...nodes] },
    });
  });

  it('结构树入参拒绝非 UUID、.. 路径逃逸、盘符与非法状态', async () => {
    const { recordedCalls } = installCommandRecorder();
    const baseNode = {
      nodeId: sceneId,
      parentNodeId: null,
      levelKind: 'scene',
      displayTitle: '第三章·夜雨',
      summary: '',
      status: 'draft',
      narrativeOrder: 3,
      sceneFileRelativePath: sceneRelativePath,
    };

    await expect(platformClient.saveProjectStructure({
      projectId,
      nodes: [{ ...baseNode, nodeId: 'not-a-uuid' }],
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.saveProjectStructure({
      projectId,
      nodes: [{ ...baseNode, sceneFileRelativePath: 'scenes/../outside.md' }],
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.saveProjectStructure({
      projectId,
      nodes: [{ ...baseNode, sceneFileRelativePath: 'C:/outside.md' }],
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.saveProjectStructure({
      projectId,
      nodes: [{ ...baseNode, status: 'unknown_status' }],
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);
  });

  it('快照列表按 sceneId/limit 过滤并返回与 SnapshotListItem 对齐的字段', async () => {
    const { recordedCalls } = installCommandRecorder();

    const items = await platformClient.listProjectSnapshots({
      projectId,
      sceneId,
      limit: 10,
    });
    expect(items[0]).toEqual({
      snapshotId,
      sceneId,
      sceneTitle: '第三章·夜雨',
      label: '定稿前',
      reason: 'before_ai_acceptance',
      isLocked: false,
      createdAt: timestamp,
      version: 7,
    });
    expect(recordedCalls[0]).toEqual({
      command: 'list_project_snapshots',
      args: { projectId, sceneId, limit: 10 },
    });
  });

  it('快照列表拒绝非法 sceneId、越界 limit 与带密钥字段的返回', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(platformClient.listProjectSnapshots({ projectId, sceneId: 'bad-id' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.listProjectSnapshots({ projectId, limit: 500 }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);

    mockIPC(() => [{
      snapshotId,
      sceneId,
      sceneTitle: '第三章·夜雨',
      label: null,
      reason: 'manual',
      isLocked: false,
      createdAt: timestamp,
      version: 1,
      secret: 'sk-leak',
    }]);
    await expect(platformClient.listProjectSnapshots({ projectId }))
      .rejects.toMatchObject({ direction: 'result', commandName: 'list_project_snapshots' });
  });
});

describe('结构树、导出备份、索引自检、密钥状态与未清理草稿', () => {
  it('结构树保留中文路径与可空父节点', async () => {
    const { recordedCalls } = installCommandRecorder();

    const nodes = await platformClient.loadProjectStructure({ projectId });
    expect(nodes[0]).toMatchObject({
      nodeId: sceneId,
      parentNodeId: null,
      displayTitle: '第三章·夜雨',
      sceneFileRelativePath: sceneRelativePath,
    });
    expect(recordedCalls[0].args).toEqual({ projectId });
  });

  it('导出与备份透传纯文本与目标路径且只返回落盘路径', async () => {
    const { recordedCalls } = installCommandRecorder();

    const exportedPath = await platformClient.exportManuscriptFile({
      targetPath: 'D:/导出/第一卷/第三章·夜雨.md',
      content: '沈砚把茶杯放在桌上。',
    });
    expect(exportedPath).toBe('D:/导出/长夜录.md');
    expect(recordedCalls[0].args).toEqual({
      targetPath: 'D:/导出/第一卷/第三章·夜雨.md',
      content: '沈砚把茶杯放在桌上。',
    });

    const backupPath = await platformClient.archiveProjectBackup({
      projectId,
      targetPath: 'D:/备份/长夜录.zip',
    });
    expect(backupPath).toBe('D:/备份/长夜录.zip');
    expect(recordedCalls[1].command).toBe('archive_project_backup');
  });

  it('索引自检结果拒绝额外字段与负差异数', async () => {
    const { recordedCalls } = installCommandRecorder();
    const result = await platformClient.checkIndexIntegrity({ projectId });
    expect(result.consistent).toBe(true);
    expect(result.discrepancyCount).toBe(0);

    mockIPC(() => ({ consistent: false, discrepancyCount: -1, detail: '异常' }));
    await expect(platformClient.checkIndexIntegrity({ projectId }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);

    mockIPC(() => ({ consistent: false, discrepancyCount: 1, detail: '异常', apiKey: 'sk-leak' }));
    await expect(platformClient.checkIndexIntegrity({ projectId }))
      .rejects.toMatchObject({ direction: 'result', commandName: 'check_index_integrity' });
    expect(recordedCalls).toHaveLength(1);
  });

  it('密钥命令仅接收密钥入参，任何返回密钥或请求头的响应都被拒绝', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(platformClient.setProviderSecret({ providerId: 'deepseek', secret: '' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(await platformClient.setProviderSecret({ providerId: 'deepseek', secret: 'sk-local-secret' }))
      .toEqual({ providerId: 'deepseek', status: 'configured' });
    expect(await platformClient.deleteProviderSecret({ providerId: 'deepseek' }))
      .toEqual({ providerId: 'deepseek', status: 'missing' });
    expect(await platformClient.getProviderSecretStatus({ providerId: 'deepseek' }))
      .toEqual({ providerId: 'deepseek', status: 'configured', fingerprint: 'fp-1234' });

    mockIPC(() => ({ providerId: 'deepseek', status: 'configured', secret: 'sk-leak' }));
    await expect(platformClient.getProviderSecretStatus({ providerId: 'deepseek' }))
      .rejects.toMatchObject({ direction: 'result', commandName: 'get_provider_secret_status' });
    mockIPC(() => ({ providerId: 'deepseek', status: 'configured', authorization: 'Bearer sk-leak' }));
    await expect(platformClient.setProviderSecret({ providerId: 'deepseek', secret: 'sk-local-secret' }))
      .rejects.toMatchObject({ direction: 'result', commandName: 'set_provider_secret' });
    expect(recordedCalls).toHaveLength(3);
  });

  it('未清理草稿列表透传数据目录并返回路径/哈希/时间', async () => {
    const { recordedCalls } = installCommandRecorder();

    const drafts = await platformClient.listUncleanDrafts({ dataDirectory: 'D:/应用数据/XiOpus' });
    expect(drafts[0]).toEqual({
      projectId,
      sceneRelativePath,
      contentHash: 'a1b2c3',
      markedAt: timestamp,
    });
    expect(recordedCalls[0]).toEqual({
      command: 'list_unclean_drafts',
      args: { dataDirectory: 'D:/应用数据/XiOpus' },
    });
  });

  it('清除草稿脏标记透传安全相对路径并返回布尔值', async () => {
    const { recordedCalls } = installCommandRecorder();

    expect(await platformClient.clearDirtyMarker({ sceneRelativePath })).toBe(true);
    expect(recordedCalls[0]).toEqual({
      command: 'clear_dirty_marker',
      args: { sceneRelativePath },
    });
    await expect(platformClient.clearDirtyMarker({ sceneRelativePath: '../escape.md' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(1);
  });
});

describe('F1.6 全文检索、替换预览与整次撤销', () => {
  it('透传正则、全词、范围、替换预览与默认字段', async () => {
    const { recordedCalls } = installCommandRecorder();

    const result = await platformClient.searchManuscript({
      projectId,
      query: '沈.?',
      useRegex: true,
      matchWholeWord: true,
      scopes: ['manuscript', 'character_card', 'outline', 'annotation', 'discarded_draft'],
      range: {
        fromNarrativeOrder: 3,
        toNarrativeOrder: 20,
        sceneIds: [sceneId],
      },
      replacementPreview: '林清',
    });

    expect(result.hits[0].replacementPreview).toBe('林清');
    expect(recordedCalls[0].args).toEqual({
      projectId,
      query: '沈.?',
      useRegex: true,
      matchWholeWord: true,
      scopes: ['manuscript', 'character_card', 'outline', 'annotation', 'discarded_draft'],
      range: {
        fromNarrativeOrder: 3,
        toNarrativeOrder: 20,
        sceneIds: [sceneId],
      },
      limit: 50,
      replacementPreview: '林清',
    });
  });

  it('拒绝倒错范围、空检索域与非法正则开关', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(platformClient.searchManuscript({
      projectId,
      query: '沈砚',
      range: { fromNarrativeOrder: 20, toNarrativeOrder: 3 },
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.searchManuscript({
      projectId,
      query: '沈砚',
      scopes: [],
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.searchManuscript({
      projectId,
      query: '沈砚',
      useRegex: 'yes' as never,
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);
  });

  it('单次替换携带命中 ID 与整次撤销快照 ID', async () => {
    const { recordedCalls } = installCommandRecorder();

    const result = await platformClient.replaceManuscript({
      projectId,
      hitIds: [hitId],
      replacementText: '林清',
      undoSnapshotId: snapshotId,
    });
    expect(result).toEqual({
      undoSnapshotId: snapshotId,
      replacedCount: 1,
      affectedSceneIds: [sceneId],
    });
    expect(recordedCalls[0]).toEqual({
      command: 'replace_manuscript',
      args: {
        projectId,
        hitIds: [hitId],
        replacementText: '林清',
        undoSnapshotId: snapshotId,
      },
    });
  });

  it('拒绝空命中列表与缺少快照 ID 的返回契约', async () => {
    const { recordedCalls } = installCommandRecorder();
    await expect(platformClient.replaceManuscript({
      projectId,
      hitIds: [],
      replacementText: '林清',
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);

    mockIPC(() => ({ replacedCount: 1, affectedSceneIds: [sceneId] }));
    await expect(platformClient.replaceManuscript({
      projectId,
      hitIds: [hitId],
      replacementText: '林清',
    })).rejects.toMatchObject({ direction: 'result', commandName: 'replace_manuscript' });
  });
});

describe('F11.4 外部导入与 F10.1 字数统计', () => {
  it('默认只做导入结构预览并透传中文路径与编码选择', async () => {
    const { recordedCalls } = installCommandRecorder();

    const result = await platformClient.importExternalManuscript({
      projectId,
      sourcePath: 'D:/导入/第一卷/第三章·夜雨.md',
      format: 'markdown',
      encoding: 'gb18030',
    });

    expect(result.applied).toBe(false);
    expect(result.detectedEncoding).toBe('utf-8');
    expect(result.nodes[0].sourcePathHint).toBe('第一卷/第三章·夜雨.md');
    expect(recordedCalls[0]).toEqual({
      command: 'import_external_manuscript',
      args: {
        projectId,
        sourcePath: 'D:/导入/第一卷/第三章·夜雨.md',
        format: 'markdown',
        encoding: 'gb18030',
        previewOnly: true,
      },
    });
  });

  it('导入契约拒绝未确认落盘与未知格式', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(platformClient.importExternalManuscript({
      projectId,
      sourcePath: 'D:/导入/旧稿.txt',
      format: 'pdf' as never,
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.importExternalManuscript({
      projectId,
      sourcePath: 'D:/导入/旧稿.txt',
      format: 'txt',
      previewOnly: 'false' as never,
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);
  });

  it('字数统计按粒度、节点与时间范围校验并返回正文/对白/批注分桶', async () => {
    const { recordedCalls } = installCommandRecorder();

    const result = await platformClient.fetchWordCount({
      projectId,
      granularity: 'scene',
      nodeId: sceneId,
      period: 'week',
    });

    expect(result.totalCount).toBe(174);
    expect(result.buckets[0]).toMatchObject({
      proseCount: 120,
      dialogueCount: 48,
      annotationCount: 6,
    });
    expect(recordedCalls[0]).toEqual({
      command: 'fetch_word_count',
      args: {
        projectId,
        granularity: 'scene',
        nodeId: sceneId,
        period: 'week',
      },
    });
  });

  it('拒绝未知统计粒度与非法统计期间', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(platformClient.fetchWordCount({
      projectId,
      granularity: 'chapter' as never,
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.fetchWordCount({
      projectId,
      granularity: 'book',
      period: 'year' as never,
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);
  });
});

describe('草稿恢复候选、快照保留策略与锁定', () => {
  it('草稿恢复候选返回状态、当前哈希与可空哈希且拒绝额外秘密字段', async () => {
    const { recordedCalls } = installCommandRecorder();

    const candidates = await platformClient.listDraftRecoveryCandidates({
      dataDirectory: 'D:/应用数据/XiOpus',
    });
    expect(candidates[0]).toEqual({
      projectId,
      sceneRelativePath,
      markedAt: timestamp,
      status: 'modified',
      currentHash: contentHash,
      markerHash: '1111',
    });
    expect(recordedCalls[0].args).toEqual({ dataDirectory: 'D:/应用数据/XiOpus' });

    mockIPC(() => [{
      projectId,
      sceneRelativePath,
      markedAt: timestamp,
      status: 'conflict',
      currentHash: null,
      markerHash: '1111',
      secret: 'sk-leak',
    }]);
    await expect(platformClient.listDraftRecoveryCandidates({ dataDirectory: 'D:/应用数据/XiOpus' }))
      .rejects.toMatchObject({ direction: 'result', commandName: 'list_draft_recovery_candidates' });
  });

  it('保留策略可选参数与锁定开关校验入参', async () => {
    const { recordedCalls } = installCommandRecorder();

    expect(await platformClient.applySnapshotRetentionPolicy({
      projectId,
      maxCountPerScene: 10,
      retainDays: 7,
      keepLocked: true,
    })).toEqual({
      removedCount: 2,
      remainingCount: 8,
      removedSnapshotIds: [snapshotId],
    });
    expect(recordedCalls[0].args).toEqual({
      projectId,
      maxCountPerScene: 10,
      retainDays: 7,
      keepLocked: true,
    });

    expect(await platformClient.setSnapshotLock({ projectId, snapshotId, locked: true })).toBe(true);
    await expect(platformClient.applySnapshotRetentionPolicy({ projectId, maxCountPerScene: 0 }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.setSnapshotLock({ projectId, snapshotId: 'bad-id', locked: true }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(2);
  });

  it('卡片快照命令校验项目 ID 与 64 位哈希并返回回退前清单哈希', async () => {
    const { recordedCalls } = installCommandRecorder();

    expect(await platformClient.createCardSnapshot({ projectId })).toEqual({
      manifestHash,
      fileCount: 3,
    });
    expect(await platformClient.restoreCardSnapshot({ projectId, manifestHash })).toEqual({
      manifestHash,
      fileCount: 2,
      beforeRestoreManifestHash: manifestHash,
    });
    expect(recordedCalls[0]).toEqual({
      command: 'create_card_snapshot',
      args: { projectId },
    });
    expect(recordedCalls[1]).toEqual({
      command: 'restore_card_snapshot',
      args: { projectId, manifestHash },
    });

    await expect(platformClient.createCardSnapshot({ projectId: '不是UUID' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.restoreCardSnapshot({ projectId, manifestHash: 'deadbeef' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(2);
  });

  it('事件日志只读查询透传限流并返回 camelCase 条目', async () => {
    const { recordedCalls } = installCommandRecorder();

    const entries = await platformClient.listProjectEventLog({ projectId, limit: 20 });
    expect(entries).toEqual([
      {
        eventId: snapshotId,
        entityId: sceneId,
        entityType: 'scene',
        version: 1,
        occurredAt: timestamp,
        source: 'human',
        autonomyLevel: 'L1',
        adoptionStatus: 'accepted',
        sourceOperationId: operationId,
        summary: '保存场景正文',
      },
    ]);
    expect(recordedCalls[0]).toEqual({
      command: 'list_project_event_log',
      args: { projectId, limit: 20 },
    });
    await expect(platformClient.listProjectEventLog({ projectId })).resolves.toHaveLength(1);
    await expect(platformClient.listProjectEventLog({ projectId: '不是UUID' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.listProjectEventLog({ projectId, limit: 0 }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.listProjectEventLog({ projectId, limit: 1000 }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(2);
  });

  it('定时打点策略命令校验间隔并返回 camelCase 策略', async () => {
    const { recordedCalls } = installCommandRecorder();

    expect(await platformClient.getScheduledCheckpointPolicy({})).toEqual({
      enabled: false,
      intervalMinutes: 15,
      onlyWhenSceneDirty: true,
      excludeLockedSnapshots: true,
    });
    expect(await platformClient.setScheduledCheckpointPolicy({
      enabled: true,
      intervalMinutes: 10,
      excludeLockedSnapshots: false,
    })).toEqual({
      enabled: true,
      intervalMinutes: 10,
      onlyWhenSceneDirty: true,
      excludeLockedSnapshots: false,
    });
    expect(recordedCalls[1]).toEqual({
      command: 'set_scheduled_checkpoint_policy',
      args: { enabled: true, intervalMinutes: 10, excludeLockedSnapshots: false },
    });
    await expect(platformClient.setScheduledCheckpointPolicy({ enabled: true, intervalMinutes: 0 }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.setScheduledCheckpointPolicy({ enabled: true, intervalMinutes: 1441 }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.setScheduledCheckpointPolicy({ enabled: true, intervalMinutes: 5, unknown: true } as never))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(2);
  });

  it('可打印 HTML 载荷落盘与系统打印对话框命令保留 producedPdf=false 契约', async () => {
    const { recordedCalls } = installCommandRecorder();
    const html = '<html><body><p>沈砚</p></body></html>';

    expect(await platformClient.savePrintableHtmlPayload({
      html,
      outputPath: 'D:/导出/长夜录.html',
    })).toEqual({
      outputPath: 'D:/导出/长夜录.html',
      htmlBytes: 128,
      producedPdf: false,
    });
    expect(recordedCalls[0]).toEqual({
      command: 'save_printable_html_payload',
      args: { html, outputPath: 'D:/导出/长夜录.html' },
    });
    expect(await platformClient.printPrintableHtml({ html })).toBe(true);
    expect(recordedCalls[1]).toEqual({
      command: 'print_printable_html',
      args: { html },
    });
    await expect(platformClient.savePrintableHtmlPayload({ html: '', outputPath: 'D:/导出/长夜录.html' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    await expect(platformClient.printPrintableHtml({ html: '' }))
      .rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(2);
  });
});

describe('真 DOCX/EPUB 二进制导出契约', () => {
  const chineseTargetPath = 'D:/导出/第一卷/第三章·夜雨.docx';
  const validBase64 = 'UEsDBAoAAAAAAAC4AAAA=';

  it('中文路径与合法 base64 透传并返回落盘路径', async () => {
    const { recordedCalls } = installCommandRecorder();

    const exportedPath = await platformClient.exportManuscriptFileBytes({
      targetPath: chineseTargetPath,
      contentBase64: validBase64,
    });
    expect(exportedPath).toBe('D:/导出/长夜录.docx');
    expect(recordedCalls[0]).toEqual({
      command: 'export_manuscript_file_bytes',
      args: { targetPath: chineseTargetPath, contentBase64: validBase64 },
    });
  });

  it('拒绝 .. 逃逸、非法 base64、空内容以及返回夹带密钥或请求头', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(platformClient.exportManuscriptFileBytes({
      targetPath: 'D:/导出/../outside.docx',
      contentBase64: validBase64,
    })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    for (const invalidBase64 of ['', 'AA', '===', 'UEsDBAo*', 'UEsDBAoAAAA= ']) {
      await expect(platformClient.exportManuscriptFileBytes({
        targetPath: chineseTargetPath,
        contentBase64: invalidBase64,
      })).rejects.toBeInstanceOf(PlatformCommandValidationError);
    }
    expect(recordedCalls).toHaveLength(0);

    mockIPC(() => ({ path: chineseTargetPath, secret: 'sk-leak' }));
    await expect(platformClient.exportManuscriptFileBytes({
      targetPath: chineseTargetPath,
      contentBase64: validBase64,
    })).rejects.toMatchObject({ direction: 'result', commandName: 'export_manuscript_file_bytes' });

    mockIPC(() => ({ path: chineseTargetPath, authorization: 'Bearer sk-leak' }));
    await expect(platformClient.exportManuscriptFileBytes({
      targetPath: chineseTargetPath,
      contentBase64: validBase64,
    })).rejects.toMatchObject({ direction: 'result', commandName: 'export_manuscript_file_bytes' });
  });
});

describe('F8.1/F12.2 AI slotId 与 baseUrl 契约', () => {
  const customBaseUrl = 'https://gateway.example.com/v1';

  it('start_ai_operation 可选透传 slotId 与 baseUrl，未传时不附加键', async () => {
    const { recordedCalls } = installCommandRecorder();

    await platformClient.startAiOperation({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '续写',
      onChunkCallbackId: 7,
    });
    expect(recordedCalls[0].args).toEqual({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '续写',
      onChunkCallbackId: 7,
    });

    await platformClient.startAiOperation({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '续写',
      onChunkCallbackId: 7,
      slotId: 'continue-prose',
      baseUrl: customBaseUrl,
    });
    expect(recordedCalls[1].args).toEqual({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '续写',
      onChunkCallbackId: 7,
      slotId: 'continue-prose',
      baseUrl: customBaseUrl,
    });
  });

  it('baseUrl 仅允许 https 且拒绝凭据、查询参数、片段与内网/环回主机', async () => {
    const { recordedCalls } = installCommandRecorder();
    const baseArgs = {
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing' as const,
      prompt: '续写',
      onChunkCallbackId: 7,
    };

    for (const invalidUrl of [
      'http://gateway.example.com/v1',
      'https://user:pass@gateway.example.com/v1',
      'https://gateway.example.com/v1?api_key=sk-leak',
      'https://gateway.example.com/v1#fragment',
      'https://localhost:11434/v1',
      'https://127.0.0.1/v1',
      'http://192.168.1.10/v1',
      'not-a-url',
    ]) {
      await expect(platformClient.startAiOperation({ ...baseArgs, baseUrl: invalidUrl }))
        .rejects.toBeInstanceOf(PlatformCommandValidationError);
    }
    expect(recordedCalls).toHaveLength(0);
  });

  it('startAiStream 透传 slotId 与 baseUrl，未传时不出现两键', async () => {
    const callArgs: Array<Record<string, unknown> | undefined> = [];
    mockIPC((command, args) => {
      if (command === 'start_ai_operation') {
        callArgs.push(args as Record<string, unknown> | undefined);
        return sampleResults.start_ai_operation;
      }
      if (command === 'cancel_ai_operation') {
        return sampleResults.cancel_ai_operation;
      }
      return null;
    }, { shouldMockEvents: true });

    const firstHandle = await startAiStream({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '续写',
      onChunk: vi.fn(),
    });
    expect(callArgs[0]).not.toHaveProperty('slotId');
    expect(callArgs[0]).not.toHaveProperty('baseUrl');
    await firstHandle.cancel();

    const secondHandle = await startAiStream({
      operationId: uuidv7(),
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '润色',
      slotId: 'polish-prose',
      baseUrl: customBaseUrl,
      onChunk: vi.fn(),
    });
    expect(callArgs[1]).toMatchObject({ slotId: 'polish-prose', baseUrl: customBaseUrl });
    await secondHandle.cancel();
  });
});

describe('AI 流式通道与显式取消', () => {
  it('接收 Channel 分片后通过 cancelOperation 发显式取消命令', async () => {
    let capturedChannelId: number | undefined;
    mockIPC((command, args) => {
      if (command === 'start_ai_operation') {
        capturedChannelId = (args as { onChunkCallbackId: number }).onChunkCallbackId;
        return sampleResults.start_ai_operation;
      }
      if (command === 'cancel_ai_operation') {
        return sampleResults.cancel_ai_operation;
      }
      return null;
    }, { shouldMockEvents: true });

    const received: string[] = [];
    const completions: AiStreamCompletion[] = [];
    const handle = await startAiStream({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '续写',
      onChunk: (chunk) => received.push(chunk.deltaText),
      onCompletion: (completion) => completions.push(completion),
    });

    expect(isPendingAiOperation(operationId)).toBe(true);
    expect(getPendingAiOperationIds()).toEqual([operationId]);

    deliverChannelMessage(capturedChannelId as number, { operationId, deltaText: '沈砚' });
    expect(received).toEqual(['沈砚']);

    const cancelled = await handle.cancel();
    expect(cancelled).toBe(true);
    expect(await handle.completion).toEqual({ operationId, reason: 'cancelled' });
    expect(completions).toEqual([{ operationId, reason: 'cancelled' }]);
    expect(isPendingAiOperation(operationId)).toBe(false);
  });

  it('按 operationId 分派状态事件与完成分片', async () => {
    mockIPC((command) => (command === 'start_ai_operation'
      ? sampleResults.start_ai_operation
      : null), { shouldMockEvents: true });

    const statuses: string[] = [];
    const received: string[] = [];
    const otherOperationId = uuidv7();
    const handle = await startAiStream({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'consistency_review',
      prompt: '检查',
      onChunk: (chunk) => received.push(chunk.deltaText),
      onStatus: (status) => statuses.push(status.status),
    });

    const { emit } = await import('@tauri-apps/api/event');
    await emit(AI_STATUS_EVENT_NAME, { status: 'started', operationId });
    await emit(AI_STATUS_EVENT_NAME, { status: 'failed', operationId: otherOperationId, errorMessage: '无关操作' });
    await emit(AI_STATUS_EVENT_NAME, { status: 'completed', operationId });

    expect(statuses).toEqual(['started', 'completed']);
    expect(received).toEqual([]);
    expect(await handle.completion).toEqual({ operationId, reason: 'completed' });
    expect(isPendingAiOperation(operationId)).toBe(false);
  });

  it('主进程拒绝启动流式任务时清理监听并透出错误', async () => {
    mockIPC(() => {
      throw new Error('provider unavailable');
    }, { shouldMockEvents: true });

    await expect(startAiStream({
      operationId,
      projectId,
      providerId: 'deepseek',
      taskKind: 'continue_writing',
      prompt: '续写',
      onChunk: vi.fn(),
    })).rejects.toThrow('provider unavailable');

    expect(getPendingAiOperationIds()).toEqual([]);
  });

  it('显式取消命令也作为平台命令校验 operationId', async () => {
    const { recordedCalls } = installCommandRecorder();

    await expect(cancelOperation('invalid-id')).rejects.toBeInstanceOf(PlatformCommandValidationError);
    expect(recordedCalls).toHaveLength(0);
  });

  it('外部场景变更事件按契约解析并过滤非法载荷', async () => {
    mockIPC(() => undefined, { shouldMockEvents: true });
    const { emit } = await import('@tauri-apps/api/event');
    const received: ExternalSceneChangeEvent[] = [];
    const unlisten = await listenExternalSceneChanges((event) => received.push(event));
    const payload = {
      projectDirectory,
      relativePath: sceneRelativePath,
      expectedContentHash: contentHash,
      observedContentHash: null,
      status: 'modified',
    };

    await emit(EXTERNAL_SCENE_CHANGE_EVENT_NAME, payload);
    await emit(EXTERNAL_SCENE_CHANGE_EVENT_NAME, { ...payload, status: 'unknown' });
    await emit(EXTERNAL_SCENE_CHANGE_EVENT_NAME, { ...payload, relativePath: '../escape.md' });

    expect(received).toEqual([payload]);
    unlisten();
  });
});
