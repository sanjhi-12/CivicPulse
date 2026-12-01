
import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "./adminApi";
import "./AnalyticsTrends.css";

type Complaint = {
  id: number;
  complaint_id: string;
  title: string;
  category: string;
  location: string;
  status: string;
  created_at: string;
};

function getDateKey(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function AnalyticsTrends() {
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [statusFilter, setStatusFilter] = useState("All");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  async function loadComplaints() {
    try {
      setLoading(true);
      setError("");

      const response = await adminFetch("/complaints");

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));

        throw new Error(
          result.detail || "Could not load complaints."
        );
      }

      const result: Complaint[] = await response.json();

      setComplaints(result);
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
    loadComplaints();
  }, []);

  const categories = useMemo(() => {
    return [
      ...new Set(
        complaints
          .map((complaint) => complaint.category)
          .filter(Boolean)
      ),
    ].sort();
  }, [complaints]);

  const filteredComplaints = useMemo(() => {
    return complaints.filter((complaint) => {
      const complaintDate = getDateKey(
        complaint.created_at
      );

      const matchesStatus =
        statusFilter === "All" ||
        complaint.status === statusFilter;

      const matchesCategory =
        categoryFilter === "All" ||
        complaint.category === categoryFilter;

      const matchesFromDate =
        !fromDate || complaintDate >= fromDate;

      const matchesToDate =
        !toDate || complaintDate <= toDate;

      return (
        matchesStatus &&
        matchesCategory &&
        matchesFromDate &&
        matchesToDate
      );
    });
  }, [
    complaints,
    statusFilter,
    categoryFilter,
    fromDate,
    toDate,
  ]);

  const dailyData = useMemo(() => {
    const today = new Date();

    const result: {
      date: string;
      label: string;
      count: number;
    }[] = [];

    for (let i = 6; i >= 0; i--) {
      const date = new Date(today);

      date.setDate(today.getDate() - i);

      const dateKey = getDateKey(
        `${date.getFullYear()}-${String(
          date.getMonth() + 1
        ).padStart(2, "0")}-${String(
          date.getDate()
        ).padStart(2, "0")}`
      );

      result.push({
        date: dateKey,
        label: date.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
        }),
        count: 0,
      });
    }

    const counts = new Map<string, number>();

    filteredComplaints.forEach((complaint) => {
      const key = getDateKey(complaint.created_at);

      if (key) {
        counts.set(
          key,
          (counts.get(key) || 0) + 1
        );
      }
    });

    return result.map((item) => ({
      ...item,
      count: counts.get(item.date) || 0,
    }));
  }, [filteredComplaints]);

  const maxDailyCount = Math.max(
    ...dailyData.map((item) => item.count),
    1
  );

  function resetFilters() {
    setStatusFilter("All");
    setCategoryFilter("All");
    setFromDate("");
    setToDate("");
  }

  return (
    <section className="trends-section">
      <div className="trends-heading">
        <div>
          <h2>Complaint Trends & Filters</h2>

          <p>
            Explore complaint records and daily submission trends
          </p>
        </div>

        <button
          className="trends-refresh"
          onClick={loadComplaints}
          disabled={loading}
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="trends-error">
          {error}
        </div>
      )}

      <div className="trends-filters">
        <div className="trends-filter">
          <label htmlFor="trend-status">
            Status
          </label>

          <select
            id="trend-status"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value)
            }
          >
            <option value="All">All statuses</option>
            <option value="Submitted">Submitted</option>
            <option value="Under Review">Under Review</option>
            <option value="In Progress">In Progress</option>
            <option value="Resolved">Resolved</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>

        <div className="trends-filter">
          <label htmlFor="trend-category">
            Category
          </label>

          <select
            id="trend-category"
            value={categoryFilter}
            onChange={(event) =>
              setCategoryFilter(event.target.value)
            }
          >
            <option value="All">All categories</option>

            {categories.map((category) => (
              <option
                value={category}
                key={category}
              >
                {category}
              </option>
            ))}
          </select>
        </div>

        <div className="trends-filter">
          <label htmlFor="trend-from">
            From date
          </label>

          <input
            id="trend-from"
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(event) =>
              setFromDate(event.target.value)
            }
          />
        </div>

        <div className="trends-filter">
          <label htmlFor="trend-to">
            To date
          </label>

          <input
            id="trend-to"
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(event) =>
              setToDate(event.target.value)
            }
          />
        </div>

        <button
          className="trends-reset"
          onClick={resetFilters}
        >
          Reset
        </button>
      </div>

      <div className="trends-result-count">
        Showing{" "}
        <strong>{filteredComplaints.length}</strong>{" "}
        of {complaints.length} complaints
      </div>

      <div className="trends-panel">
        <h3>Complaints Over the Last 7 Days</h3>

        <p className="trends-subtitle">
          Daily complaint submissions based on selected filters
        </p>

        <div className="daily-chart">
          {dailyData.map((item) => (
            <div
              className="daily-chart-column"
              key={item.date}
            >
              <span className="daily-chart-value">
                {item.count}
              </span>

              <div className="daily-chart-bar-area">
                <div
                  className="daily-chart-bar"
                  style={{
                    height: `${
                      item.count === 0
                        ? 0
                        : Math.max(
                            8,
                            (item.count / maxDailyCount) * 100
                          )
                    }%`,
                  }}
                />
              </div>

              <span className="daily-chart-label">
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="trends-panel trends-table-panel">
        <h3>Filtered Complaints</h3>

        {loading ? (
          <p className="trends-empty">
            Loading complaints...
          </p>
        ) : filteredComplaints.length === 0 ? (
          <p className="trends-empty">
            No complaints match the selected filters.
          </p>
        ) : (
          <div className="trends-table-wrapper">
            <table className="trends-table">
              <thead>
                <tr>
                  <th>Complaint ID</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Location</th>
                  <th>Date</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {filteredComplaints.map((complaint) => (
                  <tr key={complaint.complaint_id}>
                    <td>{complaint.complaint_id}</td>

                    <td>{complaint.title}</td>

                    <td>{complaint.category}</td>

                    <td>{complaint.location}</td>

                    <td>
                      {formatDate(complaint.created_at)}
                    </td>

                    <td>
                      <span className="trends-status">
                        {complaint.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}


