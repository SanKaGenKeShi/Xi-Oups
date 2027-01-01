import type { RelationConflict } from "../../core/character/relation-conflicts";

export interface RelationConflictNoticeProps {
  readonly conflicts: readonly RelationConflict[];
  readonly characterNamesById?: Readonly<Record<string, string>>;
  readonly disabled?: boolean;
}

const CONFLICT_CODE_LABELS: Readonly<Record<RelationConflict["code"], string>> = {
  "attitude-contradiction": "态度矛盾",
  "timeline-conflict": "时间线冲突",
  "bidirectional-inconsistency": "双向不一致",
};

export function formatRelationConflictLabel(code: RelationConflict["code"]): string {
  return CONFLICT_CODE_LABELS[code];
}

export function RelationConflictNotice({
  conflicts,
  characterNamesById = {},
  disabled = false,
}: RelationConflictNoticeProps) {
  const visibleConflicts = disabled ? [] : conflicts;

  return (
    <section className="xi-character-section" aria-label="关系冲突提示">
      <div className="xi-character-section__heading">
        <h4>关系冲突提示</h4>
        <span className="xi-numeric">{visibleConflicts.length}</span>
      </div>
      {visibleConflicts.length === 0 ? (
        <p className="xi-character-hint">当前关系条目未发现冲突，只读检查结果不改动真源。</p>
      ) : (
        <ul className="xi-character-warning-list" role="alert" aria-label="关系冲突告警">
          {visibleConflicts.map((conflict) => (
            <li key={conflict.conflictId}>
              <span className="xi-character-badge">
                {formatRelationConflictLabel(conflict.code)}
              </span>{" "}
              {conflict.message}
              <span className="xi-character-hint xi-numeric">
                {" "}
                {characterNamesById[conflict.evidence.ownerCharacterId] ??
                  conflict.evidence.ownerCharacterId}
                {" → "}
                {characterNamesById[conflict.evidence.targetCharacterId] ??
                  conflict.evidence.targetCharacterId}
                {conflict.evidence.narrativeOrder !== null
                  ? ` · 叙事顺序 ${conflict.evidence.narrativeOrder}`
                  : ""}
                {conflict.evidence.utf16StartOffset !== null &&
                conflict.evidence.utf16EndOffset !== null
                  ? ` · UTF-16 偏移 ${conflict.evidence.utf16StartOffset}-${conflict.evidence.utf16EndOffset}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
