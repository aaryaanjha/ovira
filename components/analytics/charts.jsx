"use client";

// Small dependency-free SVG charts for the analytics dashboard. Every chart has a hover tooltip
// and the same numbers are always available in a table next to or below it.
import { useEffect, useRef, useState } from "react";

export const colors = { one: "#257de0", two: "#f47230", single: "#4a707a", grid: "#e6e2dc", axis: "#6b7477" };

export const formatNumber = value => new Intl.NumberFormat("en-IN").format(Math.round(Number(value) || 0));
export const formatPercent = (value, digits = 0) => ((Number(value) || 0) * 100).toFixed(digits) + "%";
export function formatDuration(ms) {
  const total = Math.round((Number(ms) || 0) / 1000);
  if (total < 60) return total + "s";
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return minutes + "m " + String(total % 60).padStart(2, "0") + "s";
  return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}
export const shortDay = day => new Date(day + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

function useWidth(fallback = 640) {
  const ref = useRef(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    if (!ref.current) return undefined;
    const observer = new ResizeObserver(entries => setWidth(Math.max(260, Math.round(entries[0].contentRect.width))));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function niceMax(value) {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 2, 2.5, 5, 10];
  for (const step of steps) if (step * magnitude >= value) return step * magnitude;
  return 10 * magnitude;
}

// Lines over days, sharing one y-axis. `series` = [{ key, label, color }].
export function LineChart({ data, series, height = 240, label }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { top: 16, right: 16, bottom: 28, left: 44 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(1, ...data.flatMap(row => series.map(item => row[item.key] || 0))));
  const x = index => pad.left + (data.length <= 1 ? innerWidth / 2 : index / (data.length - 1) * innerWidth);
  const y = value => pad.top + innerHeight - value / max * innerHeight;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(step => step * max);
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerWidth / 70))));

  function move(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const position = (event.clientX - box.left) / box.width * width;
    const index = Math.round((position - pad.left) / Math.max(1, innerWidth) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, index)));
  }

  return <figure className="wa-chart" ref={ref}>
    {series.length > 1 && <figcaption className="wa-legend">{series.map(item => <span key={item.key}><i style={{ background: item.color }} />{item.label}</span>)}</figcaption>}
    <svg width={width} height={height} role="img" aria-label={label} onPointerMove={move} onPointerLeave={() => setHover(null)}>
      {ticks.map(tick => <g key={tick}>
        <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke={colors.grid} />
        <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" className="wa-axis">{formatNumber(tick)}</text>
      </g>)}
      {data.map((row, index) => index % labelEvery === 0 && <text key={row.day} x={x(index)} y={height - 8} textAnchor="middle" className="wa-axis">{shortDay(row.day)}</text>)}
      {series.map(item => <path key={item.key} fill="none" stroke={item.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
        d={data.map((row, index) => (index ? "L" : "M") + x(index).toFixed(1) + " " + y(row[item.key] || 0).toFixed(1)).join(" ")} />)}
      {hover !== null && <>
        <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + innerHeight} stroke={colors.axis} strokeDasharray="3 3" />
        {series.map(item => <circle key={item.key} cx={x(hover)} cy={y(data[hover][item.key] || 0)} r="4.5" fill={item.color} stroke="#fff" strokeWidth="2" />)}
      </>}
    </svg>
    {hover !== null && <div className="wa-tooltip" style={{ left: Math.min(width - 170, Math.max(0, x(hover) + 12)), top: 24 }}>
      <strong>{shortDay(data[hover].day)}</strong>
      {series.map(item => <span key={item.key}><i style={{ background: item.color }} />{item.label}: {formatNumber(data[hover][item.key])}</span>)}
    </div>}
  </figure>;
}

// One measure per day as columns.
export function ColumnChart({ data, valueKey, label, color = colors.single, height = 160 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { top: 12, right: 8, bottom: 24, left: 36 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(1, ...data.map(row => row[valueKey] || 0)));
  const slot = innerWidth / Math.max(1, data.length);
  const barWidth = Math.max(2, Math.min(28, slot - 2));
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerWidth / 70))));
  return <figure className="wa-chart" ref={ref}>
    <svg width={width} height={height} role="img" aria-label={label} onPointerLeave={() => setHover(null)}>
      {[0, 0.5, 1].map(step => <g key={step}>
        <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerHeight - step * innerHeight} y2={pad.top + innerHeight - step * innerHeight} stroke={colors.grid} />
        <text x={pad.left - 6} y={pad.top + innerHeight - step * innerHeight + 4} textAnchor="end" className="wa-axis">{formatNumber(step * max)}</text>
      </g>)}
      {data.map((row, index) => {
        const value = row[valueKey] || 0;
        const barHeight = value / max * innerHeight;
        const left = pad.left + index * slot + (slot - barWidth) / 2;
        return <g key={row.day} onPointerEnter={() => setHover(index)}>
          <rect x={pad.left + index * slot} y={pad.top} width={slot} height={innerHeight} fill="transparent" />
          {value > 0 && <rect x={left} y={pad.top + innerHeight - barHeight} width={barWidth} height={Math.max(2, barHeight)} rx={Math.min(4, barWidth / 2)} fill={color} opacity={hover === null || hover === index ? 1 : 0.55} />}
          {index % labelEvery === 0 && <text x={left + barWidth / 2} y={height - 6} textAnchor="middle" className="wa-axis">{shortDay(row.day)}</text>}
        </g>;
      })}
    </svg>
    {hover !== null && <div className="wa-tooltip" style={{ left: Math.min(width - 150, pad.left + hover * slot + 10), top: 8 }}>
      <strong>{shortDay(data[hover].day)}</strong><span>{label}: {formatNumber(data[hover][valueKey])}</span>
    </div>}
  </figure>;
}

// Ranked list with a bar per row. Clicking a row can filter the dashboard.
export function BarList({ rows, valueKey = "sessions", labelKey = "name", format = formatNumber, extra, onSelect, empty = "No data yet." }) {
  if (!rows?.length) return <p className="wa-empty">{empty}</p>;
  const max = Math.max(1, ...rows.map(row => row[valueKey] || 0));
  return <ul className="wa-barlist">
    {rows.map(row => {
      const content = <>
        <span className="wa-bar" style={{ width: Math.max(2, (row[valueKey] || 0) / max * 100) + "%" }} aria-hidden="true" />
        <span className="wa-bar-label">{row[labelKey] || "(unknown)"}</span>
        <span className="wa-bar-value">{format(row[valueKey])}{extra ? <small>{extra(row)}</small> : null}</span>
      </>;
      return <li key={row[labelKey]}>{onSelect
        ? <button type="button" onClick={() => onSelect(row)} title="Show only these visits">{content}</button>
        : <div>{content}</div>}</li>;
    })}
  </ul>;
}

// Weekday × hour grid, darker = more visits.
export function HeatGrid({ grid, label, valueLabel = "visits" }) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const max = Math.max(1, ...grid.flat());
  const [hover, setHover] = useState(null);
  return <figure className="wa-heatgrid" aria-label={label}>
    <div className="wa-heatgrid-rows" onPointerLeave={() => setHover(null)}>
      {grid.map((row, day) => <div className="wa-heatgrid-row" key={day}>
        <span className="wa-axis">{days[day]}</span>
        {row.map((value, hour) => <span key={hour} className="wa-heatcell" onPointerEnter={() => setHover({ day, hour, value })}
          style={{ background: value ? `rgba(74, 112, 122, ${0.12 + 0.88 * value / max})` : "#f3f0eb" }}
          title={days[day] + " " + String(hour).padStart(2, "0") + ":00 · " + value + " " + valueLabel} />)}
      </div>)}
      <div className="wa-heatgrid-row wa-heatgrid-hours"><span />{Array.from({ length: 24 }, (_, hour) => <span key={hour} className="wa-axis">{hour % 3 === 0 ? hour : ""}</span>)}</div>
    </div>
    <figcaption className="wa-hint">{hover ? days[hover.day] + " " + String(hover.hour).padStart(2, "0") + ":00 to " + String(hover.hour + 1).padStart(2, "0") + ":00 · " + formatNumber(hover.value) + " " + valueLabel : "India time. Hover a square for the number."}</figcaption>
  </figure>;
}

export function Funnel({ steps }) {
  const first = Math.max(1, steps[0]?.count || 0);
  return <ol className="wa-funnel">
    {steps.map((step, index) => {
      const previous = index ? steps[index - 1].count : step.count;
      return <li key={step.step}>
        <span className="wa-funnel-label">{step.step}</span>
        <span className="wa-funnel-track"><span className="wa-funnel-bar" style={{ width: Math.max(1.5, step.count / first * 100) + "%" }} /></span>
        <span className="wa-funnel-value">{formatNumber(step.count)}<small>{index ? formatPercent(previous ? step.count / previous : 0) + " of previous step" : "100%"}</small></span>
      </li>;
    })}
  </ol>;
}

// Sortable table. columns = [[heading, key, format?]].
export function DataTable({ columns, rows, onRow, empty = "No data yet.", rowKey }) {
  const [sort, setSort] = useState(null);
  if (!rows?.length) return <p className="wa-empty">{empty}</p>;
  const sorted = sort ? [...rows].sort((a, b) => {
    const left = a[sort.key];
    const right = b[sort.key];
    const order = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
    return sort.descending ? -order : order;
  }) : rows;
  return <div className="wa-table-wrap"><table className="wa-table">
    <thead><tr>{columns.map(([heading, key]) => <th key={key} scope="col" aria-sort={sort?.key === key ? (sort.descending ? "descending" : "ascending") : undefined}>
      <button type="button" onClick={() => setSort(current => ({ key, descending: current?.key === key ? !current.descending : true }))}>{heading}{sort?.key === key ? (sort.descending ? " ↓" : " ↑") : ""}</button>
    </th>)}</tr></thead>
    <tbody>{sorted.map((row, index) => <tr key={rowKey ? rowKey(row) : index} className={onRow ? "wa-clickable" : ""} onClick={onRow ? () => onRow(row) : undefined}
      tabIndex={onRow ? 0 : undefined} onKeyDown={onRow ? event => { if (event.key === "Enter") onRow(row); } : undefined}>
      {columns.map(([heading, key, format]) => <td key={key} data-label={heading}>{format ? format(row[key], row) : row[key] === "" ? "—" : row[key]}</td>)}
    </tr>)}</tbody>
  </table></div>;
}
