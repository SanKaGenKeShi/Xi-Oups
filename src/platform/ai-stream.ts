import { Channel } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { v7 as uuidv7 } from 'uuid';
import {
  AI_STATUS_EVENT_NAME,
  AiStatusEventSchema,
  AiStreamChunkSchema,
  AiStreamCompletionSchema,
  type AiStatusEvent,
  type AiStreamChunk,
  type AiStreamCompletion,
  type AiTaskKind,
} from './commands';
import { invokePlatformCommand, platformClient } from './tauri-client';

export interface AiStreamOptions {
  operationId: string;
  projectId: string;
  providerId: string;
  taskKind: AiTaskKind;
  prompt: string;
  slotId?: string;
  baseUrl?: string;
  autonomyLevel?: 'L0' | 'L1' | 'L2' | 'L3' | 'L4';
  onChunk: (chunk: AiStreamChunk) => void;
  onCompletion?: (completion: AiStreamCompletion) => void;
  onStatus?: (status: AiStatusEvent) => void;
}

export interface AiStreamHandle {
  readonly operationId: string;
  readonly completion: Promise<AiStreamCompletion>;
  // 前端 drop 不会取消 Rust 任务，调用方必须显式调用 cancel 命令。
  cancel: () => Promise<boolean>;
}

interface PendingStream {
  resolve: (completion: AiStreamCompletion) => void;
  onChunk: (chunk: AiStreamChunk) => void;
  onCompletion?: (completion: AiStreamCompletion) => void;
  onStatus?: (status: AiStatusEvent) => void;
  unlistenStatus: UnlistenFn;
}

const pendingStreams = new Map<string, PendingStream>();

function finishStream(
  operationId: string,
  completion: AiStreamCompletion,
  cleanup: boolean,
): void {
  const pending = pendingStreams.get(operationId);
  if (pending === undefined) {
    return;
  }
  if (cleanup) {
    pendingStreams.delete(operationId);
    pending.unlistenStatus();
  }
  pending.onCompletion?.(completion);
  pending.resolve(completion);
}

function handleChunk(operationId: string, message: unknown): void {
  const pending = pendingStreams.get(operationId);
  if (pending === undefined) {
    return;
  }
  const parsed = AiStreamChunkSchema.safeParse(message);
  if (!parsed.success) {
    finishStream(operationId, {
      operationId,
      reason: 'failed',
      errorMessage: 'AI 流式分片契约校验失败',
    }, true);
    return;
  }
  pending.onChunk(parsed.data);
}

function handleCompletionMessage(operationId: string, message: unknown): void {
  const parsed = AiStreamCompletionSchema.safeParse(message);
  if (parsed.success) {
    finishStream(operationId, parsed.data, true);
  }
}

// Channel 与 event 均按 operationId 分派；分片先到而 started 状态后到时不依赖状态顺序。
export async function startAiStream(options: AiStreamOptions): Promise<AiStreamHandle> {
  const operationId = options.operationId || uuidv7();
  if (pendingStreams.has(operationId)) {
    throw new Error(`AI 操作已在运行：${operationId}`);
  }
  const unlistenStatus = await listen(AI_STATUS_EVENT_NAME, (event) => {
    const parsed = AiStatusEventSchema.safeParse(event.payload);
    if (!parsed.success || parsed.data.operationId !== operationId) {
      return;
    }
    const status = parsed.data;
    pendingStreams.get(operationId)?.onStatus?.(status);
    if (status.status === 'completed') {
      finishStream(operationId, { operationId, reason: 'completed' }, true);
    } else if (status.status === 'cancelled') {
      finishStream(operationId, { operationId, reason: 'cancelled' }, true);
    } else if (status.status === 'failed') {
      finishStream(operationId, {
        operationId,
        reason: 'failed',
        errorMessage: status.errorMessage,
      }, true);
    }
  });

  let resolveCompletion: ((completion: AiStreamCompletion) => void) | undefined;
  const completion = new Promise<AiStreamCompletion>((resolve) => {
    resolveCompletion = resolve;
  });

  const streamChannel = new Channel<unknown>((message) => {
    handleChunk(operationId, message);
    handleCompletionMessage(operationId, message);
  });

  pendingStreams.set(operationId, {
    resolve: resolveCompletion as (completion: AiStreamCompletion) => void,
    onChunk: options.onChunk,
    onCompletion: options.onCompletion,
    onStatus: options.onStatus,
    unlistenStatus,
  });

  try {
    // 未传 slotId/baseUrl 时不附加键，让主进程按默认槽位与 provider 默认端点求值。
    const slotFields = {
      ...(options.slotId === undefined ? {} : { slotId: options.slotId }),
      ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
      ...(options.autonomyLevel === undefined ? {} : { autonomyLevel: options.autonomyLevel }),
    };
    await invokePlatformCommand('start_ai_operation', {
      operationId,
      projectId: options.projectId,
      providerId: options.providerId,
      taskKind: options.taskKind,
      prompt: options.prompt,
      onChunkCallbackId: streamChannel.id,
      ...slotFields,
    });
  } catch (error) {
    pendingStreams.delete(operationId);
    unlistenStatus();
    finishStream(operationId, {
      operationId,
      reason: 'failed',
      errorMessage: error instanceof Error ? error.message : String(error),
    }, false);
    throw error;
  }

  return {
    operationId,
    completion,
    cancel: () => cancelOperation(operationId),
  };
}

// 显式取消命令让 Rust 侧触发 CancellationToken，而不是只丢弃前端的 Channel。
export async function cancelOperation(operationId: string): Promise<boolean> {
  const result = await platformClient.cancelOperation(operationId);
  if (result.cancelled) {
    finishStream(operationId, { operationId, reason: 'cancelled' }, true);
  }
  return result.cancelled;
}

export function getPendingAiOperationIds(): string[] {
  return [...pendingStreams.keys()];
}

export function isPendingAiOperation(operationId: string): boolean {
  return pendingStreams.has(operationId);
}
