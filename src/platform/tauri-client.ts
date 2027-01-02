import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { z } from 'zod';
import {
  COMMAND_ARGS_SCHEMAS,
  COMMAND_RESULT_SCHEMAS,
  EXTERNAL_SCENE_CHANGE_EVENT_NAME,
  ExternalSceneChangeEventSchema,
  AppearanceSettingPayloadSchema,
  ContextPresetStorePayloadSchema,
  DeletePersistenceSettingArgsSchema,
  KeymapBindingStorePayloadSchema,
  LoadPersistenceSettingArgsSchema,
  OperationHistoryStorePayloadSchema,
  SavePersistenceSettingArgsSchema,
  SmartViewStoreDocumentPayloadSchema,
  UsageSummaryStorePayloadSchema,
  type ExternalSceneChangeEvent,
  type PersistenceCardType,
  type PlatformCommandCall,
  type PlatformCommandName,
} from './commands';

export class PlatformCommandValidationError extends Error {
  readonly commandName: string;
  readonly direction: 'args' | 'result';
  readonly issues: string[];

  constructor(commandName: string, direction: 'args' | 'result', issues: string[]) {
    super(`IPC 契约校验失败（${direction === 'args' ? '入参' : '返回'}，命令 ${commandName}）：${issues.join('；')}`);
    this.name = 'PlatformCommandValidationError';
    this.commandName = commandName;
    this.direction = direction;
    this.issues = issues;
  }
}

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`);
}

export async function invokePlatformCommand<CommandName extends PlatformCommandName>(
  commandName: CommandName,
  args: PlatformCommandCall[CommandName]['args'],
): Promise<PlatformCommandCall[CommandName]['result']> {
  const argsSchema = COMMAND_ARGS_SCHEMAS[commandName];
  const parsedArgs = argsSchema.safeParse(args);
  if (!parsedArgs.success) {
    throw new PlatformCommandValidationError(commandName, 'args', formatIssues(parsedArgs.error));
  }

  const rawResult: unknown = await invoke(commandName, parsedArgs.data as Record<string, unknown>);

  const resultSchema = COMMAND_RESULT_SCHEMAS[commandName];
  const parsedResult = resultSchema.safeParse(rawResult);
  if (!parsedResult.success) {
    throw new PlatformCommandValidationError(commandName, 'result', formatIssues(parsedResult.error));
  }
  return parsedResult.data as PlatformCommandCall[CommandName]['result'];
}

export const platformClient = {
  checkBackendConnection: () => invokePlatformCommand('check_backend_connection', {}),
  fetchSqliteCompileOptions: () => invokePlatformCommand('fetch_sqlite_compile_options', {}),
  loadSceneText: (args: PlatformCommandCall['load_scene_text']['args']) =>
    invokePlatformCommand('load_scene_text', args),
  saveSceneText: (args: PlatformCommandCall['save_scene_text']['args']) =>
    invokePlatformCommand('save_scene_text', args),
  listProjects: () => invokePlatformCommand('list_projects', {}),
  createProject: (args: PlatformCommandCall['create_project']['args']) =>
    invokePlatformCommand('create_project', args),
  searchManuscript: (args: PlatformCommandCall['search_manuscript']['args']) =>
    invokePlatformCommand('search_manuscript', args),
  replaceManuscript: (args: PlatformCommandCall['replace_manuscript']['args']) =>
    invokePlatformCommand('replace_manuscript', args),
  importExternalManuscript: (args: PlatformCommandCall['import_external_manuscript']['args']) =>
    invokePlatformCommand('import_external_manuscript', args),
  fetchWordCount: (args: PlatformCommandCall['fetch_word_count']['args']) =>
    invokePlatformCommand('fetch_word_count', args),
  createSnapshot: (args: PlatformCommandCall['create_snapshot']['args']) =>
    invokePlatformCommand('create_snapshot', args),
  restoreSnapshot: (args: PlatformCommandCall['restore_snapshot']['args']) =>
    invokePlatformCommand('restore_snapshot', args),
  startAiOperation: (args: PlatformCommandCall['start_ai_operation']['args']) =>
    invokePlatformCommand('start_ai_operation', args),
  cancelOperation: (operationId: string) =>
    invokePlatformCommand('cancel_ai_operation', { operationId }),
  loadProjectCards: (args: PlatformCommandCall['load_project_cards']['args']) =>
    invokePlatformCommand('load_project_cards', args),
  saveCharacterCard: (args: PlatformCommandCall['save_character_card']['args']) =>
    invokePlatformCommand('save_character_card', args),
  saveSceneCard: (args: PlatformCommandCall['save_scene_card']['args']) =>
    invokePlatformCommand('save_scene_card', args),
  saveWorldCard: (args: PlatformCommandCall['save_world_card']['args']) =>
    invokePlatformCommand('save_world_card', args),
  deleteCard: (args: PlatformCommandCall['delete_card']['args']) =>
    invokePlatformCommand('delete_card', args),
  loadProjectStructure: (args: PlatformCommandCall['load_project_structure']['args']) =>
    invokePlatformCommand('load_project_structure', args),
  saveProjectStructure: (args: PlatformCommandCall['save_project_structure']['args']) =>
    invokePlatformCommand('save_project_structure', args),
  listProjectSnapshots: (args: PlatformCommandCall['list_project_snapshots']['args']) =>
    invokePlatformCommand('list_project_snapshots', args),
  exportManuscriptFile: (args: PlatformCommandCall['export_manuscript_file']['args']) =>
    invokePlatformCommand('export_manuscript_file', args),
  exportManuscriptFileBytes: (args: PlatformCommandCall['export_manuscript_file_bytes']['args']) =>
    invokePlatformCommand('export_manuscript_file_bytes', args),
  listDraftRecoveryCandidates: (args: PlatformCommandCall['list_draft_recovery_candidates']['args']) =>
    invokePlatformCommand('list_draft_recovery_candidates', args),
  clearDirtyMarker: (args: PlatformCommandCall['clear_dirty_marker']['args']) =>
    invokePlatformCommand('clear_dirty_marker', args),
  applySnapshotRetentionPolicy: (args: PlatformCommandCall['apply_snapshot_retention_policy']['args']) =>
    invokePlatformCommand('apply_snapshot_retention_policy', args),
  setSnapshotLock: (args: PlatformCommandCall['set_snapshot_lock']['args']) =>
    invokePlatformCommand('set_snapshot_lock', args),
  createCardSnapshot: (args: PlatformCommandCall['create_card_snapshot']['args']) =>
    invokePlatformCommand('create_card_snapshot', args),
  restoreCardSnapshot: (args: PlatformCommandCall['restore_card_snapshot']['args']) =>
    invokePlatformCommand('restore_card_snapshot', args),
  listProjectEventLog: (args: PlatformCommandCall['list_project_event_log']['args']) =>
    invokePlatformCommand('list_project_event_log', args),
  getScheduledCheckpointPolicy: (args: PlatformCommandCall['get_scheduled_checkpoint_policy']['args']) =>
    invokePlatformCommand('get_scheduled_checkpoint_policy', args),
  setScheduledCheckpointPolicy: (args: PlatformCommandCall['set_scheduled_checkpoint_policy']['args']) =>
    invokePlatformCommand('set_scheduled_checkpoint_policy', args),
  savePrintableHtmlPayload: (args: PlatformCommandCall['save_printable_html_payload']['args']) =>
    invokePlatformCommand('save_printable_html_payload', args),
  printPrintableHtml: (args: PlatformCommandCall['print_printable_html']['args']) =>
    invokePlatformCommand('print_printable_html', args),
  archiveProjectBackup: (args: PlatformCommandCall['archive_project_backup']['args']) =>
    invokePlatformCommand('archive_project_backup', args),
  checkIndexIntegrity: (args: PlatformCommandCall['check_index_integrity']['args']) =>
    invokePlatformCommand('check_index_integrity', args),
  setProviderSecret: (args: PlatformCommandCall['set_provider_secret']['args']) =>
    invokePlatformCommand('set_provider_secret', args),
  deleteProviderSecret: (args: PlatformCommandCall['delete_provider_secret']['args']) =>
    invokePlatformCommand('delete_provider_secret', args),
  getProviderSecretStatus: (args: PlatformCommandCall['get_provider_secret_status']['args']) =>
    invokePlatformCommand('get_provider_secret_status', args),
  listUncleanDrafts: (args: PlatformCommandCall['list_unclean_drafts']['args']) =>
    invokePlatformCommand('list_unclean_drafts', args),
  listTrashEntries: (args: PlatformCommandCall['list_trash_entries']['args']) =>
    invokePlatformCommand('list_trash_entries', args),
  softDeleteScene: (args: PlatformCommandCall['soft_delete_scene']['args']) =>
    invokePlatformCommand('soft_delete_scene', args),
  restoreFromTrash: (args: PlatformCommandCall['restore_from_trash']['args']) =>
    invokePlatformCommand('restore_from_trash', args),
  purgeExpiredTrash: (args: PlatformCommandCall['purge_expired_trash']['args']) =>
    invokePlatformCommand('purge_expired_trash', args),
  checkExternalSceneChanges: (args: PlatformCommandCall['check_external_scene_changes']['args']) =>
    invokePlatformCommand('check_external_scene_changes', args),
  testProviderConnection: (args: PlatformCommandCall['test_provider_connection']['args']) =>
    invokePlatformCommand('test_provider_connection', args),
  loadPersistenceSetting: (args: PlatformCommandCall['load_persistence_setting']['args']) =>
    invokePlatformCommand('load_persistence_setting', args),
  savePersistenceSetting: (args: PlatformCommandCall['save_persistence_setting']['args']) =>
    invokePlatformCommand('save_persistence_setting', args),
  deletePersistenceSetting: (args: PlatformCommandCall['delete_persistence_setting']['args']) =>
    invokePlatformCommand('delete_persistence_setting', args),
};

// 类型化封装复用 load_project_cards / save_world_card / delete_card：
// 先按对应 schema 校验，再映射成项目目录内单文件 JSON 卡片，不新增 Rust 命令。
// 密钥不出主进程，任何文档都不含密钥或请求头。
export const persistenceCardDirectoryByType: Readonly<Record<PersistenceCardType, string>> = {
  smart_view_store: 'settings/persistence/smart-view-store',
  context_preset_store: 'settings/persistence/context-preset-store',
  operation_history_store: 'settings/persistence/operation-history-store',
  usage_summary_store: 'settings/persistence/usage-summary-store',
  keymap_binding_store: 'settings/persistence/keymap-binding-store',
  appearance_setting_store: 'settings/persistence/appearance-setting-store',
};

export const persistenceCardSchemas = {
  smart_view_store: SmartViewStoreDocumentPayloadSchema,
  context_preset_store: ContextPresetStorePayloadSchema,
  operation_history_store: OperationHistoryStorePayloadSchema,
  usage_summary_store: UsageSummaryStorePayloadSchema,
  keymap_binding_store: KeymapBindingStorePayloadSchema,
  appearance_setting_store: AppearanceSettingPayloadSchema,
} as const;

export function buildPersistenceCardJson(
  cardType: PersistenceCardType,
  settingKey: string,
  document: unknown,
): Record<string, unknown> {
  const schema = persistenceCardSchemas[cardType];
  const parsed = schema.safeParse(document);
  if (!parsed.success) {
    throw new PlatformCommandValidationError('save_world_card', 'args', formatIssues(parsed.error));
  }
  return { settingKey, cardType, document: parsed.data };
}

export async function saveTypedPersistenceCard(
  args: PlatformCommandCall['save_persistence_setting']['args'],
): Promise<PlatformCommandCall['save_world_card']['result']> {
  const parsed = SavePersistenceSettingArgsSchema.safeParse(args);
  if (!parsed.success) {
    throw new PlatformCommandValidationError('save_world_card', 'args', formatIssues(parsed.error));
  }
  const cardJson = buildPersistenceCardJson(parsed.data.cardType, parsed.data.settingKey, parsed.data.document);
  return platformClient.saveWorldCard({
    projectId: parsed.data.projectId,
    cardType: parsed.data.cardType,
    cardJson,
  });
}

export async function loadTypedPersistenceCard(
  args: PlatformCommandCall['load_persistence_setting']['args'],
): Promise<Record<string, unknown>> {
  const parsed = LoadPersistenceSettingArgsSchema.safeParse(args);
  if (!parsed.success) {
    throw new PlatformCommandValidationError('load_project_cards', 'args', formatIssues(parsed.error));
  }
  const loaded = await platformClient.loadProjectCards({ projectId: parsed.data.projectId });
  const expectedRelativePath = `${persistenceCardDirectoryByType[parsed.data.cardType]}/${parsed.data.settingKey}.json`;
  const found = loaded.cards.find(
    (card) => card.cardType === parsed.data.cardType && card.relativePath === expectedRelativePath,
  );
  return (found?.content.document as Record<string, unknown> | undefined) ?? {};
}

export async function deleteTypedPersistenceCard(
  args: PlatformCommandCall['delete_persistence_setting']['args'],
): Promise<boolean> {
  const parsed = DeletePersistenceSettingArgsSchema.safeParse(args);
  if (!parsed.success) {
    throw new PlatformCommandValidationError('delete_card', 'args', formatIssues(parsed.error));
  }
  await platformClient.deleteCard({
    projectId: parsed.data.projectId,
    cardType: parsed.data.cardType,
    cardId: parsed.data.settingKey,
  });
  return true;
}

export async function listenExternalSceneChanges(
  onEvent: (event: ExternalSceneChangeEvent) => void,
): Promise<UnlistenFn> {
  return listen(EXTERNAL_SCENE_CHANGE_EVENT_NAME, (incoming) => {
    const parsed = ExternalSceneChangeEventSchema.safeParse(incoming.payload);
    if (parsed.success) {
      onEvent(parsed.data);
    }
  });
}
