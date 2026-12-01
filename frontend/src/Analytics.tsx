
import { useEffect, useState } from "react";
import { adminFetch } from "./adminApi";
import "./Analytics.css";

type AnalyticsData = {
  total_complaints: number;
  open_backlog: number;
  resolved_complaints: number;
  rejected_complaints: number;
  reopened_complaints: number;
  status_counts: Record<string, number>;
  average_first_response_hours: number | null;
  average_resolution_hours: number | null;
  first_response_sample_size: number;
  resolution_sample_size: number;
};

const STATUS_COLORS: Record<string, string> = {
  Submitted: "#64748b",
  "Under Review": "#d97706",
  "In Progress": "#2563eb",
  Resolved: "#16a34a",
  Rejected: "#dc2626",
  Reopened: "#9333ea",
};

function formatHours(value: number | null) {
  if (value === null || value === undefined) {
    return "N/A";
  }

  if (value < 1) {
    return `${Math.round(value * 60)} min`;
  }

  return `${value.toFixed(1)} hrs`;
}

export default function Analytics() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadAnalytics() {
    try {
      setLoading(true);
      setError("");

      const response = await adminFetch(
        "/analytics/summary"
      );

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));

        throw new Error(
          result.detail || "Unable to load analytics."
        );
      }

      const result: AnalyticsData = await response.json();

      setData(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAnalytics();
  }, []);

  if (loading) {
    return (
      <section className="analytics-section">
        <div className="analytics-heading">
          <div>
            <h2>Analytics Overview</h2>
            <p>Loading complaint performance data...</p>
          </div>
        </div>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="analytics-section">
        <div className="analytics-heading">
          <div>
            <h2>Analytics Overview</h2>
            <p className="analytics-error">
              {error || "Analytics data unavailable."}
            </p>
          </div>

          <button
            className="analytics-refresh"
            onClick={loadAnalytics}
          >
            Retry
          </button>
        </div>
      </section>
    );
  }

  const statusEntries = Object.entries(data.status_counts);

  const maxStatusCount = Math.max(
    ...statusEntries.map(([, count]) => count),
    1
  );

  return (
    <section className="analytics-section">
      <div className="analytics-heading">
        <div>
          <h2>Analytics Overview</h2>
          <p>
            Real-time complaint performance from CivicPulse
          </p>
        </div>

        <button
          className="analytics-refresh"
          onClick={loadAnalytics}
        >
          Refresh
        </button>
      </div>

      <div className="analytics-cards">
        <div className="analytics-card">
          <span className="analytics-card-label">
            Total Complaints
          </span>
          <strong>{data.total_complaints}</strong>
          <span className="analytics-card-note">
            All recorded complaints
          </span>
        </div>

        <div className="analytics-card">
          <span className="analytics-card-label">
            Open Backlog
          </span>
          <strong>{data.open_backlog}</strong>
          <span className="analytics-card-note">
            Not yet resolved or closed
          </span>
        </div>

        <div className="analytics-card">
          <span className="analytics-card-label">
            Resolved
          </span>
          <strong>{data.resolved_complaints}</strong>
          <span className="analytics-card-note">
            Currently resolved complaints
          </span>
        </div>

        <div className="analytics-card">
          <span className="analytics-card-label">
            Rejected
          </span>
          <strong>{data.rejected_complaints}</strong>
          <span className="analytics-card-note">
            Rejected complaints
          </span>
        </div>
      </div>

      <div className="analytics-detail-grid">
        <div className="analytics-panel">
          <h3>Status Distribution</h3>

          <p className="analytics-panel-subtitle">
            Current complaints by status
          </p>

          {statusEntries.length === 0 ? (
            <p className="analytics-empty">
              No complaint data available yet.
            </p>
          ) : (
            <div className="status-chart">
              {statusEntries.map(([status, count]) => {
                const percentage =
                  (count / maxStatusCount) * 100;

                return (
                  <div
                    className="status-chart-row"
                    key={status}
                  >
                    <div className="status-chart-label">
                      <span
                        className="status-dot"
                        style={{
                          backgroundColor:
                            STATUS_COLORS[status] || "#64748b",
                        }}
                      />

                      <span>{status}</span>

                      <strong>{count}</strong>
                    </div>

                    <div className="status-chart-track">
                      <div
                        className="status-chart-fill"
                        style={{
                          width: `${percentage}%`,
                          backgroundColor:
                            STATUS_COLORS[status] || "#64748b",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="analytics-panel">
          <h3>Response Performance</h3>

          <p className="analytics-panel-subtitle">
            Average time calculated from recorded events
          </p>

          <div className="performance-metric">
            <div>
              <span>Average First Response</span>

              <strong>
                {formatHours(
                  data.average_first_response_hours
                )}
              </strong>
            </div>

            <span className="performance-sample">
              {data.first_response_sample_size} records
            </span>
          </div>

          <div className="performance-metric">
            <div>
              <span>Average Resolution</span>

              <strong>
                {formatHours(
                  data.average_resolution_hours
                )}
              </strong>
            </div>

            <span className="performance-sample">
              {data.resolution_sample_size} records
            </span>
          </div>

          <div className="performance-metric">
            <div>
              <span>Reopened Complaints</span>

              <strong>
                {data.reopened_complaints}
              </strong>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
