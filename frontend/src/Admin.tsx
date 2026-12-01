
import { useEffect, useState } from "react";
import FuzzyDuplicateReview from "./FuzzyDuplicateReview";
import "./Admin.css";

type Complaint = {
  id: number;
  complaint_id: string;
  title: string;
  description: string;
  category: string;
  location: string;
  department?: string;
  status: string;
  created_at: string;
};

type CitizenFeedback = {
  complaint_id: string;
  title: string;
  location: string;
  department: string | null;
  status: string;
  citizen_email: string;
  decision: "verified" | "reinspection_requested";
  rating: number | null;
  review: string | null;
  reason: string | null;
  created_at: string;
    admin_action: "reopen" | "dismiss" | null;
  admin_note: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
};


type ComplaintHistoryEvent = {
  id: number;
  previous_status: string | null;
  new_status: string;
  changed_at: string;
  actor_type?: string;
  actor_name?: string;
  notes?: string | null;
};


type DepartmentAnalytics = {
  department: string;
  total_complaints: number;
  open_complaints: number;
  resolved_complaints: number;
  rejected_complaints: number;
  resolution_rate: number;
  average_resolution_hours: number | null;
  resolution_sample_size: number;
};

type CategoryAnalytics = {
  category: string;
  total_complaints: number;
  open_complaints: number;
  resolved_complaints: number;
};

type MonthlyAnalytics = {
  month: string;
  label: string;
  complaints: number;
};

type AnalyticsSummary = {
  total_complaints: number;
  open_backlog: number;
  resolved_complaints: number;
  rejected_complaints: number;
  reopened_complaints: number;
  status_counts: Record<string, number>;

  resolution_rate: number;

  average_first_response_hours: number | null;
  average_resolution_hours: number | null;

  first_response_sample_size: number;
  resolution_sample_size: number;

  department_breakdown: DepartmentAnalytics[];
  fastest_department: DepartmentAnalytics | null;
  highest_pending_department: DepartmentAnalytics | null;

  category_breakdown: CategoryAnalytics[];
  top_categories: CategoryAnalytics[];

  monthly_trend: MonthlyAnalytics[];
};

const API = "/api";

const STATUSES = [
  "Submitted",
  "Under Review",
  "In Progress",
  "Resolved",
  "Rejected",
];

function getAdminToken(): string | null {
  return sessionStorage.getItem(
    "civicpulse_admin_token"
  );
}

async function adminFetch(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = getAdminToken();

  if (!token) {
    throw new Error(
      "Admin session expired. Please log in again."
    );
  }

  const headers = new Headers(options.headers);

  headers.set(
    "Authorization",
    `Bearer ${token}`
  );

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    sessionStorage.removeItem(
      "civicpulse_admin_token"
    );

    throw new Error(
      "Your admin session has expired. Please log in again."
    );
  }

  if (response.status === 403) {
    throw new Error(
      "You do not have permission to perform this action."
    );
  }

  return response;
}

function formatHours(
  hours: number | null | undefined
): string {
  if (hours === null || hours === undefined) {
    return "—";
  }

  if (hours < 1) {
    return `${Math.round(hours * 60)} min`;
  }

  if (hours < 24) {
    return `${hours.toFixed(1)} hrs`;
  }

  return `${(hours / 24).toFixed(1)} days`;
}

function formatPercentage(
  value: number | null | undefined
): string {
  if (value === null || value === undefined) {
    return "0%";
  }

  return `${value.toFixed(1)}%`;
}

function getStatusClass(status: string): string {
  return status
    .toLowerCase()
    .replace(/\s+/g, "-");
}

function Admin() {
  const [complaints, setComplaints] = useState<
    Complaint[]
  >([]);

  const [analytics, setAnalytics] =
    useState<AnalyticsSummary | null>(null);

  const [loading, setLoading] = useState(true);

  const [analyticsLoading, setAnalyticsLoading] =
    useState(true);

  const [error, setError] = useState("");

  const [analyticsError, setAnalyticsError] =
    useState("");

  const [updatingId, setUpdatingId] = useState<
    string | null
  >(null);

  const [message, setMessage] = useState("");

const [selectedComplaint, setSelectedComplaint] =
  useState<Complaint | null>(null);

const [citizenFeedback, setCitizenFeedback] = useState<CitizenFeedback[]>([]);
const [feedbackLoading, setFeedbackLoading] = useState(false);
const [feedbackError, setFeedbackError] = useState("");
const [reviewingComplaintId, setReviewingComplaintId] = useState("");
const [adminReviewNote, setAdminReviewNote] = useState("");
const [reviewAction, setReviewAction] = useState<"reopen" | "dismiss">("reopen");

  const [proofDescription, setProofDescription] = useState("");
const [proofPhoto, setProofPhoto] = useState<File | null>(null);
const [proofUploading, setProofUploading] = useState(false);

const [complaintHistory, setComplaintHistory] =
  useState<ComplaintHistoryEvent[]>([]);

const [historyLoading, setHistoryLoading] =
  useState(false);

const [historyError, setHistoryError] =
  useState("");

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
const [departmentFilter, setDepartmentFilter] = useState("All");
const [sortOrder, setSortOrder] = useState("newest");

  // =====================================================
  // LOAD COMPLAINTS
  // =====================================================

  async function loadComplaints() {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const response = await adminFetch(
        `${API}/complaints`
      );

      const result = await response
        .json()
        .catch(() => []);

      if (!response.ok) {
        throw new Error(
          result.detail ||
            "Could not load complaints."
        );
      }

      const complaintList = Array.isArray(result)
        ? result
        : result.complaints ??
          result.items ??
          [];

      setComplaints(complaintList);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load complaints."
      );
    } finally {
      setLoading(false);
    }
  }

  // =====================================================
  // LOAD ANALYTICS
  // =====================================================

  async function loadAnalytics() {
    setAnalyticsLoading(true);
    setAnalyticsError("");

    try {
      const response = await adminFetch(
        `${API}/analytics/summary`
      );

      const result = await response
        .json()
        .catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.detail ||
            "Could not load analytics."
        );
      }

      setAnalytics(result);
    } catch (err) {
      setAnalyticsError(
        err instanceof Error
          ? err.message
          : "Unable to load analytics."
      );
    } finally {
      setAnalyticsLoading(false);
    }
  }

  // =====================================================
  // LOAD CITIZEN FEEDBACK
  // =====================================================

  async function loadCitizenFeedback() {
    setFeedbackLoading(true);
    setFeedbackError("");

    try {
      const response = await adminFetch(
        `${API}/admin/citizen-feedback`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Unable to load citizen feedback."
        );
      }

      setCitizenFeedback(data.feedback || []);
    } catch (error) {
      setFeedbackError(
        error instanceof Error
          ? error.message
          : "Unable to load citizen feedback."
      );
    } finally {
      setFeedbackLoading(false);
    }
  }
async function reviewReinspectionRequest(
  complaintId: string,
  action: "reopen" | "dismiss"
) {
  const note = adminReviewNote.trim();

  if (!note) {
    setFeedbackError("Please enter an explanation for your decision.");
    return;
  }

  setReviewingComplaintId(complaintId);
  setFeedbackError("");

  try {
    const formData = new FormData();
    formData.append("action", action);
    formData.append("admin_note", note);

    const response = await adminFetch(
      `${API}/admin/complaints/${encodeURIComponent(complaintId)}/reinspection`,
      {
        method: "POST",
        body: formData,
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Unable to review reinspection request.");
    }

    setMessage(data.message || "Reinspection request reviewed.");
    setAdminReviewNote("");
    await refreshDashboard();
  } catch (error) {
    setFeedbackError(
      error instanceof Error
        ? error.message
        : "Unable to review reinspection request."
    );
  } finally {
    setReviewingComplaintId("");
  }
}

  // =====================================================
  // INITIAL LOAD
  // =====================================================

  useEffect(() => {
  void loadComplaints();
  void loadAnalytics();
  void loadCitizenFeedback();
}, []);

  // =====================================================
  // REFRESH
  // =====================================================

  async function refreshDashboard() {
  await Promise.all([
    loadComplaints(),
    loadAnalytics(),
    loadCitizenFeedback(),
  ]);
}

  // =====================================================
  // CHANGE COMPLAINT STATUS
  // =====================================================

  async function changeStatus(
    complaintId: string,
    newStatus: string
  ) {
    setUpdatingId(complaintId);
    setError("");
    setMessage("");

    try {
      const response = await adminFetch(
        `${API}/complaints/${encodeURIComponent(
          complaintId
        )}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status: newStatus,
          }),
        }
      );

      const result = await response
        .json()
        .catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.detail ||
            "Status update failed."
        );
      }

      setComplaints((previous) =>
        previous.map((complaint) =>
          complaint.complaint_id === complaintId
            ? {
                ...complaint,
                status: newStatus,
              }
            : complaint
        )
      );

      setMessage(
        `Status updated for ${complaintId}`
      );

      // Refresh metrics after a status change.
      void loadAnalytics();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update complaint status."
      );
    } finally {
      setUpdatingId(null);
    }
  }

  // =====================================================
  // SUBMIT RESOLUTION PROOF
  // =====================================================

  async function submitResolutionProof(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!selectedComplaint) {
      setError("Please select a complaint first.");
      return;
    }

    if (!proofPhoto) {
      setError("Please select a resolution photograph.");
      return;
    }

    if (!proofDescription.trim()) {
      setError("Please describe the work completed.");
      return;
    }

    setProofUploading(true);
    setError("");
    setMessage("");

    try {
      const formData = new FormData();
      formData.append("description", proofDescription.trim());
      formData.append("photo", proofPhoto);

      const response = await adminFetch(
        `${API}/complaints/${encodeURIComponent(
          selectedComplaint.complaint_id
        )}/resolution`,
        {
          method: "POST",
          body: formData,
        }
      );

async function loadCitizenFeedback() {
  setFeedbackLoading(true);
  setFeedbackError("");

  try {
    const response = await adminFetch(
      `${API}/admin/citizen-feedback`
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.detail || "Unable to load citizen feedback."
      );
    }

    setCitizenFeedback(data.feedback || []);
  } catch (error) {
    setFeedbackError(
      error instanceof Error
        ? error.message
        : "Unable to load citizen feedback."
    );
  } finally {
    setFeedbackLoading(false);
  }
}


      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.detail || "Could not submit resolution proof."
        );
      }

      setMessage(
        `Resolution proof submitted successfully for ${selectedComplaint.complaint_id}.`
      );

      setSelectedComplaint(null);
      setProofDescription("");
      setProofPhoto(null);

      await refreshDashboard();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to submit resolution proof."
      );
    } finally {
      setProofUploading(false);
    }
  }

  // =====================================================
  // SEARCH, STATUS AND DEPARTMENT FILTERS
  // =====================================================

  const filteredComplaints = complaints.filter(
    (complaint) => {
      const search = searchTerm.trim().toLowerCase();

      const matchesSearch =
        !search ||
        complaint.complaint_id
          ?.toLowerCase()
          .includes(search) ||
        complaint.title
          ?.toLowerCase()
          .includes(search) ||
        complaint.category
          ?.toLowerCase()
          .includes(search) ||
        complaint.location
          ?.toLowerCase()
          .includes(search);

      const matchesStatus =
        statusFilter === "All" ||
        complaint.status === statusFilter;

      const matchesDepartment =
        departmentFilter === "All" ||
        (complaint.department || "Unassigned") ===
          departmentFilter;

      return (
        matchesSearch &&
        matchesStatus &&
        matchesDepartment
      );
    }
  );

  const departmentOptions: string[] = Array.from(
    new Set<string>(
      complaints.map(
        (complaint): string =>
          complaint.department?.trim() || "Unassigned"
      )
    )
  ).sort((a, b) => a.localeCompare(b));

const sortedComplaints = [...filteredComplaints].sort(
  (a, b) => {
    if (sortOrder === "oldest") {
      return (
        new Date(a.created_at).getTime() -
        new Date(b.created_at).getTime()
      );
    }

    if (sortOrder === "status") {
      const statusPriority: Record<string, number> = {
        Submitted: 1,
        "Under Review": 2,
        "In Progress": 3,
        Resolved: 4,
        Rejected: 5,
      };

      return (
        (statusPriority[a.status] ?? 99) -
        (statusPriority[b.status] ?? 99)
      );
    }

    // Default: newest first
    return (
      new Date(b.created_at).getTime() -
      new Date(a.created_at).getTime()
    );
  }
);

  // =====================================================
  // FALLBACK COUNTS
  // =====================================================

  const totalComplaints =
    analytics?.total_complaints ??
    complaints.length;

  const pendingComplaints =
    analytics?.open_backlog ??
    complaints.filter(
      (complaint) =>
        complaint.status !== "Resolved" &&
        complaint.status !== "Closed" &&
        complaint.status !== "Rejected"
    ).length;

  const inProgressComplaints =
    analytics?.status_counts?.[
      "In Progress"
    ] ??
    complaints.filter(
      (complaint) =>
        complaint.status === "In Progress"
    ).length;

  const resolvedComplaints =
    analytics?.resolved_complaints ??
    complaints.filter(
      (complaint) =>
        complaint.status === "Resolved"
    ).length;

  const resolutionRate =
    analytics?.resolution_rate ??
    0;

  const departmentBreakdown =
    analytics?.department_breakdown ?? [];

  const topCategories =
    analytics?.top_categories ?? [];

  const monthlyTrend =
    analytics?.monthly_trend ?? [];

  const maxMonthlyCount = Math.max(
    ...monthlyTrend.map(
      (item) => item.complaints
    ),
    1
  );

  const maxCategoryCount = Math.max(
    ...topCategories.map(
      (item) => item.total_complaints
    ),
    1
  );

  const maxDepartmentCount = Math.max(
    ...departmentBreakdown.map(
      (item) => item.total_complaints
    ),
    1
  );

  // =====================================================
  // UI
  // =====================================================

  return (
    <section className="admin-section">
      <div className="admin-container">
        {/* HEADER */}

        <div className="admin-header">
          <div>
            <p className="admin-eyebrow">
              CIVICPULSE ADMINISTRATION
            </p>

            <h2>Complaint Dashboard</h2>

            <p className="admin-subtitle">
              Review citizen complaints and
              manage their progress.
            </p>
          </div>

          <button
            className="admin-refresh-button"
            onClick={() =>
              void refreshDashboard()
            }
            disabled={
              loading || analyticsLoading
            }
          >
            {loading || analyticsLoading
              ? "Refreshing..."
              : "Refresh"}
          </button>
        </div>

        {/* MESSAGES */}

        {message && (
          <div className="admin-success-message">
            {message}
          </div>
        )}

        {error && (
          <div className="admin-error-message">
            {error}
          </div>
        )}

        {/* OVERVIEW CARDS */}

        <div className="admin-stats">
          <div className="admin-stat-card">
            <span>Total Complaints</span>
            <strong>
              {totalComplaints}
            </strong>
          </div>

          <div className="admin-stat-card">
            <span>Open Backlog</span>
            <strong>
              {pendingComplaints}
            </strong>
          </div>

          <div className="admin-stat-card">
            <span>In Progress</span>
            <strong>
              {inProgressComplaints}
            </strong>
          </div>

          <div className="admin-stat-card">
            <span>Resolved</span>
            <strong>
              {resolvedComplaints}
            </strong>
          </div>
        </div>

        {/* ANALYTICS */}

        <section className="cp-analytics">
          <div className="cp-analytics-heading">
            <div>
              <p className="admin-eyebrow">
                PERFORMANCE OVERVIEW
              </p>

              <h3>City Response Insights</h3>
            </div>

            {analyticsLoading && (
              <span className="cp-muted">
                Updating analytics...
              </span>
            )}
          </div>

          {analyticsError && (
            <div className="admin-error-message">
              Analytics unavailable:{" "}
              {analyticsError}
            </div>
          )}

          {/* PERFORMANCE METRICS */}

          <div className="cp-metric-grid">
            <div className="cp-metric-card">
              <span>Resolution Rate</span>

              <strong>
                {formatPercentage(
                  resolutionRate
                )}
              </strong>

              <small>
                Resolved / total complaints
              </small>
            </div>

            <div className="cp-metric-card">
              <span>Avg. First Response</span>

              <strong>
                {formatHours(
                  analytics
                    ?.average_first_response_hours
                )}
              </strong>

              <small>
                Based on{" "}
                {analytics
                  ?.first_response_sample_size ??
                  0}{" "}
                records
              </small>
            </div>

            <div className="cp-metric-card">
              <span>Avg. Resolution Time</span>

              <strong>
                {formatHours(
                  analytics
                    ?.average_resolution_hours
                )}
              </strong>

              <small>
                Based on{" "}
                {analytics
                  ?.resolution_sample_size ??
                  0}{" "}
                resolved records
              </small>
            </div>

            <div className="cp-metric-card">
              <span>Reopened Complaints</span>

              <strong>
                {analytics
                  ?.reopened_complaints ??
                  0}
              </strong>

              <small>
                Complaints reopened after resolution
              </small>
            </div>
          </div>

          {/* MONTHLY TREND */}

          <div className="cp-analytics-panel">
            <div className="cp-panel-heading">
              <div>
                <h3>Complaint Trend</h3>

                <p>
                  Complaints received over the
                  latest six months
                </p>
              </div>
            </div>

            {monthlyTrend.length === 0 ? (
              <div className="cp-chart-empty">
                No monthly trend data available.
              </div>
            ) : (
              <div className="cp-monthly-chart">
                {monthlyTrend.map((item) => {
                  const height =
                    item.complaints === 0
                      ? 0
                      : Math.max(
                          6,
                          (item.complaints /
                            maxMonthlyCount) *
                            100
                        );

                  return (
                    <div
                      className="cp-month-column"
                      key={item.month}
                    >
                      <span className="cp-chart-value">
                        {item.complaints}
                      </span>

                      <div className="cp-month-bar-area">
                        <div
                          className="cp-month-bar"
                          style={{
                            height: `${height}%`,
                          }}
                          title={`${item.label}: ${item.complaints} complaints`}
                        />
                      </div>

                      <span className="cp-month-label">
                        {item.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* DEPARTMENT ANALYTICS */}

          <div className="cp-analytics-panel">
            <div className="cp-panel-heading">
              <div>
                <h3>Department Performance</h3>

                <p>
                  Complaint distribution and
                  resolution by department
                </p>
              </div>
            </div>

            {departmentBreakdown.length ===
            0 ? (
              <div className="cp-chart-empty">
                Department analytics will appear
                when complaint data is available.
              </div>
            ) : (
              <>
                <div className="cp-department-bars">
                  {departmentBreakdown.map(
                    (department) => {
                      const width =
                        (department.total_complaints /
                          maxDepartmentCount) *
                        100;

                      return (
                        <div
                          className="cp-department-row"
                          key={department.department}
                        >
                          <div className="cp-department-label">
                            <strong>
                              {department.department}
                            </strong>

                            <span>
                              {
                                department.total_complaints
                              }{" "}
                              total ·{" "}
                              {
                                department.open_complaints
                              }{" "}
                              open
                            </span>
                          </div>

                          <div className="cp-bar-track">
                            <div
                              className="cp-bar-fill"
                              style={{
                                width: `${width}%`,
                              }}
                            />
                          </div>
                        </div>
                      );
                    }
                  )}
                </div>

                <div className="cp-department-table-wrap">
                  <table className="cp-department-table">
                    <thead>
                      <tr>
                        <th>Department</th>
                        <th>Total</th>
                        <th>Resolved</th>
                        <th>Resolution Rate</th>
                        <th>Avg. Time</th>
                      </tr>
                    </thead>

                    <tbody>
                      {departmentBreakdown.map(
                        (department) => (
                          <tr
                            key={
                              department.department
                            }
                          >
                            <td>
                              {
                                department.department
                              }
                            </td>

                            <td>
                              {
                                department.total_complaints
                              }
                            </td>

                            <td>
                              {
                                department.resolved_complaints
                              }
                            </td>

                            <td>
                              {formatPercentage(
                                department.resolution_rate
                              )}
                            </td>

                            <td>
                              {formatHours(
                                department.average_resolution_hours
                              )}
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <div className="cp-department-highlights">
              <div>
                <span>
                  Fastest Resolution Department
                </span>

                <strong>
                  {analytics?.fastest_department
                    ?.department ?? "—"}
                </strong>

                <small>
                  {formatHours(
                    analytics
                      ?.fastest_department
                      ?.average_resolution_hours
                  )}
                </small>
              </div>

              <div>
                <span>
                  Highest Pending Workload
                </span>

                <strong>
                  {analytics
                    ?.highest_pending_department
                    ?.department ?? "—"}
                </strong>

                <small>
                  {analytics
                    ?.highest_pending_department
                    ?.open_complaints ??
                    0}{" "}
                  open complaints
                </small>
              </div>
            </div>
          </div>

          {/* CATEGORY ANALYTICS */}

          <div className="cp-analytics-panel">
            <div className="cp-panel-heading">
              <div>
                <h3>Top Complaint Categories</h3>

                <p>
                  Most frequently reported civic
                  issues
                </p>
              </div>
            </div>

            {topCategories.length === 0 ? (
              <div className="cp-chart-empty">
                No category data available.
              </div>
            ) : (
              <div className="cp-category-list">
                {topCategories.map(
                  (category, index) => {
                    const width =
                      (category.total_complaints /
                        maxCategoryCount) *
                      100;

                    return (
                      <div
                        className="cp-category-row"
                        key={category.category}
                      >
                        <div className="cp-category-info">
                          <span className="cp-category-rank">
                            {String(
                              index + 1
                            ).padStart(2, "0")}
                          </span>

                          <strong>
                            {category.category}
                          </strong>

                          <span>
                            {
                              category.total_complaints
                            }
                          </span>
                        </div>

                        <div className="cp-bar-track">
                          <div
                            className="cp-bar-fill cp-category-bar"
                            style={{
                              width: `${width}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            )}
          </div>

          {/* STATUS DISTRIBUTION */}

          <div className="cp-analytics-panel">
            <div className="cp-panel-heading">
              <div>
                <h3>Status Distribution</h3>

                <p>
                  Current status of all complaints
                </p>
              </div>
            </div>

            <div className="cp-status-grid">
              {Object.entries(
                analytics?.status_counts ?? {}
              ).map(([status, count]) => (
                <div
                  className="cp-status-item"
                  key={status}
                >
                  <span
                    className={`cp-status-dot ${getStatusClass(
                      status
                    )}`}
                  />

                  <span>{status}</span>

                  <strong>{count}</strong>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ALL COMPLAINTS TABLE */}
        <div className="admin-table-card">

        
        <div className="admin-table-heading">
        <h3>All Complaints</h3>
        <p className="cp-complaint-count">
  Showing {sortedComplaints.length} of {complaints.length} complaints
</p>

        <span>
        {filteredComplaints.length} of{" "}
        {complaints.length} records
        </span>
        </div>

<div className="cp-complaint-search">
<input
  type="text"
  placeholder="Search by complaint ID, title, category or location..."
  value={searchTerm}
  onChange={(event) =>
    setSearchTerm(event.target.value)
  }
/>

<div className="cp-complaint-filters">

<select
  className="cp-filter-select"
  value={sortOrder}
  onChange={(e) => setSortOrder(e.target.value)}
>
  <option value="newest">Newest First</option>
  <option value="oldest">Oldest First</option>
  <option value="status">Sort by Status</option>
</select>

  <select
    className="cp-filter-select"
    value={statusFilter}
    onChange={(e) => setStatusFilter(e.target.value)}
  >
    <option value="All">All Statuses</option>
    <option value="Submitted">Submitted</option>
    <option value="Under Review">Under Review</option>
    <option value="In Progress">In Progress</option>
    <option value="Resolved">Resolved</option>
    <option value="Rejected">Rejected</option>
  </select>

  <select
    className="cp-filter-select"
    value={departmentFilter}
    onChange={(e) => setDepartmentFilter(e.target.value)}
  >
    <option value="All">All Departments</option>

    {departmentOptions.map((department) => (
      <option key={department} value={department}>
        {department}
      </option>
    ))}
  </select>
</div>


{searchTerm && (
  <button
    type="button"
    onClick={() => setSearchTerm("")}
  >
    Clear
  </button>
)}
</div>


          {loading ? (
            <div className="admin-empty-state">
              Loading complaints...
            </div>
          ) : filteredComplaints.length === 0 ? (
            <div className="admin-empty-state">
  No complaints match your search.
</div>
          ) : (
            <div className="admin-table-wrapper">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Complaint ID</th>
                    <th>Complaint</th>
                    <th>Category</th>
                    <th>Location</th>
                    <th>Date</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {sortedComplaints.map((complaint) => (
                      <tr
                        key={
                          complaint.complaint_id
                        }
                      >
                        <td>
                          <strong className="admin-complaint-id">
                            {
                              complaint.complaint_id
                            }
                          </strong>
                        </td>

                        <td>
                          <span className="admin-complaint-title">
                            {complaint.title}
                          </span>
                        </td>

                        <td>
                          {complaint.category}
                        </td>

                        <td>
                          {complaint.location}
                        </td>

                        <td>
                          {complaint.created_at
                            ? new Date(
                                complaint.created_at
                              ).toLocaleDateString(
                                "en-IN"
                              )
                            : "—"}
                        </td>

                        <td>
                          <select
                            className="admin-status-select"
                            value={
                              complaint.status
                            }
                            disabled={
                              updatingId ===
                              complaint.complaint_id
                            }
                            onChange={(event) =>
                              void changeStatus(
                                complaint.complaint_id,
                                event.target.value
                              )
                            }
                          >
                            {STATUSES.map(
                              (status) => (
                                <option
                                  key={status}
                                  value={status}
                                >
                                  {status}
                                </option>
                              )
                            )}
                          </select>

                          {updatingId ===
                            complaint.complaint_id && (
                            <span className="admin-updating-text">
                              Updating...
                            </span>
                          )}
                        </td>
                        <td>
  <button
    type="button"
    onClick={() => {
      setSelectedComplaint(complaint);
      setProofDescription("");
      setProofPhoto(null);
      setError("");
      setMessage("");
    }}
    disabled={complaint.status === "Rejected"}
  >
    Submit Resolution Proof
  </button>
</td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* RESOLUTION PROOF FORM */}

        {selectedComplaint && (
          <div className="admin-table-card">
            <div className="admin-table-heading">
              <h3>Submit Resolution Proof</h3>
              <p>
                Complaint ID: {selectedComplaint.complaint_id}
              </p>
            </div>

            <form
              onSubmit={submitResolutionProof}
              className="resolution-proof-form"
            >
              <div>
                <label htmlFor="proof-description">
                  Work completed
                </label>

                <textarea
                  id="proof-description"
                  value={proofDescription}
                  onChange={(event) =>
                    setProofDescription(event.target.value)
                  }
                  placeholder="Describe the work completed by the department..."
                  required
                  rows={4}
                />
              </div>

              <div>
                <label htmlFor="proof-photo">
                  Upload completion photograph
                </label>

                <input
                  id="proof-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) =>
                    setProofPhoto(
                      event.target.files?.[0] ?? null
                    )
                  }
                  required
                />

                <small>
                  Accepted formats: JPG, PNG or WEBP. Maximum size: 5 MB.
                </small>
              </div>

              {proofPhoto && (
                <p>
                  Selected photograph: {proofPhoto.name}
                </p>
              )}

              <div>
                <button
                  type="submit"
                  disabled={proofUploading}
                >
                  {proofUploading
                    ? "Submitting proof..."
                    : "Submit Proof and Mark Resolved"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedComplaint(null);
                    setProofDescription("");
                    setProofPhoto(null);
                  }}
                  disabled={proofUploading}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

{/* CITIZEN FEEDBACK DASHBOARD */}

<section className="admin-feedback-section">
  <div className="admin-feedback-heading">
    <div>
      <p className="admin-eyebrow">CITIZEN ACCOUNTABILITY</p>
      <h3>Citizen Feedback & Resolution Verification</h3>
      <p>
        Review citizen confirmations, satisfaction ratings,
        and requests for further inspection.
      </p>
    </div>

    <button
      type="button"
      onClick={() => void loadCitizenFeedback()}
      disabled={feedbackLoading}
    >
      {feedbackLoading ? "Loading..." : "Refresh Feedback"}
    </button>
  </div>

  {feedbackError && (
    <div className="admin-error-message">
      {feedbackError}
    </div>
  )}

  <div className="admin-feedback-summary">
    <div>
      <span>Total Feedback</span>
      <strong>{citizenFeedback.length}</strong>
    </div>

    <div>
      <span>Citizen Verified</span>
      <strong>
        {citizenFeedback.filter(
          (item) => item.decision === "verified"
        ).length}
      </strong>
    </div>

    <div>
      <span>Reinspection Requests</span>
      <strong>
        {citizenFeedback.filter(
          (item) =>
            item.decision === "reinspection_requested"
        ).length}
      </strong>
    </div>
  </div>

  {feedbackLoading && citizenFeedback.length === 0 ? (
    <div className="admin-empty-state">
      Loading citizen feedback...
    </div>
  ) : citizenFeedback.length === 0 ? (
    <div className="admin-empty-state">
      No citizen feedback has been submitted yet.
    </div>
  ) : (
    <div className="admin-feedback-grid">

      {/* VERIFIED RESOLUTIONS */}

      
{/* VERIFIED RESOLUTIONS */}

<div className="admin-feedback-column">
  <h4>Citizen Verified Resolutions</h4>

  {citizenFeedback.filter(
    (item) => item.decision === "verified"
  ).length === 0 ? (
    <p>No verified resolutions yet.</p>
  ) : (
    citizenFeedback
      .filter((item) => item.decision === "verified")
      .map((item) => (
        <article
          className="admin-feedback-card"
          key={item.complaint_id}
        >
          <div className="admin-feedback-card-top">
            <strong>{item.complaint_id}</strong>
            <span>Citizen Verified</span>
          </div>

          <h5>{item.title}</h5>

          <p>{item.location}</p>

          <p>
            <strong>Department:</strong>{" "}
            {item.department || "Not assigned"}
          </p>

          <div className="admin-feedback-rating">
            {"★".repeat(item.rating || 0)}
            {"☆".repeat(5 - (item.rating || 0))}
            <small>
              {item.rating
                ? `${item.rating}/5`
                : "No rating provided"}
            </small>
          </div>

          <div className="admin-feedback-reason">
            <strong>Citizen's review</strong>
            <p>
              {item.review || "No written review provided."}
            </p>
          </div>

          <small>
            Submitted:{" "}
            {new Date(item.created_at).toLocaleString("en-IN")}
          </small>

          <div className="admin-feedback-verified">
            <strong>
              ✓ Resolution verified by citizen
            </strong>
            <p>
              The citizen has confirmed that the reported issue
              has been resolved.
            </p>
          </div>
        </article>
      ))
  )}
</div>


      {/* REINSPECTION REQUESTS */}

      <div className="admin-feedback-column">
        <h4>Reinspection Requests</h4>

        {citizenFeedback.filter(
          (item) =>
            item.decision === "reinspection_requested"
        ).length === 0 ? (
          <p>No reinspection requests yet.</p>
        ) : (
          citizenFeedback
            .filter(
              (item) =>
                item.decision === "reinspection_requested"
            )
            .map((item) => (
              <article
                className="admin-feedback-card reinspection"
                key={item.complaint_id}
              >
                <div className="admin-feedback-card-top">
                  <strong>{item.complaint_id}</strong>
                  <span>Reinspection Required</span>
                </div>

                <h5>{item.title}</h5>

                <p>{item.location}</p>

                <p>
                  <strong>Department:</strong>{" "}
                  {item.department || "Not assigned"}
                </p>

                <div className="admin-feedback-reason">
                  <strong>Citizen's explanation</strong>
                  <p>{item.reason || "No reason provided."}</p>
                </div>

                <small>
                  Submitted:{" "}
                  {new Date(item.created_at).toLocaleString("en-IN")}
                </small>
              </article>
            ))
        )}
      </div>

    </div>
  )}
</section>

        {/* FUZZY DUPLICATE REVIEW */}

        <div className="admin-fuzzy-review-section">
          <FuzzyDuplicateReview />
        </div>
      </div>
    </section>
  );
}

export default Admin;

