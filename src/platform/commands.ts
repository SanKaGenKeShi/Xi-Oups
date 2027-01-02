import { z } from 'zod';

// 稳定 ID 用 UUIDv7；调用方负责生成，边界只校验形态，避免把任意字符串当实体标识。
export const StableIdSchema = z.string().uuid();
export type StableId = z.infer<typeof StableIdSchema>;

// 目录与相对路径按场景传递，禁止把整本书文本塞进命令参数。
export const ProjectDirectorySchema = z.string().min(1);

// 防御 ..、绝对路径、盘符与 NUL，避免 IPC 边界成为路径逃逸入口。
export const SafeRelativePathSchema = z.string().refine(
  (relativePath) => {
    const normalized = relativePath.replaceAll('\\', '/');
    return normalized.length > 0
      && !normalized.startsWith('/')
      && !normalized.includes('..')
      && !normalized.includes('\0')
      && !normalized.includes(':')
      && !normalized.split('/').some((segment) => segment === '.' || segment.trim().length === 0);
  },
  { message: '相对路径不得包含 ..、盘符、绝对路径或空段' },
);
export const SceneRelativePathSchema = SafeRelativePathSchema;

// Tauri v2 把 Rust 命令的 snake_case 参数转为 camelCase 传给前端，故入参 schema 统一 camelCase。
// strictObject 在 IPC 边界拒绝多余键，避免误传密钥或请求头。
export const CheckBackendConnectionArgsSchema = z.strictObject({});
export type CheckBackendConnectionArgs = z.infer<typeof CheckBackendConnectionArgsSchema>;

export const CheckBackendConnectionResultSchema = z.strictObject({
  connected: z.boolean(),
  backendVersion: z.string(),
});
export type CheckBackendConnectionResult = z.infer<typeof CheckBackendConnectionResultSchema>;

export const FetchSqliteCompileOptionsArgsSchema = z.strictObject({});
export type FetchSqliteCompileOptionsArgs = z.infer<typeof FetchSqliteCompileOptionsArgsSchema>;

export const FetchSqliteCompileOptionsResultSchema = z.array(z.string());
export type FetchSqliteCompileOptionsResult = z.infer<typeof FetchSqliteCompileOptionsResultSchema>;

export const LoadSceneTextArgsSchema = z.strictObject({
  projectDirectory: ProjectDirectorySchema,
  sceneRelativePath: SceneRelativePathSchema,
});
export type LoadSceneTextArgs = z.infer<typeof LoadSceneTextArgsSchema>;

export const LoadSceneTextResultSchema = z.string();
export type LoadSceneTextResult = z.infer<typeof LoadSceneTextResultSchema>;

export const SaveSceneTextArgsSchema = z.strictObject({
  projectDirectory: ProjectDirectorySchema,
  projectId: StableIdSchema,
  sceneId: StableIdSchema,
  sceneRelativePath: SceneRelativePathSchema,
  text: z.string(),
});
export type SaveSceneTextArgs = z.infer<typeof SaveSceneTextArgsSchema>;

export const SaveSceneTextResultSchema = z.string();
export type SaveSceneTextResult = z.infer<typeof SaveSceneTextResultSchema>;

export const CreationModeSchema = z.enum(['novel', 'screenplay', 'hybrid']);
export type CreationMode = z.infer<typeof CreationModeSchema>;

// commands.rs 的 list_projects 带 updatedAt，lib.rs 的 create_project 不带 updatedAt；
// 两者均由 camelCase 序列化并回传作品级格式预设 ID。
export const ProjectSummarySchema = z.strictObject({
  projectId: StableIdSchema,
  title: z.string().min(1),
  creationMode: CreationModeSchema,
  projectDirectory: ProjectDirectorySchema,
  defaultFormatPresetId: z.string().min(1),
  updatedAt: z.string().datetime(),
});
export type ProjectSummary = z.infer<typeof ProjectSummarySchema>;

export const CreatedProjectPayloadSchema = z.strictObject({
  projectId: StableIdSchema,
  title: z.string().min(1),
  creationMode: z.string().min(1),
  projectDirectory: ProjectDirectorySchema,
  defaultFormatPresetId: z.string().min(1),
});
export type CreatedProjectPayload = z.infer<typeof CreatedProjectPayloadSchema>;

export const ListProjectsArgsSchema = z.strictObject({});
export type ListProjectsArgs = z.infer<typeof ListProjectsArgsSchema>;

export const ListProjectsResultSchema = z.array(ProjectSummarySchema);
export type ListProjectsResult = z.infer<typeof ListProjectsResultSchema>;

export const CreateProjectArgsSchema = z.strictObject({
  title: z.string().min(1),
  creationMode: CreationModeSchema,
  defaultFormatPresetId: z.string().min(1).optional(),
  // 空串表示由主进程选择默认项目根目录，避免前端硬编码绝对路径。
  parentDirectory: z.string().default(''),
});
export type CreateProjectArgs = z.infer<typeof CreateProjectArgsSchema>;

export const CreateProjectResultSchema = CreatedProjectPayloadSchema;
export type CreateProjectResult = z.infer<typeof CreateProjectResultSchema>;

export const SearchScopeSchema = z.enum([
  'manuscript',
  'character_card',
  'outline',
  'annotation',
  'discarded_draft',
]);
export type SearchScope = z.infer<typeof SearchScopeSchema>;

export const SearchRangeSchema = z.strictObject({
  fromNarrativeOrder: z.number().int().nonnegative().optional(),
  toNarrativeOrder: z.number().int().nonnegative().optional(),
  sceneIds: z.array(StableIdSchema).max(200).optional(),
}).refine(
  (range) => range.fromNarrativeOrder === undefined
    || range.toNarrativeOrder === undefined
    || range.fromNarrativeOrder <= range.toNarrativeOrder,
  { message: '起始叙事顺序不得大于结束叙事顺序' },
);
export type SearchRange = z.infer<typeof SearchRangeSchema>;

export const SearchManuscriptArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  query: z.string().min(1),
  useRegex: z.boolean().default(false),
  matchWholeWord: z.boolean().default(false),
  scopes: z.array(SearchScopeSchema).min(1).default(['manuscript']),
  range: SearchRangeSchema.optional(),
  limit: z.number().int().positive().max(200).default(50),
  replacementPreview: z.string().optional(),
});
export type SearchManuscriptArgs = z.infer<typeof SearchManuscriptArgsSchema>;
// 命中偏移已由主进程换算成 UTF-16，前端高亮无需再做字节换算。

export const ManuscriptSearchHitSchema = z.strictObject({
  hitId: StableIdSchema,
  sceneId: StableIdSchema,
  scope: SearchScopeSchema,
  matchedText: z.string(),
  snippet: z.string(),
  startUtf16Offset: z.number().int().nonnegative(),
  endUtf16Offset: z.number().int().nonnegative(),
  replacementPreview: z.string().optional(),
});
export type ManuscriptSearchHit = z.infer<typeof ManuscriptSearchHitSchema>;

export const SearchManuscriptResultSchema = z.strictObject({
  hits: z.array(ManuscriptSearchHitSchema),
  totalCount: z.number().int().nonnegative(),
});
export type SearchManuscriptResult = z.infer<typeof SearchManuscriptResultSchema>;

export const ReplaceManuscriptArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  hitIds: z.array(StableIdSchema).min(1).max(200),
  replacementText: z.string(),
  undoSnapshotId: StableIdSchema.optional(),
});
export type ReplaceManuscriptArgs = z.infer<typeof ReplaceManuscriptArgsSchema>;

export const ReplaceManuscriptResultSchema = z.strictObject({
  undoSnapshotId: StableIdSchema,
  replacedCount: z.number().int().nonnegative(),
  affectedSceneIds: z.array(StableIdSchema),
});
export type ReplaceManuscriptResult = z.infer<typeof ReplaceManuscriptResultSchema>;

export const ImportExternalManuscriptArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  sourcePath: z.string().min(1),
  format: z.enum(['markdown', 'txt', 'fountain', 'fdx']),
  encoding: z.enum(['auto', 'utf-8', 'gb18030', 'utf-16le', 'utf-16be']).default('auto'),
  previewOnly: z.boolean().default(true),
  importPreviewId: StableIdSchema.optional(),
});
export type ImportExternalManuscriptArgs = z.infer<typeof ImportExternalManuscriptArgsSchema>;

export const ImportStructureNodePreviewSchema = z.strictObject({
  levelKind: z.enum(['act', 'sequence', 'scene', 'branch']),
  displayTitle: z.string(),
  sourcePathHint: z.string().optional(),
  characterCount: z.number().int().nonnegative(),
});
export type ImportStructureNodePreview = z.infer<typeof ImportStructureNodePreviewSchema>;

export const ImportExternalManuscriptResultSchema = z.strictObject({
  importPreviewId: StableIdSchema,
  detectedEncoding: z.enum(['utf-8', 'gb18030', 'utf-16le', 'utf-16be']),
  nodes: z.array(ImportStructureNodePreviewSchema),
  applied: z.boolean(),
});
export type ImportExternalManuscriptResult = z.infer<typeof ImportExternalManuscriptResultSchema>;

export const WordCountGranularitySchema = z.enum(['scene', 'sequence', 'act', 'book']);
export type WordCountGranularity = z.infer<typeof WordCountGranularitySchema>;

export const FetchWordCountArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  granularity: WordCountGranularitySchema,
  nodeId: StableIdSchema.optional(),
  period: z.enum(['day', 'week', 'month']).optional(),
});
export type FetchWordCountArgs = z.infer<typeof FetchWordCountArgsSchema>;

export const WordCountBucketSchema = z.strictObject({
  nodeId: StableIdSchema,
  displayTitle: z.string(),
  proseCount: z.number().int().nonnegative(),
  dialogueCount: z.number().int().nonnegative(),
  annotationCount: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
});
export type WordCountBucket = z.infer<typeof WordCountBucketSchema>;

export const FetchWordCountResultSchema = z.strictObject({
  buckets: z.array(WordCountBucketSchema),
  totalCount: z.number().int().nonnegative(),
});
export type FetchWordCountResult = z.infer<typeof FetchWordCountResultSchema>;

export const CreateSnapshotArgsSchema = z.strictObject({
  projectDirectory: ProjectDirectorySchema,
  projectId: StableIdSchema,
  sceneId: StableIdSchema,
  label: z.string().min(1).optional(),
  reason: z.enum(['manual', 'before_autosave', 'before_ai_acceptance', 'before_restore']).optional(),
});
export type CreateSnapshotArgs = z.infer<typeof CreateSnapshotArgsSchema>;

// snapshot.rs 未配置 rename_all，返回字段名保持 snake_case。
export const CreateSnapshotResultSchema = z.strictObject({
  snapshot_id: StableIdSchema,
  content_hash: z.string().min(1),
  deduplicated: z.boolean(),
  created_at: z.string().datetime(),
});
export type CreateSnapshotResult = z.infer<typeof CreateSnapshotResultSchema>;

export const RestoreSnapshotArgsSchema = z.strictObject({
  projectDirectory: ProjectDirectorySchema,
  projectId: StableIdSchema,
  snapshotId: StableIdSchema,
});
export type RestoreSnapshotArgs = z.infer<typeof RestoreSnapshotArgsSchema>;

export const RestoreSnapshotResultSchema = z.number().int().nonnegative();
export type RestoreSnapshotResult = z.infer<typeof RestoreSnapshotResultSchema>;

export const AiTaskKindSchema = z.enum([
  'continue_writing',
  'consistency_review',
  'incremental_fact_extraction',
  'summary',
]);
export type AiTaskKind = z.infer<typeof AiTaskKindSchema>;

// 与 provider_runtime.rs::is_restricted_ip_v4 对齐：拒绝 0 段、环回、私网、链路本地与组播。
function isRestrictedIpV4(address: readonly [number, number, number, number]): boolean {
  const [first, second] = address;
  return first === 0
    || first === 127
    || first === 10
    || first === 169 && second === 254
    || first === 172 && second >= 16 && second <= 31
    || first === 192 && second === 168
    || first >= 224;
}

// WHATWG URL 会把 127.1、0x7f000001、0177.0.0.1 归一为 IPv4，Rust 侧同理。
function parseIpV4(literal: string): readonly [number, number, number, number] | null {
  const segments = literal.split('.');
  if (segments[segments.length - 1] === '') {
    segments.pop();
  }
  if (segments.length === 0 || segments.length > 4) {
    return null;
  }
  const numbers: number[] = [];
  for (const segment of segments) {
    let digits = segment;
    let radix = 10;
    if (digits.length >= 2 && digits.startsWith('0') && (digits[1] === 'x' || digits[1] === 'X')) {
      digits = digits.slice(2);
      radix = 16;
    } else if (digits.length >= 2 && digits.startsWith('0')) {
      digits = digits.slice(1);
      radix = 8;
    }
    if (digits.length === 0) {
      numbers.push(0);
      continue;
    }
    const validDigits = radix === 16 ? /^[0-9a-fA-F]+$/ : radix === 8 ? /^[0-7]+$/ : /^[0-9]+$/;
    if (!validDigits.test(digits)) {
      return null;
    }
    const value = Number.parseInt(digits, radix);
    if (!Number.isSafeInteger(value)) {
      return null;
    }
    numbers.push(value);
  }
  if (numbers.slice(0, -1).some((value) => value > 255)) {
    return null;
  }
  const lastNumber = numbers[numbers.length - 1];
  if (lastNumber >= 256 ** (5 - numbers.length)) {
    return null;
  }
  let ipv4 = lastNumber;
  for (let index = 0; index < numbers.length - 1; index += 1) {
    ipv4 += numbers[index] * 256 ** (3 - index);
  }
  return [(ipv4 >>> 24) & 0xff, (ipv4 >>> 16) & 0xff, (ipv4 >>> 8) & 0xff, ipv4 & 0xff];
}

function parseIpV6(literal: string): bigint | null {
  const zoneIndex = literal.indexOf('%');
  const addressPart = zoneIndex === -1 ? literal : literal.slice(0, zoneIndex);
  const halves = addressPart.split('::');
  if (halves.length > 2 || (addressPart.startsWith(':') && !addressPart.startsWith('::'))
    || (addressPart.endsWith(':') && !addressPart.endsWith('::'))) {
    return null;
  }
  const leftGroups = halves[0] === '' ? [] : halves[0].split(':');
  let rightGroups = halves.length === 2 && halves[1] !== '' ? halves[1].split(':') : [];
  const parseGroups = (groups: string[]): number[] | null => {
    const values: number[] = [];
    for (const group of groups) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(group)) {
        return null;
      }
      values.push(Number.parseInt(group, 16));
    }
    return values;
  };
  const lastLeftGroup = leftGroups[leftGroups.length - 1];
  const hasEmbeddedIpV4 = lastLeftGroup !== undefined && lastLeftGroup.includes('.');
  let embeddedIpV4Groups: number[] = [];
  let explicitLeftGroups = leftGroups;
  if (hasEmbeddedIpV4) {
    const embeddedIpV4 = parseIpV4(lastLeftGroup);
    if (embeddedIpV4 === null) {
      return null;
    }
    explicitLeftGroups = leftGroups.slice(0, -1);
    embeddedIpV4Groups = [
      (embeddedIpV4[0] << 8) | embeddedIpV4[1],
      (embeddedIpV4[2] << 8) | embeddedIpV4[3],
    ];
  }
  // 尾部嵌入 IPv4 时它占两个 16 位组，必须排在左半段末尾、压缩零组之前，
  // 否则 [::ffff:127.0.0.1] 会把映射前缀挤到错误位置而漏判环回。
  const leftValues = parseGroups([...explicitLeftGroups, ...embeddedIpV4Groups.map((group) => group.toString(16))]);
  const rightValues = parseGroups(rightGroups);
  if (leftValues === null || rightValues === null) {
    return null;
  }
  const missingGroups = 8 - leftValues.length - rightValues.length;
  if (halves.length === 1 ? missingGroups !== 0 : missingGroups < 1) {
    return null;
  }
  const allGroups = [
    ...leftValues,
    ...Array<number>(missingGroups).fill(0),
    ...rightValues,
  ];
  let value = 0n;
  for (const group of allGroups) {
    value = (value << 16n) | BigInt(group);
  }
  return value;
}

// 与 provider_runtime.rs::is_restricted_host 对齐：标准化尾点与 IPv6 方括号后再判定。
export function isRestrictedHost(hostname: string, port: number): boolean {
  const normalizedHost = hostname.replace(/\.+$/, '').toLowerCase();
  if (normalizedHost === 'localhost' || normalizedHost.endsWith('.localhost')) {
    return true;
  }
  const ipLiteral = normalizedHost.startsWith('[') && normalizedHost.endsWith(']')
    ? normalizedHost.slice(1, -1)
    : normalizedHost;
  const ipV4 = parseIpV4(ipLiteral);
  if (ipV4 !== null) {
    return isRestrictedIpV4(ipV4) || port === 0;
  }
  const ipV6 = parseIpV6(ipLiteral);
  if (ipV6 !== null) {
    const isIpV4Mapped = (ipV6 >> 32n) === 0xffffn;
    const mappedIpV4: readonly [number, number, number, number] = [
      Number((ipV6 >> 24n) & 0xffn),
      Number((ipV6 >> 16n) & 0xffn),
      Number((ipV6 >> 8n) & 0xffn),
      Number(ipV6 & 0xffn),
    ];
    // fc00::/7 唯一本地（前 7 位 1111110）、fe80::/10 链路本地（前 10 位 1111111010）、
    // ff00::/8 组播、::1 环回及 ::/128 未指定地址。
    const topSevenBits = ipV6 >> 121n;
    const topTenBits = ipV6 >> 118n;
    const isRestrictedIpV6 = ipV6 === 0n
      || ipV6 === 1n
      || (ipV6 >> 120n) === 0xffn
      || topSevenBits === 0x7en
      || topTenBits === 0x3fan
      || isIpV4Mapped && isRestrictedIpV4(mappedIpV4);
    return isRestrictedIpV6 || port === 0;
  }
  return port === 0;
}

// 与 provider_runtime.rs::normalize_custom_base_url 对齐：只接受 https、无凭据、无 query/fragment。
export const CustomBaseUrlSchema = z.string().superRefine((rawUrl, context) => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    context.addIssue({ code: 'custom', message: '自定义端点不是合法 URL' });
    return;
  }
  const port = parsed.port === '' ? 443 : Number(parsed.port);
  const isPublicHttps = parsed.protocol === 'https:'
    && parsed.username.length === 0
    && parsed.password.length === 0
    && parsed.search.length === 0
    && parsed.hash.length === 0
    && !isRestrictedHost(parsed.hostname, port)
    && !parsed.hostname.endsWith('.local');
  if (!isPublicHttps) {
    context.addIssue({
      code: 'custom',
      message: '自定义端点必须为 https，且不得含凭据、查询参数、片段或内网/环回主机',
    });
  }
});
export type CustomBaseUrl = z.infer<typeof CustomBaseUrlSchema>;

export const StartAiOperationArgsSchema = z.strictObject({
  operationId: StableIdSchema,
  // 只传 provider 标识，不传密钥与请求头；密钥由主进程从系统凭据库读取。
  projectId: StableIdSchema,
  providerId: z.string().min(1),
  taskKind: AiTaskKindSchema,
  prompt: z.string().min(1),
  onChunkCallbackId: z.number().int().positive(),
  slotId: z.string().min(1).optional(),
  baseUrl: CustomBaseUrlSchema.optional(),
  autonomyLevel: z.enum(['L0', 'L1', 'L2', 'L3', 'L4']).optional(),
});
export type StartAiOperationArgs = z.infer<typeof StartAiOperationArgsSchema>;

export const StartAiOperationResultSchema = z.strictObject({
  operationId: StableIdSchema,
  accepted: z.boolean(),
});
export type StartAiOperationResult = z.infer<typeof StartAiOperationResultSchema>;

export const CancelAiOperationArgsSchema = z.strictObject({
  operationId: StableIdSchema,
});
export type CancelAiOperationArgs = z.infer<typeof CancelAiOperationArgsSchema>;

export const CancelAiOperationResultSchema = z.strictObject({
  operationId: StableIdSchema,
  cancelled: z.boolean(),
});
export type CancelAiOperationResult = z.infer<typeof CancelAiOperationResultSchema>;

export const AiStreamChunkSchema = z.strictObject({
  operationId: StableIdSchema,
  deltaText: z.string(),
});
export type AiStreamChunk = z.infer<typeof AiStreamChunkSchema>;

export const AiStreamCompletionSchema = z.strictObject({
  operationId: StableIdSchema,
  reason: z.enum(['completed', 'cancelled', 'failed']),
  errorMessage: z.string().optional(),
});
export type AiStreamCompletion = z.infer<typeof AiStreamCompletionSchema>;

export const AiStatusEventSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('started'),
    operationId: StableIdSchema,
  }),
  z.strictObject({
    status: z.literal('completed'),
    operationId: StableIdSchema,
  }),
  z.strictObject({
    status: z.literal('cancelled'),
    operationId: StableIdSchema,
  }),
  z.strictObject({
    status: z.literal('failed'),
    operationId: StableIdSchema,
    errorMessage: z.string(),
  // 事件名与 Rust 侧广播约定；事件载荷不含密钥或原始请求头。
  }),
]);
export type AiStatusEvent = z.infer<typeof AiStatusEventSchema>;

export const AI_STATUS_EVENT_NAME = 'xiopus://ai/status';
export const EXTERNAL_SCENE_CHANGE_EVENT_NAME = 'xiopus://external-scene-change';


export const CardFileRecordSchema = z.strictObject({
  cardType: z.string().min(1),
  cardId: z.string().min(1),
  relativePath: z.string().min(1),
  content: z.record(z.string(), z.unknown()),
});
export type CardFileRecord = z.infer<typeof CardFileRecordSchema>;

export const LoadProjectCardsArgsSchema = z.strictObject({
  projectId: StableIdSchema,
});
export type LoadProjectCardsArgs = z.infer<typeof LoadProjectCardsArgsSchema>;

export const LoadProjectCardsResultSchema = z.strictObject({
  projectId: StableIdSchema,
  cards: z.array(CardFileRecordSchema),
});
export type LoadProjectCardsResult = z.infer<typeof LoadProjectCardsResultSchema>;

export const CardWriteArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  cardJson: z.record(z.string(), z.unknown()),
});
export type CardWriteArgs = z.infer<typeof CardWriteArgsSchema>;

export const CardWriteResultSchema = z.strictObject({
  cardType: z.string().min(1),
  cardId: z.string().min(1),
  relativePath: z.string().min(1),
  version: z.number().int().positive(),
  eventId: StableIdSchema,
});
export type CardWriteResult = z.infer<typeof CardWriteResultSchema>;

export const SaveWorldCardArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  cardType: z.string().min(1),
  cardJson: z.record(z.string(), z.unknown()),
});
export type SaveWorldCardArgs = z.infer<typeof SaveWorldCardArgsSchema>;

export const DeleteCardArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  cardType: z.string().min(1),
  cardId: z.string().min(1),
});
export type DeleteCardArgs = z.infer<typeof DeleteCardArgsSchema>;

export const CardDeleteResultSchema = z.strictObject({
  cardType: z.string().min(1),
  cardId: z.string().min(1),
  relativePath: z.string().min(1),
  version: z.number().int().positive(),
  eventId: StableIdSchema,
  deleted: z.boolean(),
});
export type CardDeleteResult = z.infer<typeof CardDeleteResultSchema>;

export const StructureNodePayloadSchema = z.strictObject({
  nodeId: StableIdSchema,
  parentNodeId: StableIdSchema.nullable(),
  levelKind: z.enum(['act', 'sequence', 'scene', 'branch']),
  displayTitle: z.string(),
  summary: z.string(),
  status: z.string(),
  narrativeOrder: z.number().int().nonnegative(),
  sceneFileRelativePath: z.string().nullable(),
  formatPresetId: z.string().nullable().optional(),
  writingMode: z.enum(['prose', 'screenplay']).nullable().optional(),
});
export type StructureNodePayload = z.infer<typeof StructureNodePayloadSchema>;

export const LoadProjectStructureArgsSchema = z.strictObject({
  projectId: StableIdSchema,
});
export type LoadProjectStructureArgs = z.infer<typeof LoadProjectStructureArgsSchema>;

export const LoadProjectStructureResultSchema = z.array(StructureNodePayloadSchema);
export type LoadProjectStructureResult = z.infer<typeof LoadProjectStructureResultSchema>;

// 与 structure.rs::validate_relative_scene_path 对齐：路径必须在 scenes/ 下且无 .. 与盘符。
export const SceneFileRelativePathNullableSchema = z.string().refine(
  (relativePath) => {
    const normalized = relativePath.replaceAll('\\', '/');
    return normalized.startsWith('scenes/')
      && !normalized.startsWith('/')
      && !normalized.includes('..')
      && !normalized.includes('\0')
      && !normalized.includes(':')
      && !normalized.endsWith('/')
      && !normalized.endsWith('/.');
  },
  { message: '场景相对路径必须位于 scenes/ 下且不得包含 .. 或盘符' },
);

export const StructureNodeInputSchema = z.strictObject({
  nodeId: StableIdSchema,
  parentNodeId: StableIdSchema.nullable(),
  levelKind: z.enum(['act', 'sequence', 'scene', 'branch']),
  displayTitle: z.string().min(1),
  summary: z.string(),
  status: z.enum([
    'concept',
    'draft',
    'first_draft_complete',
    'revising',
    'needs_patch',
    'finalized',
    'discarded',
  ]),
  narrativeOrder: z.number().int().nonnegative(),
  sceneFileRelativePath: SceneFileRelativePathNullableSchema.nullable(),
  formatPresetId: z.string().nullable().optional(),
  writingMode: z.enum(['prose', 'screenplay']).nullable().optional(),
});
export type StructureNodeInput = z.infer<typeof StructureNodeInputSchema>;

export const SaveProjectStructureArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  nodes: z.array(StructureNodeInputSchema).max(5000),
});
export type SaveProjectStructureArgs = z.infer<typeof SaveProjectStructureArgsSchema>;

export const SaveProjectStructureResultSchema = z.number().int().nonnegative();
export type SaveProjectStructureResult = z.infer<typeof SaveProjectStructureResultSchema>;

export const SnapshotListItemPayloadSchema = z.strictObject({
  snapshotId: StableIdSchema,
  sceneId: StableIdSchema,
  sceneTitle: z.string(),
  label: z.string().nullable(),
  reason: z.string(),
  isLocked: z.boolean(),
  createdAt: z.string(),
  version: z.number().int(),
});
export type SnapshotListItemPayload = z.infer<typeof SnapshotListItemPayloadSchema>;

export const ListProjectSnapshotsArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  sceneId: StableIdSchema.optional(),
  limit: z.number().int().nonnegative().max(200).optional(),
});
export type ListProjectSnapshotsArgs = z.infer<typeof ListProjectSnapshotsArgsSchema>;

export const ListProjectSnapshotsResultSchema = z.array(SnapshotListItemPayloadSchema);
export type ListProjectSnapshotsResult = z.infer<typeof ListProjectSnapshotsResultSchema>;

export const ExportManuscriptFileArgsSchema = z.strictObject({
  targetPath: z.string().min(1),
  content: z.string(),
});
export type ExportManuscriptFileArgs = z.infer<typeof ExportManuscriptFileArgsSchema>;

export const ExportManuscriptFileResultSchema = z.string();
export type ExportManuscriptFileResult = z.infer<typeof ExportManuscriptFileResultSchema>;

// 导出落盘允许中文绝对路径或 SafeRelativePath；两者都不含 .. 与 NUL。
export const ExportTargetPathSchema = z.string().min(1).refine(
  (targetPath) => {
    if (targetPath.includes('\0') || targetPath.includes('..')) {
      return false;
    }
    const normalized = targetPath.replaceAll('\\', '/');
    const isWindowsAbsolute = /^[A-Za-z]:\//.test(normalized);
    return isWindowsAbsolute || normalized.startsWith('/') || SafeRelativePathSchema.safeParse(targetPath).success;
  },
  { message: '导出目标路径不得包含 .. 或 NUL，须为合法绝对路径或相对路径' },
);
export type ExportTargetPath = z.infer<typeof ExportTargetPathSchema>;

export const ExportManuscriptFileBytesArgsSchema = z.strictObject({
  targetPath: ExportTargetPathSchema,
  contentBase64: z.string().min(4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export type ExportManuscriptFileBytesArgs = z.infer<typeof ExportManuscriptFileBytesArgsSchema>;

export const ExportManuscriptFileBytesResultSchema = z.string().min(1);
export type ExportManuscriptFileBytesResult = z.infer<typeof ExportManuscriptFileBytesResultSchema>;

export const ArchiveProjectBackupArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  targetPath: z.string().min(1),
});
export type ArchiveProjectBackupArgs = z.infer<typeof ArchiveProjectBackupArgsSchema>;

export const ArchiveProjectBackupResultSchema = z.string();
export type ArchiveProjectBackupResult = z.infer<typeof ArchiveProjectBackupResultSchema>;

export const CheckIndexIntegrityArgsSchema = z.strictObject({
  projectId: StableIdSchema,
});
export type CheckIndexIntegrityArgs = z.infer<typeof CheckIndexIntegrityArgsSchema>;

export const CheckIndexIntegrityResultSchema = z.strictObject({
  consistent: z.boolean(),
  discrepancyCount: z.number().int().nonnegative(),
  detail: z.string(),
});
export type CheckIndexIntegrityResult = z.infer<typeof CheckIndexIntegrityResultSchema>;

export const ProviderSecretStatusSchema = z.enum(['configured', 'missing']);
export type ProviderSecretStatus = z.infer<typeof ProviderSecretStatusSchema>;

export const SetProviderSecretArgsSchema = z.strictObject({
  providerId: z.string().min(1),
  secret: z.string().min(1),
});
export type SetProviderSecretArgs = z.infer<typeof SetProviderSecretArgsSchema>;

export const SetProviderSecretResultSchema = z.strictObject({
  providerId: z.string().min(1),
  status: z.literal('configured'),
});
export type SetProviderSecretResult = z.infer<typeof SetProviderSecretResultSchema>;

export const DeleteProviderSecretArgsSchema = z.strictObject({
  providerId: z.string().min(1),
});
export type DeleteProviderSecretArgs = z.infer<typeof DeleteProviderSecretArgsSchema>;

export const DeleteProviderSecretResultSchema = z.strictObject({
  providerId: z.string().min(1),
  status: z.literal('missing'),
});
export type DeleteProviderSecretResult = z.infer<typeof DeleteProviderSecretResultSchema>;

export const GetProviderSecretStatusArgsSchema = z.strictObject({
  providerId: z.string().min(1),
});
export type GetProviderSecretStatusArgs = z.infer<typeof GetProviderSecretStatusArgsSchema>;

// 状态查询只返回指纹与已配置标记；任何命令都不返回密钥本体或 Authorization 头。
export const GetProviderSecretStatusResultSchema = z.strictObject({
  providerId: z.string().min(1),
  status: ProviderSecretStatusSchema,
  fingerprint: z.string().nullable(),
});
export type GetProviderSecretStatusResult = z.infer<typeof GetProviderSecretStatusResultSchema>;

// recovery.rs 的 UncleanDraft 已为 camelCase，与命令契约一致。
export const UncleanDraftPayloadSchema = z.strictObject({
  projectId: z.string().min(1),
  sceneRelativePath: z.string().min(1),
  contentHash: z.string().min(1),
  markedAt: z.string(),
});
export type UncleanDraftPayload = z.infer<typeof UncleanDraftPayloadSchema>;

export const ListUncleanDraftsArgsSchema = z.strictObject({
  dataDirectory: z.string().min(1),
});
export type ListUncleanDraftsArgs = z.infer<typeof ListUncleanDraftsArgsSchema>;

export const ListUncleanDraftsResultSchema = z.array(UncleanDraftPayloadSchema);
export type ListUncleanDraftsResult = z.infer<typeof ListUncleanDraftsResultSchema>;

// trash.rs 的 TrashEntry / TrashReferenceImpact 无 serde rename_all，按 snake_case 暴露。
export const TrashReferenceImpactSchema = z.strictObject({
  referencing_card_paths: z.array(z.string()),
  referencing_scene_paths: z.array(z.string()),
  referencing_scene_card_paths: z.array(z.string()),
});
export type TrashReferenceImpact = z.infer<typeof TrashReferenceImpactSchema>;

export const TrashEntryPayloadSchema = z.strictObject({
  trash_id: StableIdSchema,
  project_id: StableIdSchema,
  original_relative_path: SafeRelativePathSchema,
  trashed_relative_path: SafeRelativePathSchema,
  content_hash: z.string().min(1),
  deleted_at: z.string(),
  reference_impact: TrashReferenceImpactSchema,
});
export type TrashEntryPayload = z.infer<typeof TrashEntryPayloadSchema>;

export const ListTrashEntriesArgsSchema = z.strictObject({
  projectId: StableIdSchema,
});
export type ListTrashEntriesArgs = z.infer<typeof ListTrashEntriesArgsSchema>;

export const ListTrashEntriesResultSchema = z.array(TrashEntryPayloadSchema);
export type ListTrashEntriesResult = z.infer<typeof ListTrashEntriesResultSchema>;

export const SoftDeleteSceneArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  originalRelativePath: SafeRelativePathSchema,
});
export type SoftDeleteSceneArgs = z.infer<typeof SoftDeleteSceneArgsSchema>;

export const SoftDeleteSceneResultSchema = TrashEntryPayloadSchema;
export type SoftDeleteSceneResult = z.infer<typeof SoftDeleteSceneResultSchema>;

export const RestoreFromTrashArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  trashId: StableIdSchema,
});
export type RestoreFromTrashArgs = z.infer<typeof RestoreFromTrashArgsSchema>;

export const RestoreFromTrashResultSchema = TrashEntryPayloadSchema;
export type RestoreFromTrashResult = z.infer<typeof RestoreFromTrashResultSchema>;

export const PurgeExpiredTrashArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  retentionDays: z.number().int().nonnegative().default(30),
});
export type PurgeExpiredTrashArgs = z.infer<typeof PurgeExpiredTrashArgsSchema>;

export const PurgeExpiredTrashResultSchema = z.strictObject({
  removedCount: z.number().int().nonnegative(),
  remainingCount: z.number().int().nonnegative(),
  removedTrashIds: z.array(StableIdSchema),
});
export type PurgeExpiredTrashResult = z.infer<typeof PurgeExpiredTrashResultSchema>;

// external_watch.rs 的 ExternalSceneChangeEvent 已为 camelCase。
export const ExternalSceneChangeStatusSchema = z.enum(['unchanged', 'modified', 'missing']);
export type ExternalSceneChangeStatus = z.infer<typeof ExternalSceneChangeStatusSchema>;

export const ExternalSceneChangeEventSchema = z.strictObject({
  projectDirectory: z.string().min(1),
  relativePath: SafeRelativePathSchema,
  expectedContentHash: z.string(),
  observedContentHash: z.string().nullable(),
  status: ExternalSceneChangeStatusSchema,
});
export type ExternalSceneChangeEvent = z.infer<typeof ExternalSceneChangeEventSchema>;

export const CheckExternalSceneChangesArgsSchema = z.strictObject({
  projectDirectory: ProjectDirectorySchema,
  expectedHashes: z.record(SafeRelativePathSchema, z.string()),
});
export type CheckExternalSceneChangesArgs = z.infer<typeof CheckExternalSceneChangesArgsSchema>;

export const CheckExternalSceneChangesResultSchema = z.array(ExternalSceneChangeEventSchema);
export type CheckExternalSceneChangesResult = z.infer<typeof CheckExternalSceneChangesResultSchema>;

export const TestProviderConnectionArgsSchema = z.strictObject({
  providerId: z.string().min(1),
  customBaseUrl: CustomBaseUrlSchema.optional(),
});
export type TestProviderConnectionArgs = z.infer<typeof TestProviderConnectionArgsSchema>;

// ProviderConnectionResult 有 camelCase rename_all；返回只含连通性状态，不含密钥或请求头。
export const TestProviderConnectionResultSchema = z.strictObject({
  connected: z.boolean(),
  providerId: z.string().min(1),
  statusMessage: z.string(),
  latencyMs: z.number().int().nonnegative().nullable(),
});
export type TestProviderConnectionResult = z.infer<typeof TestProviderConnectionResultSchema>;

export const DraftRecoveryStatusSchema = z.enum(['unchanged', 'modified', 'missing', 'conflict']);
export type DraftRecoveryStatus = z.infer<typeof DraftRecoveryStatusSchema>;

export const DraftRecoveryCandidatePayloadSchema = z.strictObject({
  projectId: z.string().min(1),
  sceneRelativePath: SafeRelativePathSchema,
  markedAt: z.string(),
  status: DraftRecoveryStatusSchema,
  currentHash: z.string().nullable(),
  markerHash: z.string(),
});
export type DraftRecoveryCandidatePayload = z.infer<typeof DraftRecoveryCandidatePayloadSchema>;

export const ListDraftRecoveryCandidatesArgsSchema = z.strictObject({
  dataDirectory: z.string().min(1),
});
export type ListDraftRecoveryCandidatesArgs = z.infer<typeof ListDraftRecoveryCandidatesArgsSchema>;

export const ListDraftRecoveryCandidatesResultSchema = z.array(DraftRecoveryCandidatePayloadSchema);
export type ListDraftRecoveryCandidatesResult = z.infer<typeof ListDraftRecoveryCandidatesResultSchema>;

export const ClearDirtyMarkerArgsSchema = z.strictObject({
  sceneRelativePath: SafeRelativePathSchema,
});
export type ClearDirtyMarkerArgs = z.infer<typeof ClearDirtyMarkerArgsSchema>;

export const ClearDirtyMarkerResultSchema = z.boolean();
export type ClearDirtyMarkerResult = z.infer<typeof ClearDirtyMarkerResultSchema>;

export const ApplySnapshotRetentionPolicyArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  maxCountPerScene: z.number().int().positive().optional(),
  retainDays: z.number().int().nonnegative().optional(),
  keepLocked: z.boolean().optional(),
});
export type ApplySnapshotRetentionPolicyArgs = z.infer<typeof ApplySnapshotRetentionPolicyArgsSchema>;

export const ApplySnapshotRetentionPolicyResultSchema = z.strictObject({
  removedCount: z.number().int().nonnegative(),
  remainingCount: z.number().int().nonnegative(),
  removedSnapshotIds: z.array(StableIdSchema),
});
export type ApplySnapshotRetentionPolicyResult = z.infer<typeof ApplySnapshotRetentionPolicyResultSchema>;

export const SetSnapshotLockArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  snapshotId: StableIdSchema,
  locked: z.boolean(),
});
export type SetSnapshotLockArgs = z.infer<typeof SetSnapshotLockArgsSchema>;

export const SetSnapshotLockResultSchema = z.boolean();
export type SetSnapshotLockResult = z.infer<typeof SetSnapshotLockResultSchema>;

export const ManifestHashSchema = z.string().regex(/^[0-9a-fA-F]{64}$/);

export const CreateCardSnapshotArgsSchema = z.strictObject({
  projectId: StableIdSchema,
});
export type CreateCardSnapshotArgs = z.infer<typeof CreateCardSnapshotArgsSchema>;

export const CreateCardSnapshotResultSchema = z.strictObject({
  manifestHash: ManifestHashSchema,
  fileCount: z.number().int().nonnegative(),
});
export type CreateCardSnapshotResult = z.infer<typeof CreateCardSnapshotResultSchema>;

export const RestoreCardSnapshotArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  manifestHash: ManifestHashSchema,
});
export type RestoreCardSnapshotArgs = z.infer<typeof RestoreCardSnapshotArgsSchema>;

export const RestoreCardSnapshotResultSchema = z.strictObject({
  manifestHash: ManifestHashSchema,
  fileCount: z.number().int().nonnegative(),
  beforeRestoreManifestHash: ManifestHashSchema,
});
export type RestoreCardSnapshotResult = z.infer<typeof RestoreCardSnapshotResultSchema>;

export const EventLogEntrySchema = z.strictObject({
  eventId: StableIdSchema,
  entityId: z.string().min(1),
  entityType: z.string().min(1),
  version: z.number().int().positive(),
  occurredAt: z.string().datetime(),
  source: z.enum(['human', 'ai']),
  autonomyLevel: z.enum(['L0', 'L1', 'L2', 'L3', 'L4']),
  adoptionStatus: z.enum(['pending', 'accepted', 'rejected', 'edited', 'not_applicable']),
  sourceOperationId: z.string().nullable(),
  summary: z.string(),
});
export type EventLogEntry = z.infer<typeof EventLogEntrySchema>;

export const ListProjectEventLogArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  limit: z.number().int().positive().max(500).optional(),
});
export type ListProjectEventLogArgs = z.infer<typeof ListProjectEventLogArgsSchema>;

export const ListProjectEventLogResultSchema = z.array(EventLogEntrySchema);
export type ListProjectEventLogResult = z.infer<typeof ListProjectEventLogResultSchema>;

export const ScheduledCheckpointPolicySchema = z.strictObject({
  enabled: z.boolean(),
  intervalMinutes: z.number().int().min(1).max(1440),
  onlyWhenSceneDirty: z.boolean(),
  excludeLockedSnapshots: z.boolean(),
});
export type ScheduledCheckpointPolicy = z.infer<typeof ScheduledCheckpointPolicySchema>;

export const GetScheduledCheckpointPolicyArgsSchema = z.strictObject({});
export type GetScheduledCheckpointPolicyArgs = z.infer<typeof GetScheduledCheckpointPolicyArgsSchema>;

export const GetScheduledCheckpointPolicyResultSchema = ScheduledCheckpointPolicySchema;
export type GetScheduledCheckpointPolicyResult = z.infer<typeof GetScheduledCheckpointPolicyResultSchema>;

export const SetScheduledCheckpointPolicyArgsSchema = z.strictObject({
  enabled: z.boolean(),
  intervalMinutes: z.number().int().min(1).max(1440),
  onlyWhenSceneDirty: z.boolean().optional(),
  excludeLockedSnapshots: z.boolean().optional(),
});
export type SetScheduledCheckpointPolicyArgs = z.infer<typeof SetScheduledCheckpointPolicyArgsSchema>;

export const SetScheduledCheckpointPolicyResultSchema = ScheduledCheckpointPolicySchema;
export type SetScheduledCheckpointPolicyResult = z.infer<typeof SetScheduledCheckpointPolicyResultSchema>;

export const SavePrintableHtmlPayloadArgsSchema = z.strictObject({
  html: z.string().min(1),
  outputPath: z.string().min(1),
});
export type SavePrintableHtmlPayloadArgs = z.infer<typeof SavePrintableHtmlPayloadArgsSchema>;

export const SavePrintableHtmlPayloadResultSchema = z.strictObject({
  outputPath: z.string().min(1),
  htmlBytes: z.number().int().nonnegative(),
  producedPdf: z.literal(false),
});
export type SavePrintableHtmlPayloadResult = z.infer<typeof SavePrintableHtmlPayloadResultSchema>;

export const PrintPrintableHtmlArgsSchema = z.strictObject({
  html: z.string().min(1),
});
export type PrintPrintableHtmlArgs = z.infer<typeof PrintPrintableHtmlArgsSchema>;

export const PrintPrintableHtmlResultSchema = z.literal(true);
export type PrintPrintableHtmlResult = z.infer<typeof PrintPrintableHtmlResultSchema>;

// 四类持久化数据的契约与 Rust 卡片白名单保持同构；cardJson 只承载声明式 JSON，不含密钥或请求头。
export const PersistenceCardTypeSchema = z.enum([
  'smart_view_store',
  'context_preset_store',
  'operation_history_store',
  'usage_summary_store',
  'keymap_binding_store',
  'appearance_setting_store',
]);
export type PersistenceCardType = z.infer<typeof PersistenceCardTypeSchema>;

// settingKey 同时作为卡片文件名，复用安全相对路径规则防止 .. 与盘符逃逸。
export const PersistenceSettingKeySchema = SafeRelativePathSchema.max(128);
export const PersistenceDocumentSchema = z.record(z.string(), z.unknown());

export const LoadPersistenceSettingArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  cardType: PersistenceCardTypeSchema,
  settingKey: PersistenceSettingKeySchema,
});
export type LoadPersistenceSettingArgs = z.infer<typeof LoadPersistenceSettingArgsSchema>;

export const SavePersistenceSettingArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  cardType: PersistenceCardTypeSchema,
  settingKey: PersistenceSettingKeySchema,
  document: PersistenceDocumentSchema,
});
export type SavePersistenceSettingArgs = z.infer<typeof SavePersistenceSettingArgsSchema>;

export const DeletePersistenceSettingArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  cardType: PersistenceCardTypeSchema,
  settingKey: PersistenceSettingKeySchema,
});
export type DeletePersistenceSettingArgs = z.infer<typeof DeletePersistenceSettingArgsSchema>;

// 与 core/workspace/smart-view-store.ts 的 SmartViewStoreDocumentSchema 对齐。
export const TagGroupPayloadSchema = z.strictObject({
  groupId: StableIdSchema,
  name: z.string().trim().min(1),
  tags: z.array(z.string().trim().min(1)).min(1),
  color: z.string().default(''),
});
export type TagGroupPayload = z.infer<typeof TagGroupPayloadSchema>;

export const NodeStatusPayloadSchema = z.enum([
  'concept',
  'draft',
  'first_draft_complete',
  'revising',
  'needs_patch',
  'finalized',
  'discarded',
]);
export const WordCountRangePayloadSchema = z.strictObject({
  min: z.number().int().nonnegative().nullable().default(null),
  max: z.number().int().nonnegative().nullable().default(null),
}).refine((range) => range.min === null || range.max === null || range.min <= range.max, {
  message: '字数下限不能大于上限',
  path: ['max'],
});
export const SmartViewFilterPayloadSchema = z.strictObject({
  statuses: z.array(NodeStatusPayloadSchema).default([]),
  tags: z.array(z.string().trim().min(1)).default([]),
  tagMatchMode: z.enum(['any', 'all']).default('any'),
  characterIds: z.array(StableIdSchema).default([]),
  wordCountRange: WordCountRangePayloadSchema.nullable().default(null),
});
export type SmartViewFilterPayload = z.infer<typeof SmartViewFilterPayloadSchema>;

export const SmartViewPayloadSchema = z.strictObject({
  viewId: StableIdSchema,
  name: z.string().trim().min(1),
  filter: SmartViewFilterPayloadSchema,
});
export type SmartViewPayload = z.infer<typeof SmartViewPayloadSchema>;

export const SmartViewStoreDocumentPayloadSchema = z.strictObject({
  version: z.literal(1),
  tagGroups: z.array(TagGroupPayloadSchema).default([]),
  smartViews: z.array(SmartViewPayloadSchema).default([]),
  activeFilter: SmartViewFilterPayloadSchema.nullable().default(null),
});
export type SmartViewStoreDocumentPayload = z.infer<typeof SmartViewStoreDocumentPayloadSchema>;

// 与 core/context/context-preset-store.ts 的 ContextPresetSchema 对齐。
export const ContextPresetPayloadSchema = z.strictObject({
  presetId: StableIdSchema,
  name: z.string().trim().min(1),
  fixedSegmentIds: z.array(z.string().min(1)).default([]),
  excludedSegmentIds: z.array(z.string().min(1)).default([]),
  tokenBudget: z.number().int().positive(),
  reservedOutputTokens: z.number().int().nonnegative().optional(),
}).refine(
  (preset) => preset.fixedSegmentIds.every((fixedId) => !preset.excludedSegmentIds.includes(fixedId)),
  { message: '固定段与排除段不能重叠', path: ['excludedSegmentIds'] },
);
export type ContextPresetPayload = z.infer<typeof ContextPresetPayloadSchema>;

export const ContextPresetStorePayloadSchema = z.strictObject({
  presets: z.array(ContextPresetPayloadSchema).default([]),
});
export type ContextPresetStorePayload = z.infer<typeof ContextPresetStorePayloadSchema>;

// 与 core/ai/operation-history.ts 的 OperationHistoryEntrySchema 对齐，不含任何密钥或请求头。
export const AiTaskSlotPayloadSchema = z.enum([
  'long-form-review',
  'continue-prose',
  'polish-prose',
  'summary-extraction',
  'card-fact-extraction',
  'dialogue-polish',
]);
export const AiOperationStatusPayloadSchema = z.enum([
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
]);
export const AutonomyLevelPayloadSchema = z.enum(['L0', 'L1', 'L2', 'L3', 'L4']);
export const OperationRetryReasonPayloadSchema = z.enum([
  'network_error',
  'rate_limited',
  'structured_output_invalid',
  'stop_reason_incomplete',
  'user_regenerate',
  'model_switch',
  'cancelled',
]);
export const AiUsagePayloadSchema = z.strictObject({
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  cacheWriteTokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  costUsd: z.number().nonnegative().default(0),
});
export type AiUsagePayload = z.infer<typeof AiUsagePayloadSchema>;

export const OperationHistoryEntryPayloadSchema = z.strictObject({
  entryId: z.string().min(1),
  operationId: z.string().min(1),
  projectId: z.string().min(1),
  rootOperationId: z.string().min(1),
  attemptNumber: z.number().int().positive(),
  slotId: AiTaskSlotPayloadSchema,
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  snapshotId: z.string().min(1),
  autonomyLevel: AutonomyLevelPayloadSchema,
  status: AiOperationStatusPayloadSchema,
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
  usage: AiUsagePayloadSchema.nullable(),
  retryReason: OperationRetryReasonPayloadSchema.nullable(),
  parentOperationId: z.string().min(1).nullable(),
  errorMessage: z.string().nullable(),
  idempotencyKey: z.string().min(1),
});
export type OperationHistoryEntryPayload = z.infer<typeof OperationHistoryEntryPayloadSchema>;

export const OperationHistoryStorePayloadSchema = z.strictObject({
  entries: z.array(OperationHistoryEntryPayloadSchema).default([]),
});
export type OperationHistoryStorePayload = z.infer<typeof OperationHistoryStorePayloadSchema>;

// 与 core/ai/usage-summary.ts 的 UsageRecordForSummarySchema 对齐。
export const UsageRecordPayloadSchema = z.strictObject({
  operationId: z.string().min(1),
  projectId: z.string().min(1),
  slotId: AiTaskSlotPayloadSchema,
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  recordedAt: z.string().datetime(),
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  cacheWriteTokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  costUsd: z.number().nonnegative().default(0),
  priced: z.boolean().default(false),
});
export type UsageRecordPayload = z.infer<typeof UsageRecordPayloadSchema>;

export const UsageSummaryStorePayloadSchema = z.strictObject({
  records: z.array(UsageRecordPayloadSchema).default([]),
});
export type UsageSummaryStorePayload = z.infer<typeof UsageSummaryStorePayloadSchema>;

// 与 features/interaction/keymap.ts 的 KeymapBinding 及 features/theme/contrast-mode.ts 对齐。
export const KeymapBindingPayloadSchema = z.strictObject({
  commandId: z.string().min(1),
  label: z.string().min(1),
  hotkey: z.string().min(1),
  enabled: z.boolean().default(true),
  scope: z.string().min(1).optional(),
  description: z.string().optional(),
});
export type KeymapBindingPayload = z.infer<typeof KeymapBindingPayloadSchema>;

export const KeymapBindingStorePayloadSchema = z.strictObject({
  bindings: z.array(KeymapBindingPayloadSchema).default([]),
});
export type KeymapBindingStorePayload = z.infer<typeof KeymapBindingStorePayloadSchema>;

export const AppearanceSettingPayloadSchema = z.strictObject({
  themeName: z.enum(['light', 'dark']),
  contrastMode: z.enum(['normal', 'high']),
  fontSize: z.number().int().min(12).max(32),
  lineHeight: z.number().min(1).max(3),
  paperColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  pageWidth: z.number().int().min(480).max(1600),
});
export type AppearanceSettingPayload = z.infer<typeof AppearanceSettingPayloadSchema>;

export const SaveTypedPersistenceCardArgsSchema = z.strictObject({
  projectId: StableIdSchema,
  cardType: PersistenceCardTypeSchema,
  settingKey: PersistenceSettingKeySchema,
  document: z.union([
    SmartViewStoreDocumentPayloadSchema,
    ContextPresetStorePayloadSchema,
    OperationHistoryStorePayloadSchema,
    UsageSummaryStorePayloadSchema,
    KeymapBindingStorePayloadSchema,
    AppearanceSettingPayloadSchema,
  ]),
});
export type SaveTypedPersistenceCardArgs = z.infer<typeof SaveTypedPersistenceCardArgsSchema>;

export interface PlatformCommandContract {
  check_backend_connection: {
    args: CheckBackendConnectionArgs;
    result: CheckBackendConnectionResult;
  };
  fetch_sqlite_compile_options: {
    args: FetchSqliteCompileOptionsArgs;
    result: FetchSqliteCompileOptionsResult;
  };
  load_scene_text: {
    args: LoadSceneTextArgs;
    result: LoadSceneTextResult;
  };
  save_scene_text: {
    args: SaveSceneTextArgs;
    result: SaveSceneTextResult;
  };
  list_projects: {
    args: ListProjectsArgs;
    result: ListProjectsResult;
  };
  create_project: {
    args: CreateProjectArgs;
    result: CreateProjectResult;
  };
  search_manuscript: {
    args: SearchManuscriptArgs;
    result: SearchManuscriptResult;
  };
  replace_manuscript: {
    args: ReplaceManuscriptArgs;
    result: ReplaceManuscriptResult;
  };
  import_external_manuscript: {
    args: ImportExternalManuscriptArgs;
    result: ImportExternalManuscriptResult;
  };
  fetch_word_count: {
    args: FetchWordCountArgs;
    result: FetchWordCountResult;
  };
  create_snapshot: {
    args: CreateSnapshotArgs;
    result: CreateSnapshotResult;
  };
  restore_snapshot: {
    args: RestoreSnapshotArgs;
    result: RestoreSnapshotResult;
  };
  start_ai_operation: {
    args: StartAiOperationArgs;
    result: StartAiOperationResult;
  };
  cancel_ai_operation: {
    args: CancelAiOperationArgs;
    result: CancelAiOperationResult;
  };
  load_project_cards: {
    args: LoadProjectCardsArgs;
    result: LoadProjectCardsResult;
  };
  save_character_card: {
    args: CardWriteArgs;
    result: CardWriteResult;
  };
  save_scene_card: {
    args: CardWriteArgs;
    result: CardWriteResult;
  };
  save_world_card: {
    args: SaveWorldCardArgs;
    result: CardWriteResult;
  };
  delete_card: {
    args: DeleteCardArgs;
    result: CardDeleteResult;
  };
  load_project_structure: {
    args: LoadProjectStructureArgs;
    result: LoadProjectStructureResult;
  };
  save_project_structure: {
    args: SaveProjectStructureArgs;
    result: SaveProjectStructureResult;
  };
  list_project_snapshots: {
    args: ListProjectSnapshotsArgs;
    result: ListProjectSnapshotsResult;
  };
  export_manuscript_file: {
    args: ExportManuscriptFileArgs;
    result: ExportManuscriptFileResult;
  };
  export_manuscript_file_bytes: {
    args: ExportManuscriptFileBytesArgs;
    result: ExportManuscriptFileBytesResult;
  };
  archive_project_backup: {
    args: ArchiveProjectBackupArgs;
    result: ArchiveProjectBackupResult;
  };
  check_index_integrity: {
    args: CheckIndexIntegrityArgs;
    result: CheckIndexIntegrityResult;
  };
  set_provider_secret: {
    args: SetProviderSecretArgs;
    result: SetProviderSecretResult;
  };
  delete_provider_secret: {
    args: DeleteProviderSecretArgs;
    result: DeleteProviderSecretResult;
  };
  get_provider_secret_status: {
    args: GetProviderSecretStatusArgs;
    result: GetProviderSecretStatusResult;
  };
  list_unclean_drafts: {
    args: ListUncleanDraftsArgs;
    result: ListUncleanDraftsResult;
  };
  list_trash_entries: {
    args: ListTrashEntriesArgs;
    result: ListTrashEntriesResult;
  };
  soft_delete_scene: {
    args: SoftDeleteSceneArgs;
    result: SoftDeleteSceneResult;
  };
  restore_from_trash: {
    args: RestoreFromTrashArgs;
    result: RestoreFromTrashResult;
  };
  purge_expired_trash: {
    args: PurgeExpiredTrashArgs;
    result: PurgeExpiredTrashResult;
  };
  check_external_scene_changes: {
    args: CheckExternalSceneChangesArgs;
    result: CheckExternalSceneChangesResult;
  };
  test_provider_connection: {
    args: TestProviderConnectionArgs;
    result: TestProviderConnectionResult;
  };
  list_draft_recovery_candidates: {
    args: ListDraftRecoveryCandidatesArgs;
    result: ListDraftRecoveryCandidatesResult;
  };
  clear_dirty_marker: {
    args: ClearDirtyMarkerArgs;
    result: ClearDirtyMarkerResult;
  };
  apply_snapshot_retention_policy: {
    args: ApplySnapshotRetentionPolicyArgs;
    result: ApplySnapshotRetentionPolicyResult;
  };
  set_snapshot_lock: {
    args: SetSnapshotLockArgs;
    result: SetSnapshotLockResult;
  };
  create_card_snapshot: {
    args: CreateCardSnapshotArgs;
    result: CreateCardSnapshotResult;
  };
  restore_card_snapshot: {
    args: RestoreCardSnapshotArgs;
    result: RestoreCardSnapshotResult;
  };
  list_project_event_log: {
    args: ListProjectEventLogArgs;
    result: ListProjectEventLogResult;
  };
  get_scheduled_checkpoint_policy: {
    args: GetScheduledCheckpointPolicyArgs;
    result: GetScheduledCheckpointPolicyResult;
  };
  set_scheduled_checkpoint_policy: {
    args: SetScheduledCheckpointPolicyArgs;
    result: SetScheduledCheckpointPolicyResult;
  };
  save_printable_html_payload: {
    args: SavePrintableHtmlPayloadArgs;
    result: SavePrintableHtmlPayloadResult;
  };
  print_printable_html: {
    args: PrintPrintableHtmlArgs;
    result: PrintPrintableHtmlResult;
  };
  load_persistence_setting: {
    args: LoadPersistenceSettingArgs;
    result: z.infer<typeof PersistenceDocumentSchema>;
  };
  save_persistence_setting: {
    args: SavePersistenceSettingArgs;
    result: z.infer<typeof PersistenceDocumentSchema>;
  };
  delete_persistence_setting: {
    args: DeletePersistenceSettingArgs;
    result: boolean;
  };
}

export type PlatformCommandName = keyof PlatformCommandContract;

export type PlatformCommandCall = {
  [CommandName in PlatformCommandName]: {
    args: z.input<(typeof COMMAND_ARGS_SCHEMAS)[CommandName]>;
    result: z.output<(typeof COMMAND_RESULT_SCHEMAS)[CommandName]>;
  };
};

export const PLATFORM_COMMAND_NAMES: readonly PlatformCommandName[] = [
  'check_backend_connection',
  'fetch_sqlite_compile_options',
  'load_scene_text',
  'save_scene_text',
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
  'load_project_cards',
  'save_character_card',
  'save_scene_card',
  'save_world_card',
  'delete_card',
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
  'save_printable_html_payload',
  'print_printable_html',
  'load_persistence_setting',
  'save_persistence_setting',
  'delete_persistence_setting',
];

type ArgsSchemas = {
  [CommandName in PlatformCommandName]: z.ZodType<PlatformCommandContract[CommandName]['args']>;
};

type ResultSchemas = {
  [CommandName in PlatformCommandName]: z.ZodType<PlatformCommandContract[CommandName]['result']>;
};

export const COMMAND_ARGS_SCHEMAS: ArgsSchemas = {
  check_backend_connection: CheckBackendConnectionArgsSchema,
  fetch_sqlite_compile_options: FetchSqliteCompileOptionsArgsSchema,
  load_scene_text: LoadSceneTextArgsSchema,
  save_scene_text: SaveSceneTextArgsSchema,
  list_projects: ListProjectsArgsSchema,
  create_project: CreateProjectArgsSchema,
  search_manuscript: SearchManuscriptArgsSchema,
  replace_manuscript: ReplaceManuscriptArgsSchema,
  import_external_manuscript: ImportExternalManuscriptArgsSchema,
  fetch_word_count: FetchWordCountArgsSchema,
  create_snapshot: CreateSnapshotArgsSchema,
  restore_snapshot: RestoreSnapshotArgsSchema,
  start_ai_operation: StartAiOperationArgsSchema,
  cancel_ai_operation: CancelAiOperationArgsSchema,
  load_project_cards: LoadProjectCardsArgsSchema,
  save_character_card: CardWriteArgsSchema,
  save_scene_card: CardWriteArgsSchema,
  save_world_card: SaveWorldCardArgsSchema,
  delete_card: DeleteCardArgsSchema,
  load_project_structure: LoadProjectStructureArgsSchema,
  save_project_structure: SaveProjectStructureArgsSchema,
  list_project_snapshots: ListProjectSnapshotsArgsSchema,
  export_manuscript_file: ExportManuscriptFileArgsSchema,
  export_manuscript_file_bytes: ExportManuscriptFileBytesArgsSchema,
  list_draft_recovery_candidates: ListDraftRecoveryCandidatesArgsSchema,
  clear_dirty_marker: ClearDirtyMarkerArgsSchema,
  apply_snapshot_retention_policy: ApplySnapshotRetentionPolicyArgsSchema,
  set_snapshot_lock: SetSnapshotLockArgsSchema,
  create_card_snapshot: CreateCardSnapshotArgsSchema,
  restore_card_snapshot: RestoreCardSnapshotArgsSchema,
  list_project_event_log: ListProjectEventLogArgsSchema,
  get_scheduled_checkpoint_policy: GetScheduledCheckpointPolicyArgsSchema,
  set_scheduled_checkpoint_policy: SetScheduledCheckpointPolicyArgsSchema,
  archive_project_backup: ArchiveProjectBackupArgsSchema,
  check_index_integrity: CheckIndexIntegrityArgsSchema,
  set_provider_secret: SetProviderSecretArgsSchema,
  delete_provider_secret: DeleteProviderSecretArgsSchema,
  get_provider_secret_status: GetProviderSecretStatusArgsSchema,
  list_unclean_drafts: ListUncleanDraftsArgsSchema,
  list_trash_entries: ListTrashEntriesArgsSchema,
  soft_delete_scene: SoftDeleteSceneArgsSchema,
  restore_from_trash: RestoreFromTrashArgsSchema,
  purge_expired_trash: PurgeExpiredTrashArgsSchema,
  check_external_scene_changes: CheckExternalSceneChangesArgsSchema,
  test_provider_connection: TestProviderConnectionArgsSchema,
  save_printable_html_payload: SavePrintableHtmlPayloadArgsSchema,
  print_printable_html: PrintPrintableHtmlArgsSchema,
  load_persistence_setting: LoadPersistenceSettingArgsSchema,
  save_persistence_setting: SavePersistenceSettingArgsSchema,
  delete_persistence_setting: DeletePersistenceSettingArgsSchema,
};

export const COMMAND_RESULT_SCHEMAS: ResultSchemas = {
  check_backend_connection: CheckBackendConnectionResultSchema,
  fetch_sqlite_compile_options: FetchSqliteCompileOptionsResultSchema,
  load_scene_text: LoadSceneTextResultSchema,
  save_scene_text: SaveSceneTextResultSchema,
  list_projects: ListProjectsResultSchema,
  create_project: CreateProjectResultSchema,
  search_manuscript: SearchManuscriptResultSchema,
  replace_manuscript: ReplaceManuscriptResultSchema,
  import_external_manuscript: ImportExternalManuscriptResultSchema,
  fetch_word_count: FetchWordCountResultSchema,
  create_snapshot: CreateSnapshotResultSchema,
  restore_snapshot: RestoreSnapshotResultSchema,
  start_ai_operation: StartAiOperationResultSchema,
  cancel_ai_operation: CancelAiOperationResultSchema,
  load_project_cards: LoadProjectCardsResultSchema,
  save_character_card: CardWriteResultSchema,
  save_scene_card: CardWriteResultSchema,
  save_world_card: CardWriteResultSchema,
  delete_card: CardDeleteResultSchema,
  load_project_structure: LoadProjectStructureResultSchema,
  save_project_structure: SaveProjectStructureResultSchema,
  list_project_snapshots: ListProjectSnapshotsResultSchema,
  export_manuscript_file: ExportManuscriptFileResultSchema,
  export_manuscript_file_bytes: ExportManuscriptFileBytesResultSchema,
  list_draft_recovery_candidates: ListDraftRecoveryCandidatesResultSchema,
  clear_dirty_marker: ClearDirtyMarkerResultSchema,
  apply_snapshot_retention_policy: ApplySnapshotRetentionPolicyResultSchema,
  set_snapshot_lock: SetSnapshotLockResultSchema,
  create_card_snapshot: CreateCardSnapshotResultSchema,
  restore_card_snapshot: RestoreCardSnapshotResultSchema,
  list_project_event_log: ListProjectEventLogResultSchema,
  get_scheduled_checkpoint_policy: GetScheduledCheckpointPolicyResultSchema,
  set_scheduled_checkpoint_policy: SetScheduledCheckpointPolicyResultSchema,
  archive_project_backup: ArchiveProjectBackupResultSchema,
  check_index_integrity: CheckIndexIntegrityResultSchema,
  set_provider_secret: SetProviderSecretResultSchema,
  delete_provider_secret: DeleteProviderSecretResultSchema,
  get_provider_secret_status: GetProviderSecretStatusResultSchema,
  list_unclean_drafts: ListUncleanDraftsResultSchema,
  list_trash_entries: ListTrashEntriesResultSchema,
  soft_delete_scene: SoftDeleteSceneResultSchema,
  restore_from_trash: RestoreFromTrashResultSchema,
  purge_expired_trash: PurgeExpiredTrashResultSchema,
  check_external_scene_changes: CheckExternalSceneChangesResultSchema,
  test_provider_connection: TestProviderConnectionResultSchema,
  save_printable_html_payload: SavePrintableHtmlPayloadResultSchema,
  print_printable_html: PrintPrintableHtmlResultSchema,
  load_persistence_setting: PersistenceDocumentSchema,
  save_persistence_setting: PersistenceDocumentSchema,
  delete_persistence_setting: z.boolean(),
};
