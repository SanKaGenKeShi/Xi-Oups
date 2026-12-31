import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import type {
  CheckBackendConnectionResult,
  FetchSqliteCompileOptionsResult,
} from './commands';

export interface S0EnvironmentCheck {
  checkBackendConnection(): Promise<CheckBackendConnectionResult>;
  fetchSqliteCompileOptions(): Promise<FetchSqliteCompileOptionsResult>;
}

export const environmentCheck: S0EnvironmentCheck = {
  checkBackendConnection: () =>
    tauriInvoke<CheckBackendConnectionResult>('check_backend_connection', {}),
  fetchSqliteCompileOptions: () =>
    tauriInvoke<FetchSqliteCompileOptionsResult>('fetch_sqlite_compile_options', {}),
};
