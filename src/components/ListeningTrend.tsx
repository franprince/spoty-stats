import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { DailyPoint } from '../shared/types';

const FALLBACK_SIZE = { width: 600, height: 300 };
const MARGIN = { top: 15, right: 12, bottom: 30, left: 42 };
const MIN_TICK_GAP = 45;
const CHAR_WIDTH = 7.8;
const TOOLTIP_HALF_WIDTH = 84;
const TOOLTIP_EDGE_PAD = 8;
const TOOLTIP_POINT_GAP = 14;

function niceYScale(rawMax: number, tickCount = 4) {
  const target = Math.max(1, rawMax);
  const roughStep = target / tickCount;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const residual = roughStep / magnitude;
  const niceResidual =
    residual <= 1
      ? 1
      : residual <= 2
        ? 2
        : residual <= 2.5
          ? 2.5
          : residual <= 5
            ? 5
            : 10;
  const step = niceResidual * magnitude;
  const max = Math.ceil(target / step) * step;
  const steps = Math.round(max / step);
  const ticks = Array.from({ length: steps + 1 }, (_, i) =>
    Number((i * step).toFixed(6)),
  );
  return { max, ticks };
}

function formatNumber(value: number) {
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export default function ListeningTrend({ daily }: { daily: DailyPoint[] }) {
  const { monthly, data, yScale } = useMemo(() => {
    const isMonthly = daily.length > 180;
    const buckets = new Map<string, { date: string; hours: number }>();
    for (const day of daily) {
      const date = isMonthly ? day.date.slice(0, 7) : day.date;
      const item = buckets.get(date) || { date, hours: 0 };
      item.hours += day.measured_ms / 3600000;
      buckets.set(date, item);
    }
    const bucketed = [...buckets.values()];
    const rawMax = bucketed.reduce(
      (best, item) => Math.max(best, item.hours),
      0,
    );
    return {
      monthly: isMonthly,
      data: bucketed,
      yScale: niceYScale(rawMax),
    };
  }, [daily]);

  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(FALLBACK_SIZE);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const tooltipId = useId();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = (width: number, height: number) => {
      if (width > 0 && height > 0) {
        setSize((prev) =>
          prev.width === width && prev.height === height
            ? prev
            : { width, height },
        );
      }
    };
    const rect = el.getBoundingClientRect();
    update(Math.round(rect.width), Math.round(rect.height));
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        update(
          Math.round(entry.contentRect.width),
          Math.round(entry.contentRect.height),
        );
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const {
    plotWidth,
    plotHeight,
    baselineY,
    xFor,
    yFor,
    xTickIndices,
    linePath,
    areaPath,
  } = useMemo(() => {
    const nextPlotWidth = Math.max(1, size.width - MARGIN.left - MARGIN.right);
    const nextPlotHeight = Math.max(
      1,
      size.height - MARGIN.top - MARGIN.bottom,
    );
    const nextBaselineY = MARGIN.top + nextPlotHeight;

    const nextXFor = (i: number) =>
      MARGIN.left +
      (data.length < 2
        ? nextPlotWidth / 2
        : (i * nextPlotWidth) / (data.length - 1));
    const nextYFor = (value: number) =>
      MARGIN.top + nextPlotHeight - (value / yScale.max) * nextPlotHeight;

    // Walk back from the end so the latest bucket is always labelled.
    const nextXTickIndices: number[] = [];
    if (data.length > 0) {
      const labelWidth = data[0].date.length * CHAR_WIDTH;
      const minSpacing = labelWidth + MIN_TICK_GAP;
      let lastX = Infinity;
      for (let i = data.length - 1; i >= 0; i -= 1) {
        const cx = nextXFor(i);
        if (lastX - cx >= minSpacing) {
          nextXTickIndices.unshift(i);
          lastX = cx;
        }
      }
    }

    const nextLinePath =
      data.length >= 2
        ? data
            .map(
              (item, i) =>
                `${i === 0 ? 'M' : 'L'} ${nextXFor(i)} ${nextYFor(item.hours)}`,
            )
            .join(' ')
        : '';
    const nextAreaPath =
      data.length >= 2
        ? `${nextLinePath} L ${nextXFor(data.length - 1)} ${nextBaselineY} L ${nextXFor(0)} ${nextBaselineY} Z`
        : '';

    return {
      plotWidth: nextPlotWidth,
      plotHeight: nextPlotHeight,
      baselineY: nextBaselineY,
      xFor: nextXFor,
      yFor: nextYFor,
      xTickIndices: nextXTickIndices,
      linePath: nextLinePath,
      areaPath: nextAreaPath,
    };
  }, [data, yScale, size.width, size.height]);

  const staticLayers = useMemo(
    () => (
      <>
        {yScale.ticks.map((tick) => {
          const y = yFor(tick);
          return (
            <g key={tick}>
              <line
                x1={MARGIN.left}
                x2={MARGIN.left + plotWidth}
                y1={y}
                y2={y}
                stroke="var(--line)"
                strokeDasharray="4 5"
              />
              <text
                x={MARGIN.left - 8}
                y={y}
                textAnchor="end"
                dominantBaseline="middle"
                fill="var(--muted)"
                fontSize={13}
              >
                {formatNumber(tick)}
              </text>
            </g>
          );
        })}
        {xTickIndices.map((i) => {
          const label = data[i].date;
          const cx = xFor(i);
          const halfWidth = (label.length * CHAR_WIDTH) / 2;
          const textAnchor =
            cx - halfWidth < 0
              ? 'start'
              : cx + halfWidth > size.width
                ? 'end'
                : 'middle';
          return (
            <text
              key={label}
              x={cx}
              y={baselineY + 20}
              textAnchor={textAnchor}
              fill="var(--muted)"
              fontSize={13}
            >
              {label}
            </text>
          );
        })}
        {data.length >= 2 && (
          <>
            <path d={areaPath} fill="var(--purple-soft)" stroke="none" />
            <path
              d={linePath}
              fill="none"
              stroke="var(--chart-purple)"
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
          </>
        )}
        {data.length === 1 && (
          <>
            <rect
              x={xFor(0) - 3}
              y={yFor(data[0].hours)}
              width={6}
              height={Math.max(0, baselineY - yFor(data[0].hours))}
              fill="var(--purple-soft)"
            />
            <circle
              cx={xFor(0)}
              cy={yFor(data[0].hours)}
              r={4}
              fill="var(--chart-purple)"
            />
          </>
        )}
      </>
    ),
    [
      areaPath,
      baselineY,
      data,
      linePath,
      plotWidth,
      size.width,
      xFor,
      xTickIndices,
      yFor,
      yScale.ticks,
    ],
  );

  const active =
    activeIndex !== null && activeIndex >= 0 && activeIndex < data.length
      ? data[activeIndex]
      : null;

  const handlePointerSelect = (event: PointerEvent<SVGSVGElement>) => {
    if (data.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const scaleX = rect.width > 0 ? size.width / rect.width : 1;
    const svgX = (event.clientX - rect.left) * scaleX;
    if (data.length === 1) {
      setActiveIndex(0);
      return;
    }
    const ratio = Math.max(0, Math.min(1, (svgX - MARGIN.left) / plotWidth));
    setActiveIndex(Math.round(ratio * (data.length - 1)));
  };

  const handleLeave = () => {
    setActiveIndex(null);
  };

  const handlePointerLeave = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'touch') return;
    setActiveIndex(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (data.length === 0) return;
    const last = data.length - 1;
    let next: number | null;
    switch (event.key) {
      case 'ArrowRight':
        next = activeIndex === null ? 0 : Math.min(last, activeIndex + 1);
        break;
      case 'ArrowLeft':
        next = activeIndex === null ? last : Math.max(0, activeIndex - 1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      case 'Escape':
        next = null;
        break;
      default:
        return;
    }
    event.preventDefault();
    setActiveIndex(next);
  };

  const minTooltipX = MARGIN.left + TOOLTIP_HALF_WIDTH + TOOLTIP_EDGE_PAD;
  const maxTooltipX =
    size.width - MARGIN.right - TOOLTIP_HALF_WIDTH - TOOLTIP_EDGE_PAD;
  const plotCenterX = MARGIN.left + plotWidth / 2;
  const tooltipX =
    activeIndex !== null && active
      ? minTooltipX <= maxTooltipX
        ? Math.max(minTooltipX, Math.min(maxTooltipX, xFor(activeIndex)))
        : plotCenterX
      : 0;
  const activePointY = active ? yFor(active.hours) : 0;
  const tooltipPlacement: 'above' | 'below' =
    activePointY <= MARGIN.top + plotHeight / 2 ? 'below' : 'above';
  const tooltipY = active
    ? tooltipPlacement === 'below'
      ? Math.min(baselineY - TOOLTIP_EDGE_PAD, activePointY + TOOLTIP_POINT_GAP)
      : Math.max(
          MARGIN.top + TOOLTIP_EDGE_PAD,
          activePointY - TOOLTIP_POINT_GAP,
        )
    : 0;

  return (
    <>
      <div className="ui-panel-heading is-section">
        <div>
          <h2>Your listening over time</h2>
          <p>
            {monthly ? 'Monthly' : 'Daily'} measured hours. Archive gaps may
            exist.
          </p>
        </div>
      </div>
      <div
        ref={containerRef}
        className="chart"
        role="img"
        aria-label="Measured listening hours over the selected period"
        aria-describedby={active ? tooltipId : undefined}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onBlur={handleLeave}
      >
        <svg
          className="chart-svg"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          onPointerDown={handlePointerSelect}
          onPointerMove={handlePointerSelect}
          onPointerLeave={handlePointerLeave}
        >
          {staticLayers}
          {activeIndex !== null && active && (
            <>
              <line
                x1={xFor(activeIndex)}
                x2={xFor(activeIndex)}
                y1={MARGIN.top}
                y2={baselineY}
                stroke="var(--line)"
              />
              <circle
                cx={xFor(activeIndex)}
                cy={yFor(active.hours)}
                r={4.5}
                fill="var(--chart-purple)"
                stroke="var(--surface)"
                strokeWidth={2}
              />
            </>
          )}
        </svg>
        {active && (
          <div
            id={tooltipId}
            className={`chart-tooltip chart-tooltip--${tooltipPlacement}`}
            role="tooltip"
            style={{ left: `${tooltipX}px`, top: `${tooltipY}px` }}
          >
            <span className="chart-tooltip-date">{active.date}</span>
            <span className="chart-tooltip-value">
              Measured hours: {formatNumber(active.hours)}
            </span>
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {active
          ? `${active.date}: Measured hours: ${formatNumber(active.hours)}`
          : ''}
      </p>
    </>
  );
}
