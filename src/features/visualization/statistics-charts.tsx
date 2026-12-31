import { memo, useMemo } from 'react';
import {
  CartesianGrid,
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
