import { memo, useEffect, useMemo, useRef, useState } from 'react';
import Timeline, { TimelineHeaders, SidebarHeader, DateHeader } from 'react-calendar-timeline';
import 'react-calendar-timeline/dist/style.css';
import './visualization.css';
import type { ResolvedTick, StoryTimeKey } from '../../core/storytime/story-time-key';
import { createDerivationCache } from './derivation-cache';
import {
  adaptDualAxisTimeline,
  buildPaginationEntries,
  pageRangesFromEntries,
  type DualAxisEvent,
  type TimelineEventInput,
  type VisualPaginationEntry,
} from './graph-data-adapter';
import {
  detectStoryTimeAnchorCycles,
  evaluateStoryTimeKey,
} from './story-time-evaluation';

const MILLIS_PER_DAY = 24 * 60 * 60 * 1000;
const AXIS_PADDING_MILLIS = 7 * MILLIS_PER_DAY;

interface DualAxisGroup extends Record<string, unknown> {
  id: string;
  title: string;
}

interface DualAxisItem extends Record<string, unknown> {
  id: string;
  group: string;
  title: string;
  start_time: number;
  end_time: number;
  itemProps: { className: string; title: string };
}

export interface DualAxisTimelineProps {
  events: readonly TimelineEventInput[];
  storyTimeKeysById?: ReadonlyMap<string, StoryTimeKey>;
  anchorTicksById?: ReadonlyMap<string, ResolvedTick>;
  paginationEntries?: readonly VisualPaginationEntry[];
  actId?: string | null;
  sequenceId?: string | null;
  sidebarWidth?: number;
  onPageChange?: (page: { actId: string | null; sequenceId: string | null }) => void;
  onEventSelect?: (eventId: string) => void;
}

const buildItems = createDerivationCache(
  (events: readonly DualAxisEvent[]): {
    groups: DualAxisGroup[];
    items: DualAxisItem[];
    visibleStart: number;
    visibleEnd: number;
  } => {
    const groups: DualAxisGroup[] = [
      { id: 'story-time', title: '故事时间' },
      { id: 'narrative-order', title: '叙事顺序' },
    ];
    const items: DualAxisItem[] = [];
    let visibleStart = Number.POSITIVE_INFINITY;
    let visibleEnd = Number.NEGATIVE_INFINITY;

    for (const event of events) {
      const className = event.orderMismatch
        ? 'xi-timeline-item xi-timeline-item--mismatch'
        : 'xi-timeline-item';
      const tooltip = `${event.title}｜叙事顺序 ${event.narrativeOrder}｜${event.storyTimeRange}${event.orderMismatch ? '｜双轴顺序不一致' : ''}`;

      if (event.storyMillis !== null && event.storyTick !== null) {
        const endMillis = event.storyMillis + MILLIS_PER_DAY;
        items.push({
          id: `${event.eventId}:story`,
          group: 'story-time',
          title: event.title,
          start_time: event.storyMillis,
          end_time: endMillis,
          itemProps: { className, title: tooltip },
        });
        visibleStart = Math.min(visibleStart, event.storyMillis);
        visibleEnd = Math.max(visibleEnd, endMillis);
      }

      const narrativeEnd = event.narrativeMillis + MILLIS_PER_DAY;
      items.push({
        id: `${event.eventId}:narrative`,
        group: 'narrative-order',
        title: event.title,
        start_time: event.narrativeMillis,
        end_time: narrativeEnd,
        itemProps: { className, title: tooltip },
      });
      visibleStart = Math.min(visibleStart, event.narrativeMillis);
      visibleEnd = Math.max(visibleEnd, narrativeEnd);
    }

    if (!Number.isFinite(visibleStart) || !Number.isFinite(visibleEnd)) {
      const fallbackStart = Date.UTC(2000, 0, 1);
      return {
        groups,
        items,
        visibleStart: fallbackStart,
        visibleEnd: fallbackStart + 30 * MILLIS_PER_DAY,
      };
    }

    return {
      groups,
      items,
      visibleStart: visibleStart - AXIS_PADDING_MILLIS,
      visibleEnd: visibleEnd + AXIS_PADDING_MILLIS,
    };
  },
);

const resolveTimelineEventKeys = createDerivationCache(
  (
    events: readonly TimelineEventInput[],
    storyTimeKeysById: ReadonlyMap<string, StoryTimeKey> | undefined,
    anchorTicksById: ReadonlyMap<string, ResolvedTick> | undefined,
  ): TimelineEventInput[] => {
    const evaluationInput = { storyTimeKeysById, anchorTicksById };
    const cyclicEventIds = detectStoryTimeAnchorCycles(evaluationInput).cyclicEventIds;
    return events.map((event) => {
      const storyTimeKey = event.storyTimeKey ?? null;
      if (storyTimeKey === null) {
        return event;
      }
      const evaluation = evaluateStoryTimeKey(storyTimeKey, evaluationInput);
      if (
        evaluation.resolved === null ||
        cyclicEventIds.has(storyTimeKey.anchor?.anchorEventId ?? '')
      ) {
        return { ...event, storyTimeKey: null };
      }
      return {
        ...event,
        storyTimeKey: {
          precision: storyTimeKey.precision,
          startTick: evaluation.resolved.startTick,
          endTick: evaluation.resolved.endTick,
          anchor: null,
          narrativeOrderFallback: null,
        },
      };
    });
  },
);

export const DualAxisTimeline = memo(function DualAxisTimeline({
  events,
  storyTimeKeysById,
  anchorTicksById,
  paginationEntries,
  actId,
  sequenceId,
  sidebarWidth = 112,
  onPageChange,
  onEventSelect,
}: DualAxisTimelineProps) {
  const derivedEntries = useMemo(
    () => paginationEntries ?? buildPaginationEntries(events),
    [events, paginationEntries],
  );
  const pageOptions = useMemo(
    () => pageRangesFromEntries(derivedEntries),
    [derivedEntries],
  );

  const resolvedEvents = useMemo(
    () => resolveTimelineEventKeys(events, storyTimeKeysById, anchorTicksById),
    [events, storyTimeKeysById, anchorTicksById],
  );

  const timelineData = useMemo(
    () => adaptDualAxisTimeline(resolvedEvents, { actId, sequenceId }),
    [resolvedEvents, actId, sequenceId],
  );
  const { groups, items, visibleStart, visibleEnd } = useMemo(
    () => buildItems(timelineData.events),
    [timelineData.events],
  );
  const [viewRange, setViewRange] = useState({ start: visibleStart, end: visibleEnd });
  const previousRangeRef = useRef({ start: visibleStart, end: visibleEnd });
  useEffect(() => {
    if (previousRangeRef.current.start !== visibleStart || previousRangeRef.current.end !== visibleEnd) {
      previousRangeRef.current = { start: visibleStart, end: visibleEnd };
      setViewRange({ start: visibleStart, end: visibleEnd });
    }
  }, [visibleStart, visibleEnd]);

  const selectedPageId = `${timelineData.page.actId ?? 'none'}:${timelineData.page.sequenceId ?? 'all'}`;

  return (
    <div className="xi-dual-axis-timeline">
      <div className="xi-visualization-toolbar">
        <label className="xi-visualization-toolbar__field">
          卷/幕分页
          <select
            value={selectedPageId}
            onChange={(changeEvent) => {
              const selected = pageOptions.find((option) => option.pageId === changeEvent.target.value);
              if (selected) {
                onPageChange?.({ actId: selected.actId, sequenceId: selected.sequenceId });
              }
            }}
          >
            {pageOptions.length === 0 && <option value={selectedPageId}>全部卷/幕</option>}
            {pageOptions.map((option) => (
              <option key={option.pageId} value={option.pageId}>
                {option.pageLabel}
              </option>
            ))}
          </select>
        </label>
        <span className="xi-visualization-toolbar__summary">
          当前页：{timelineData.page.pageLabel} · 事件 <span className="xi-numeric">{timelineData.events.length}</span>
          {timelineData.orderMismatchCount > 0 && (
            <> · 双轴顺序不一致 <span className="xi-numeric">{timelineData.orderMismatchCount}</span></>
          )}
        </span>
      </div>

      <div className="xi-dual-axis-timeline__canvas">
        <Timeline
          groups={groups}
          items={items}
          defaultTimeStart={visibleStart}
          defaultTimeEnd={visibleEnd}
          visibleTimeStart={viewRange.start}
          visibleTimeEnd={viewRange.end}
          onTimeChange={(nextStart, nextEnd, updateScrollCanvas) => {
            setViewRange({ start: nextStart, end: nextEnd });
            updateScrollCanvas(nextStart, nextEnd);
          }}
          sidebarWidth={sidebarWidth}
          rightSidebarWidth={0}
          lineHeight={44}
          itemHeightRatio={0.68}
          stackItems
          canMove={false}
          canResize={false}
          canChangeGroup={false}
          canSelect={false}
          onItemClick={(itemId) => {
            const eventId = String(itemId).replace(/:(story|narrative)$/, '');
            onEventSelect?.(eventId);
          }}
        >
          <TimelineHeaders>
            <SidebarHeader>
              {({ getRootProps }) => <div {...getRootProps()}>双轴对照</div>}
            </SidebarHeader>
            <DateHeader unit="day" />
            <DateHeader />
          </TimelineHeaders>
        </Timeline>
      </div>
      {timelineData.truncatedEvents > 0 && (
        <p className="xi-visualization-notice">
          本页另有 <span className="xi-numeric">{timelineData.truncatedEvents}</span> 条事件未显示，请缩小分页范围。
        </p>
      )}
    </div>
  );
});
