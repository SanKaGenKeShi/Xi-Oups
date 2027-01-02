import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// E2E 启动时的空项目根会让工作台以空 projectId 求值查询并抛 ZodError，
// 因此在隔离的临时项目根下预置一个最小合法项目；不写 schema_migrations，
// 让主进程 open_project_db 自行补齐含 cjk tokenizer 的完整索引库。
export function seedE2EProject(projectsRoot: string): void {
  const projectId = randomUUID();
  const projectDirectory = join(projectsRoot, `xiopus-${projectId}`);
  mkdirSync(join(projectDirectory, 'scenes'), { recursive: true });
  const now = new Date().toISOString();
  const metadata = {
    project_id: projectId,
    title: 'E2E 冒烟作品',
    creation_mode: 'novel',
    default_format_preset_id: 'novel-default',
    target_word_count: 0,
    language: 'zh-CN',
    summary: '',
    tags: [],
    created_at: now,
    updated_at: now,
    version: 1,
  };
  writeFileSync(join(projectDirectory, 'project.json'), JSON.stringify(metadata, null, 2), 'utf8');
  const connection = new DatabaseSync(join(projectDirectory, 'index.sqlite'));
  try {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS projects (
          project_id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL,
          creation_mode TEXT NOT NULL CHECK (creation_mode IN ('novel', 'screenplay', 'hybrid')),
          default_format_preset_id TEXT NOT NULL,
          target_word_count INTEGER NOT NULL DEFAULT 0 CHECK (target_word_count >= 0),
          language TEXT NOT NULL DEFAULT 'zh-CN',
          summary TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          project_directory TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
      );
    `);
    connection
      .prepare(
        'INSERT INTO projects (project_id, title, creation_mode, default_format_preset_id, project_directory, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(projectId, metadata.title, metadata.creation_mode, metadata.default_format_preset_id, projectDirectory, now, now);
  } finally {
    connection.close();
  }
}
