import { SnapshotHistoryPanel } from './SnapshotHistoryPanel';
import type { SnapshotHistoryPanelProps } from './SnapshotHistoryPanel';
import '../review/review-ui.css';

export type HistoryPanelProps = SnapshotHistoryPanelProps;

export function HistoryPanel(props: HistoryPanelProps) {
  return <SnapshotHistoryPanel {...props} />;
}
