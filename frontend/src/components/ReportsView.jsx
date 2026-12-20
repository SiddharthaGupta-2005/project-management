import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";

export function ReportsView({ projectId, project, sprints = [] }) {
  const { api } = useAuth();
  const [selectedSprintId, setSelectedSprintId] = useState(
    () =>
      sprints.find((s) => s.status === "active")?._id ||
      sprints[0]?._id ||
      ""
  );
  const [burndown, setBurndown] = useState(null);
  const [velocity, setVelocity] = useState([]);
  const [cumulative, setCumulative] = useState([]);
  const [hoverPoint, setHoverPoint] = useState(null);

  useEffect(() => {
    if (!selectedSprintId && sprints.length > 0) {
      setSelectedSprintId(
        sprints.find((s) => s.status === "active")?._id || sprints[0]._id
      );
    }
  }, [sprints, selectedSprintId]);

  const loadReports = useCallback(async () => {
    if (!projectId) return;
    try {
      const [bdRes, velRes, cumRes] = await Promise.all([
        typeof api.getBurndownReport === "function" && selectedSprintId
          ? api.getBurndownReport(projectId, selectedSprintId).catch(() => null)
          : Promise.resolve(null),
        typeof api.getVelocityReport === "function"
          ? api.getVelocityReport(projectId).catch(() => null)
          : Promise.resolve(null),
        typeof api.getCumulativeReport === "function"
          ? api.getCumulativeReport(projectId).catch(() => null)
          : Promise.resolve(null),
      ]);
      setBurndown(bdRes?.data || null);
      setVelocity(
        Array.isArray(velRes?.data)
          ? velRes.data
          : Array.isArray(velRes?.data?.sprints)
            ? velRes.data.sprints
            : []
      );
      setCumulative(
        Array.isArray(cumRes?.data)
          ? cumRes.data
          : Array.isArray(cumRes?.data?.series)
            ? cumRes.data.series
            : []
      );
    } catch {
      // handled gracefully
    }
  }, [api, projectId, selectedSprintId]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const series = Array.isArray(burndown?.series) ? burndown.series : [];
  const maxY = Math.max(
    1,
    ...series.flatMap((pt) => [pt.idealRemaining || 0, pt.actualRemaining || 0])
  );
  const chartW = 540;
  const chartH = 200;
  const pad = 28;

  const toCoords = (pts, key) =>
    pts.map((pt, idx) => {
      const x =
        pts.length <= 1
          ? pad
          : pad + (idx / (pts.length - 1)) * (chartW - pad * 2);
      const y =
        chartH - pad - ((pt[key] || 0) / maxY) * (chartH - pad * 2);
      return { x, y, pt };
    });

  const idealCoords = toCoords(series, "idealRemaining");
  const actualCoords = toCoords(series, "actualRemaining");

  const toPolyline = (coords) =>
    coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");

  const maxVel = Math.max(
    1,
    ...velocity.flatMap((v) => [v.committedPoints || 0, v.completedPoints || 0])
  );

  return (
    <div className="reports-grid">
      {/* Burndown Chart (Scrum) */}
      {project?.projectType !== "kanban" && (
        <div className="surface-card">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              marginBottom: 10,
            }}
          >
            <h3 style={{ margin: 0 }}>Sprint Burndown</h3>
            <select
              className="select"
              aria-label="Select sprint for burndown"
              style={{ width: 190 }}
              value={selectedSprintId}
              onChange={(e) => setSelectedSprintId(e.target.value)}
            >
              {sprints.length === 0 && <option value="">No sprints</option>}
              {sprints.map((sp) => (
                <option key={sp._id} value={sp._id}>
                  {sp.name} ({sp.status})
                </option>
              ))}
            </select>
          </div>

          {series.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
              Start a sprint with dates and story points to view the burndown
              chart.
            </div>
          ) : (
            <div className="svg-chart-wrap">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="svg-chart"
                role="img"
                aria-label="Sprint burndown chart"
              >
                <line
                  x1={pad}
                  y1={chartH - pad}
                  x2={chartW - pad}
                  y2={chartH - pad}
                  stroke="var(--border-strong)"
                />
                <line
                  x1={pad}
                  y1={pad}
                  x2={pad}
                  y2={chartH - pad}
                  stroke="var(--border-strong)"
                />
                <polyline
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  points={toPolyline(idealCoords)}
                />
                <polyline
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.5"
                  points={toPolyline(actualCoords)}
                />
                {actualCoords.map((c, idx) => (
                  <circle
                    key={idx}
                    cx={c.x}
                    cy={c.y}
                    r="4"
                    fill="#2563eb"
                    onMouseEnter={() => setHoverPoint(c.pt)}
                    onMouseLeave={() => setHoverPoint(null)}
                  />
                ))}
              </svg>
              <div className="chart-legend-row">
                <span>--- Ideal remaining</span>
                <span style={{ color: "#2563eb" }}>— Actual remaining</span>
                {hoverPoint && (
                  <span className="chart-tooltip-inline">
                    {hoverPoint.date}: Ideal {hoverPoint.idealRemaining} / Actual{" "}
                    {hoverPoint.actualRemaining}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Velocity Bar Chart */}
      {project?.projectType !== "kanban" && (
        <div className="surface-card">
          <h3>Sprint Velocity</h3>
          {velocity.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
              Complete sprints to track committed vs. completed velocity.
            </div>
          ) : (
            <div className="velocity-bars-wrap">
              {velocity.map((v) => {
                const commPct = Math.round(
                  ((v.committedPoints || 0) / maxVel) * 100
                );
                const compPct = Math.round(
                  ((v.completedPoints || 0) / maxVel) * 100
                );
                return (
                  <div key={v.sprintId || v.name} className="velocity-col">
                    <div className="velocity-bar-pair">
                      <div
                        className="vel-bar committed"
                        style={{ height: `${Math.max(4, commPct)}%` }}
                        title={`Committed: ${v.committedPoints || 0} pts`}
                      />
                      <div
                        className="vel-bar completed"
                        style={{ height: `${Math.max(4, compPct)}%` }}
                        title={`Completed: ${v.completedPoints || 0} pts`}
                      />
                    </div>
                    <div className="velocity-label">{v.name}</div>
                    <div className="velocity-nums">
                      {v.completedPoints || 0}/{v.committedPoints || 0}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Cumulative / Kanban Throughput */}
      <div className="surface-card">
        <h3>Cumulative Flow & Throughput</h3>
        {cumulative.length === 0 ? (
          <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
            No cumulative breakdown available yet.
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>To Do</th>
                  <th>In Progress</th>
                  <th>Done</th>
                </tr>
              </thead>
              <tbody>
                {cumulative.slice(-7).map((row) => (
                  <tr key={row.date}>
                    <td>{row.date}</td>
                    <td>{row.todo ?? 0}</td>
                    <td>{row.in_progress ?? 0}</td>
                    <td>{row.done ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
