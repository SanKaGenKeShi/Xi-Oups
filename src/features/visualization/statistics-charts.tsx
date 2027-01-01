import { memo, useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import type { ScatterShapeProps } from 'recharts';
import {
  computeStructureHealth,
  countStructureWords,
  type StructureHealthInput,
} from '../../core/workspace/structure-health';
import './visualization.css';

const APPEARANCE_LEVELS = [0, 1, 2, 3, 4, 5, 8, 12, 20] as const;
const HEATMAP_COLORS = [
  '#f1f5f9',
  '#dbeafe',
  '#bfdbfe',
  '#93c5fd',
  '#60a5fa',
  '#3b82f6',
  '#2563eb',
  '#1d4ed8',
  '#1e3a8a',
] as const;
const PACING_COLORS = ['#2563eb', '#d97706', '#16a34a', '#7c3aed'] as const;
/* 结构健康度图表使用语义主题变量，深浅色与高对比度下自动保持可读。 */
const HEALTH_BAR_COLORS = [
  'var(--xi-accent, #2f6f63)',
  'var(--xi-danger, #b42318)',
  'var(--xi-status-saved, #2f6f63)',
  'var(--xi-suggestion, #1d5f9e)',
] as const;
const VIEWPOINT_SLICE_COLORS = [
  'var(--xi-accent, #2f6f63)',
  'var(--xi-status-saved, #2f6f63)',
  'var(--xi-status-saving, #9a6b1f)',
  'var(--xi-suggestion, #1d5f9e)',
  'var(--xi-accent-soft, #e7f2ef)',
  'var(--xi-danger, #b42318)',
] as const;

export interface AppearanceMatrixCell {
  characterName: string;
  chapterLabel: string;
  appearances: number;
}

export interface AppearanceMatrixHeatmapProps {
  cells: readonly AppearanceMatrixCell[];
  height?: number;
}

interface HeatmapPoint {
  chapterIndex: number;
  characterIndex: number;
  chapterLabel: string;
  characterName: string;
  appearances: number;
  color: string;
}

function colorForAppearances(appearances: number): string {
  let level = 0;
  for (let index = 0; index < APPEARANCE_LEVELS.length; index += 1) {
    if (appearances >= APPEARANCE_LEVELS[index]) {
      level = index;
    }
  }
  return HEATMAP_COLORS[level];
}

function HeatmapCellShape(shapeProps: ScatterShapeProps & { payload?: HeatmapPoint }) {
  const point = shapeProps.payload;
  const cellWidth = typeof shapeProps.width === 'number' ? shapeProps.width : 20;
  const cellHeight = typeof shapeProps.height === 'number' ? shapeProps.height : 20;
  if (!point || typeof shapeProps.cx !== 'number' || typeof shapeProps.cy !== 'number') {
    return null;
  }
  return (
    <rect
      x={shapeProps.cx - cellWidth / 2}
      y={shapeProps.cy - cellHeight / 2}
      width={Math.max(4, cellWidth - 3)}
      height={Math.max(4, cellHeight - 3)}
      rx={2}
      fill={point.color}
      stroke="#ffffff"
      strokeWidth={1}
    />
  );
}

export const AppearanceMatrixHeatmap = memo(function AppearanceMatrixHeatmap({
  cells,
  height = 360,
}: AppearanceMatrixHeatmapProps) {
  const { points, characterNames, chapterLabels } = useMemo(() => {
    const uniqueCharacters = [...new Set(cells.map((cell) => cell.characterName))];
    const uniqueChapters = [...new Set(cells.map((cell) => cell.chapterLabel))];
    const characterIndexByName = new Map(uniqueCharacters.map((name, index) => [name, index]));
    const chapterIndexByLabel = new Map(uniqueChapters.map((label, index) => [label, index]));
    const heatmapPoints: HeatmapPoint[] = cells.map((cell) => ({
      chapterIndex: chapterIndexByLabel.get(cell.chapterLabel) ?? 0,
      characterIndex: characterIndexByName.get(cell.characterName) ?? 0,
      chapterLabel: cell.chapterLabel,
      characterName: cell.characterName,
      appearances: cell.appearances,
      color: colorForAppearances(cell.appearances),
    }));
    return {
      points: heatmapPoints,
      characterNames: uniqueCharacters,
      chapterLabels: uniqueChapters,
    };
  }, [cells]);

  const leftMargin = useMemo(() => {
    const longestName = characterNames.reduce((longest, name) => Math.max(longest, name.length), 2);
    return Math.min(180, 56 + longestName * 12);
  }, [characterNames]);

  return (
    <div className="xi-appearance-matrix">
      <h4 className="xi-visualization-title">角色出场矩阵</h4>
      {points.length === 0 ? (
        <p className="xi-visualization-empty">暂无出场数据</p>
      ) : (
        <ResponsiveContainer width="100%" height={height}>
          <ScatterChart margin={{ top: 12, right: 20, bottom: 28, left: leftMargin }}>
            <CartesianGrid stroke="#e2e8f0" />
            <XAxis
              type="number"
              dataKey="chapterIndex"
              domain={[-0.5, Math.max(0, chapterLabels.length - 0.5)]}
              ticks={chapterLabels.map((_, index) => index)}
              tickFormatter={(tick: number) => chapterLabels[tick] ?? ''}
              tick={{ fill: '#475569', className: 'xi-numeric' }}
              interval={0}
              label={{ value: '章 / 集 / 场次', position: 'insideBottom', offset: -18 }}
            />
            <YAxis
              type="number"
              dataKey="characterIndex"
              domain={[-0.5, Math.max(0, characterNames.length - 0.5)]}
              ticks={characterNames.map((_, index) => index)}
              tickFormatter={(tick: number) => characterNames[tick] ?? ''}
              tick={{ fill: '#475569', className: 'xi-numeric' }}
              interval={0}
              reversed
              width={leftMargin}
            />
            <ZAxis range={[400, 400]} />
            <Tooltip
              cursor={{ strokeDasharray: '3 3' }}
              formatter={(value, _name, item) => [`${item.payload?.appearances ?? value} 次`, '出场']}
              labelFormatter={() => '角色出场'}
              content={({ active, payload }) => {
                if (!active || !payload?.length) {
                  return null;
                }
                const point = payload[0]?.payload as HeatmapPoint | undefined;
                if (!point) {
                  return null;
                }
                return (
                  <div className="xi-visualization-tooltip">
                    <strong>{point.characterName}</strong> · {point.chapterLabel}
                    <br />
                    出场 <span className="xi-numeric">{point.appearances}</span> 次
                  </div>
                );
              }}
            />
            <Scatter data={points} shape={(shapeProps) => <HeatmapCellShape {...shapeProps} />} isAnimationActive={false} />
          </ScatterChart>
        </ResponsiveContainer>
      )}
    </div>
  );
});

export interface PacingPoint {
  label: string;
  wordCount?: number;
  tension?: number;
  sceneChanges?: number;
  dialogueRatio?: number;
}

export interface PacingCurveChartProps {
  points: readonly PacingPoint[];
  height?: number;
}

export const PacingCurveChart = memo(function PacingCurveChart({
  points,
  height = 320,
}: PacingCurveChartProps) {
  const series = useMemo(
    () => [
      { key: 'wordCount', label: '字数（F7.4 章节字数）', color: PACING_COLORS[0] },
      { key: 'tension', label: '张力（1–5）', color: PACING_COLORS[1] },
      { key: 'sceneChanges', label: '场景切换密度', color: PACING_COLORS[2] },
      { key: 'dialogueRatio', label: '对白占比（%）', color: PACING_COLORS[3] },
    ] as const,
    [],
  );
  const activeSeries = series.filter((item) => points.some((point) => point[item.key] !== undefined));

  return (
    <div className="xi-pacing-curve">
      <h4 className="xi-visualization-title">节奏诊断曲线</h4>
      {points.length === 0 ? (
        <p className="xi-visualization-empty">暂无节奏数据</p>
      ) : (
        <ResponsiveContainer width="100%" height={height}>
          <LineChart data={[...points]} margin={{ top: 12, right: 20, bottom: 16, left: 8 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tick={{ fill: '#475569', className: 'xi-numeric' }}
              label={{ value: '叙事顺序', position: 'insideBottom', offset: -10 }}
            />
            <YAxis tick={{ fill: '#475569', className: 'xi-numeric' }} />
            <Tooltip
              formatter={(value, name) => [<span className="xi-numeric" key="numeric">{value ?? ''}</span>, String(name)]}
            />
            <Legend />
            {activeSeries.map((item) => (
              <Line
                key={item.key}
                type="monotone"
                dataKey={item.key}
                name={item.label}
                stroke={item.color}
                strokeWidth={2}
                dot={{ r: 2 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
});

export interface StructureHealthPanelProps {
  readonly nodes?: StructureHealthInput['nodes'];
  readonly sceneTextByNode?: StructureHealthInput['sceneTextByNode'];
  readonly sceneCards?: StructureHealthInput['sceneCards'];
  readonly plotLines?: StructureHealthInput['plotLines'];
  readonly characterNamesById?: Readonly<Record<string, string>>;
  readonly height?: number;
}

interface LengthBarDatum {
  label: string;
  words: number;
  isLongest: boolean;
  isShortest: boolean;
}

interface ViewpointDatum {
  label: string;
  sceneCount: number;
  ratio: number;
  color: string;
}

interface ViewpointTooltipProps {
  readonly active?: boolean;
  readonly payload?: ReadonlyArray<{ payload?: ViewpointDatum }>;
}

function StructureHealthTooltip({ active, payload }: ViewpointTooltipProps) {
  if (!active || !payload?.length) {
    return null;
  }
  const datum = payload[0]?.payload;
  if (!datum) {
    return null;
  }
  return (
    <div className="xi-visualization-tooltip">
      {datum.label} · <span className="xi-numeric">{datum.sceneCount}</span> 场（
      <span className="xi-numeric">{(datum.ratio * 100).toFixed(1)}%</span>）
    </div>
  );
}

function formatPercent(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

export const StructureHealthPanel = memo(function StructureHealthPanel({
  nodes = [],
  sceneTextByNode = {},
  sceneCards = [],
  plotLines = [],
  characterNamesById = {},
  height = 240,
}: StructureHealthPanelProps) {
  const report = useMemo(
    () => computeStructureHealth({ nodes, sceneTextByNode, sceneCards, plotLines }),
    [nodes, sceneTextByNode, sceneCards, plotLines],
  );

  const sceneTitlesById = useMemo(
    () => new Map(nodes.map((node) => [node.nodeId, node.displayTitle || node.nodeId])),
    [nodes],
  );

  const lengthBars = useMemo<LengthBarDatum[]>(() => {
    const ordered = [...nodes]
      .filter((node) => node.levelKind === 'scene' || node.levelKind === 'branch')
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder);
    return ordered.map((node) => ({
      label: node.displayTitle || node.nodeId,
      words: countStructureWords(sceneTextByNode[node.nodeId] ?? ''),
      isLongest: node.nodeId === report.lengthDistribution.longestSceneId,
      isShortest: node.nodeId === report.lengthDistribution.shortestSceneId,
    }));
  }, [nodes, sceneTextByNode, report.lengthDistribution.longestSceneId, report.lengthDistribution.shortestSceneId]);

  const viewpointData = useMemo<ViewpointDatum[]>(
    () => report.viewpointShares.map((share, index) => ({
      label: share.characterId === null
        ? '未分配视角'
        : (characterNamesById[share.characterId] ?? share.characterId),
      sceneCount: share.sceneCount,
      ratio: share.ratio,
      color: VIEWPOINT_SLICE_COLORS[index % VIEWPOINT_SLICE_COLORS.length],
    })),
    [report.viewpointShares, characterNamesById],
  );

  const appearanceData = useMemo(
    () => report.characterAppearanceShares.map((share) => ({
      label: characterNamesById[share.characterId] ?? share.characterId,
      sceneCount: share.sceneCount,
      ratio: share.ratio,
    })),
    [report.characterAppearanceShares, characterNamesById],
  );

  const unassignedViewpointRatio = useMemo(
    () => report.viewpointShares.find((share) => share.characterId === null)?.ratio ?? 0,
    [report.viewpointShares],
  );

  return (
    <div className="xi-structure-health">
      <h4 className="xi-visualization-title">结构健康度</h4>
      {report.sceneCount === 0 ? (
        <p className="xi-visualization-empty">暂无场景数据</p>
      ) : (
        <>
          <div className="xi-structure-health__metrics">
            <span>
              场景 <span className="xi-numeric">{report.sceneCount}</span> · 总字数{' '}
              <span className="xi-numeric">{report.totalWords}</span>
            </span>
            <span>
              均长 <span className="xi-numeric">{Math.round(report.lengthDistribution.averageWords)}</span> · 中位{' '}
              <span className="xi-numeric">{report.lengthDistribution.medianWords}</span> · 极差比{' '}
              <span className="xi-numeric">{report.lengthDistribution.deviationRatio.toFixed(2)}</span>
            </span>
            <span>
              最长 {sceneTitlesById.get(report.lengthDistribution.longestSceneId ?? '') ?? '—'}{' '}
              <span className="xi-numeric">{report.lengthDistribution.longestWords}</span> · 最短{' '}
              {sceneTitlesById.get(report.lengthDistribution.shortestSceneId ?? '') ?? '—'}{' '}
              <span className="xi-numeric">{report.lengthDistribution.shortestWords}</span>
            </span>
            <span>
              角色出场基尼系数 <span className="xi-numeric">{report.appearanceGini.toFixed(3)}</span>
            </span>
            <span>
              情节线覆盖率 <span className="xi-numeric">{formatPercent(report.plotLineCoverage)}</span>（
              <span className="xi-numeric">{report.coveredSceneCount}</span> /{' '}
              <span className="xi-numeric">{report.sceneCount}</span> 场）
            </span>
          </div>

          <div className="xi-structure-health__summary" aria-label="结构健康度四项指标">
            <span>
              篇幅分布 <span className="xi-numeric">{lengthBars.length}</span> 场 · 字数区间{' '}
              <span className="xi-numeric">{report.lengthDistribution.shortestWords}</span>–
              <span className="xi-numeric">{report.lengthDistribution.longestWords}</span>
            </span>
            <span>
              视点占比 <span className="xi-numeric">{viewpointData.length}</span> 类（未分配{' '}
              <span className="xi-numeric">{formatPercent(unassignedViewpointRatio)}</span>）
            </span>
            <span>
              角色出场基尼系数 <span className="xi-numeric">{report.appearanceGini.toFixed(3)}</span>
            </span>
            <span>
              情节线覆盖率 <span className="xi-numeric">{formatPercent(report.plotLineCoverage)}</span>（
              <span className="xi-numeric">{report.coveredSceneCount}</span> /{' '}
              <span className="xi-numeric">{report.sceneCount}</span> 场）
            </span>
          </div>

          <div className="xi-structure-health__chart xi-structure-health__chart--legend">
            <h5 className="xi-visualization-title">篇幅分布（字数）</h5>
            <ResponsiveContainer width="100%" height={height}>
              <BarChart data={lengthBars} margin={{ top: 8, right: 16, bottom: 36, left: 8 }}>
                <CartesianGrid stroke="var(--xi-border, #e2e8f0)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--xi-text-muted, #475569)', className: 'xi-numeric' }}
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  height={56}
                />
                <YAxis tick={{ fill: 'var(--xi-text-muted, #475569)', className: 'xi-numeric' }} />
                <Tooltip
                  formatter={(value, _name, item) => [
                    <span className="xi-numeric" key="words">{value ?? ''}</span>,
                    item.payload?.isLongest ? '最长场景' : (item.payload?.isShortest ? '最短场景' : '场景篇幅'),
                  ]}
                />
                <Bar dataKey="words" name="篇幅" isAnimationActive={false}>
                  {lengthBars.map((entry) => (
                    <Cell
                      key={entry.label}
                      fill={entry.isLongest
                        ? HEALTH_BAR_COLORS[1]
                        : (entry.isShortest ? HEALTH_BAR_COLORS[2] : HEALTH_BAR_COLORS[0])}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="xi-structure-health__chart">
            <h5 className="xi-visualization-title">视点占比</h5>
            {viewpointData.length === 0 ? (
              <p className="xi-visualization-empty">暂无视点卡数据</p>
            ) : (
              <ResponsiveContainer width="100%" height={height}>
                <BarChart
                  data={viewpointData}
                  layout="vertical"
                  margin={{ top: 8, right: 24, bottom: 8, left: 16 }}
                >
                  <CartesianGrid stroke="var(--xi-border, #e2e8f0)" strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    domain={[0, 1]}
                    tickFormatter={(tick: number) => formatPercent(tick)}
                    tick={{ fill: 'var(--xi-text-muted, #475569)', className: 'xi-numeric' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={120}
                    tick={{ fill: 'var(--xi-text-muted, #475569)' }}
                  />
                  <Tooltip content={<StructureHealthTooltip />} />
                  <Bar dataKey="ratio" name="视点占比" isAnimationActive={false}>
                    {viewpointData.map((entry) => (
                      <Cell key={entry.label} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="xi-structure-health__chart">
            <h5 className="xi-visualization-title">角色出场占比</h5>
            {appearanceData.length === 0 ? (
              <p className="xi-visualization-empty">暂无角色出场卡数据</p>
            ) : (
              <ResponsiveContainer width="100%" height={height}>
                <BarChart
                  data={appearanceData}
                  layout="vertical"
                  margin={{ top: 8, right: 24, bottom: 8, left: 16 }}
                >
                  <CartesianGrid stroke="var(--xi-border, #e2e8f0)" strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    domain={[0, 1]}
                    tickFormatter={(tick: number) => formatPercent(tick)}
                    tick={{ fill: 'var(--xi-text-muted, #475569)', className: 'xi-numeric' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={120}
                    tick={{ fill: 'var(--xi-text-muted, #475569)' }}
                  />
                  <Tooltip
                    formatter={(value, _name, item) => [
                      formatPercent(Number(item.payload?.ratio ?? value ?? 0)),
                      '出场占比',
                    ]}
                  />
                  <Bar
                    dataKey="ratio"
                    name="出场占比"
                    fill={HEALTH_BAR_COLORS[3]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </>
      )}
    </div>
  );
});
