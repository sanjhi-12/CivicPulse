
import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "./adminApi";
import "./FuzzyDuplicateReview.css";

type Candidate = {
  id: number;
  complaint_id_a: string;
  complaint_id_b: string;
  category: string | null;
  location: string | null;
  sequence_similarity: number;
  token_similarity: number;
  confidence: string;
  detected_at: string;
  review_status: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
};

type Complaint = {
  complaint_id?: string | number;
  source_complaint_id?: string | number;
  id?: string | number;
  title?: string;
  description?: string;
  category?: string;
  location?: string;
  status?: string;
};

type FuzzyReport = {
  total_candidate_pairs: number;
  confidence_counts: Record<string, number>;
  review_counts: Record<string, number>;
  candidates: Candidate[];
};

const emptyReport: FuzzyReport = {
  total_candidate_pairs: 0,
  confidence_counts: {},
  review_counts: {},
  candidates: [],
};

function getComplaintId(complaint: Complaint): string {
  return String(
    complaint.complaint_id ??
      complaint.source_complaint_id ??
      complaint.id ??
      ""
  );
}

function getSimilarity(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export default function FuzzyDuplicateReview() {
  const [report, setReport] = useState<FuzzyReport>(emptyReport);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [filter, setFilter] = useState("Pending");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadData() {
    setLoading(true);
    setError("");

    try {
      const [reportResponse, complaintsResponse] = await Promise.all([
        adminFetch("/etl/fuzzy/report"),
        adminFetch("/complaints"),
      ]);

      if (!reportResponse.ok) {
        throw new Error("Could not load fuzzy duplicate report.");
      }

      if (!complaintsResponse.ok) {
        throw new Error("Could not load complaint details.");
      }

      const reportData = await reportResponse.json();
      const complaintsData = await complaintsResponse.json();

      setReport({
        total_candidate_pairs:
          reportData.total_candidate_pairs ?? 0,
        confidence_counts:
          reportData.confidence_counts ?? {},
        review_counts:
          reportData.review_counts ?? {},
        candidates:
          reportData.candidates ?? [],
      });

      const complaintList = Array.isArray(complaintsData)
        ? complaintsData
        : complaintsData.complaints ??
          complaintsData.items ??
          [];

      setComplaints(complaintList);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while loading the report."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  const complaintMap = useMemo(() => {
    const map = new Map<string, Complaint>();

    complaints.forEach((complaint) => {
      const id = getComplaintId(complaint);

      if (id) {
        map.set(id, complaint);
      }
    });

    return map;
  }, [complaints]);

  const filteredCandidates = useMemo(() => {
    if (filter === "All") {
      return report.candidates;
    }

    return report.candidates.filter(
      (candidate) => candidate.review_status === filter
    );
  }, [report.candidates, filter]);

  async function runDetection() {
    setRunning(true);
    setError("");
    setMessage("");

    try {
      const response = await adminFetch("/etl/fuzzy/run", {
        method: "POST",
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.detail ?? "Fuzzy detection could not be completed."
        );
      }

      setMessage(
        `Detection completed. ${data.candidate_pairs_found ?? 0} candidate pairs found.`
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not run fuzzy detection."
      );
    } finally {
      setRunning(false);
    }
  }

  async function saveReview(
    candidateId: number,
    reviewStatus: "Confirmed Duplicate" | "Not Duplicate"
  ) {
    setSavingId(candidateId);
    setError("");
    setMessage("");

    try {
      const response = await adminFetch(
        `/etl/fuzzy/review/${candidateId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            review_status: reviewStatus,
          }),
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.detail ?? "Could not save the review decision."
        );
      }

      setMessage("Review decision saved.");
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save review decision."
      );
    } finally {
      setSavingId(null);
    }
  }

  function renderComplaint(
    complaintId: string,
    candidateCategory: string | null,
    candidateLocation: string | null
  ) {
    const complaint = complaintMap.get(complaintId);

    return (
      <div className="fuzzy-complaint">
        <div className="fuzzy-complaint-id">
          Complaint #{complaintId}
        </div>

        <h4>
          {complaint?.title ||
            complaint?.category ||
            "Complaint details unavailable"}
        </h4>

        <p>
          {complaint?.description ||
            "No complaint description available."}
        </p>

        <div className="fuzzy-complaint-meta">
          <span>
            {complaint?.category || candidateCategory || "Uncategorized"}
          </span>
          <span>
            {complaint?.location || candidateLocation || "Location unavailable"}
          </span>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <section className="fuzzy-review-page">
        <p>Loading fuzzy duplicate review...</p>
      </section>
    );
  }

  return (
    <section className="fuzzy-review-page">
      <div className="fuzzy-review-header">
        <div>
          <h2>Fuzzy Duplicate Review</h2>
          <p>
            Review similar complaints identified by the ETL system.
            Complaints are not automatically merged or deleted.
          </p>
        </div>

        <button
          className="fuzzy-run-button"
          onClick={runDetection}
          disabled={running}
        >
          {running ? "Running detection..." : "Run Detection"}
        </button>
      </div>

      {error && (
        <div className="fuzzy-alert fuzzy-alert-error">
          {error}
        </div>
      )}

      {message && (
        <div className="fuzzy-alert fuzzy-alert-success">
          {message}
        </div>
      )}

      <div className="fuzzy-summary-cards">
        <div className="fuzzy-summary-card">
          <span>Total Pairs</span>
          <strong>{report.total_candidate_pairs}</strong>
        </div>

        <div className="fuzzy-summary-card">
          <span>Pending Review</span>
          <strong>{report.review_counts.Pending ?? 0}</strong>
        </div>

        <div className="fuzzy-summary-card">
          <span>Confirmed Duplicates</span>
          <strong>
            {report.review_counts["Confirmed Duplicate"] ?? 0}
          </strong>
        </div>

        <div className="fuzzy-summary-card">
          <span>Not Duplicates</span>
          <strong>
            {report.review_counts["Not Duplicate"] ?? 0}
          </strong>
        </div>
      </div>

      <div className="fuzzy-filter-bar">
        <label htmlFor="fuzzy-review-filter">
          Review status
        </label>

        <select
          id="fuzzy-review-filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="Pending">Pending</option>
          <option value="Confirmed Duplicate">
            Confirmed Duplicate
          </option>
          <option value="Not Duplicate">Not Duplicate</option>
          <option value="All">All Candidates</option>
        </select>

        <button
          className="fuzzy-refresh-button"
          onClick={() => void loadData()}
        >
          Refresh
        </button>
      </div>

      {filteredCandidates.length === 0 ? (
        <div className="fuzzy-empty-state">
          <h3>No candidate pairs found</h3>
          <p>
            Run detection or select another review status.
          </p>
        </div>
      ) : (
        <div className="fuzzy-candidate-list">
          {filteredCandidates.map((candidate) => (
            <article
              className="fuzzy-candidate-card"
              key={candidate.id}
            >
              <div className="fuzzy-candidate-top">
                <div>
                  <strong>
                    Candidate Pair #{candidate.id}
                  </strong>
                  <span className={`fuzzy-confidence ${candidate.confidence.toLowerCase()}`}>
                    {candidate.confidence} confidence
                  </span>
                </div>

                <span
                  className={`fuzzy-review-status ${
                    candidate.review_status === "Pending"
                      ? "pending"
                      : candidate.review_status === "Confirmed Duplicate"
                      ? "confirmed"
                      : "not-duplicate"
                  }`}
                >
                  {candidate.review_status}
                </span>
              </div>

              <div className="fuzzy-similarity-grid">
                <div>
                  <span>Text similarity</span>
                  <strong>
                    {getSimilarity(candidate.sequence_similarity)}
                  </strong>
                </div>

                <div>
                  <span>Token similarity</span>
                  <strong>
                    {getSimilarity(candidate.token_similarity)}
                  </strong>
                </div>
              </div>

              <div className="fuzzy-complaint-comparison">
                {renderComplaint(
                  candidate.complaint_id_a,
                  candidate.category,
                  candidate.location
                )}

                <div className="fuzzy-vs">VS</div>

                {renderComplaint(
                  candidate.complaint_id_b,
                  candidate.category,
                  candidate.location
                )}
              </div>

              {candidate.review_status === "Pending" && (
                <div className="fuzzy-review-actions">
                  <button
                    className="fuzzy-confirm-button"
                    disabled={savingId === candidate.id}
                    onClick={() =>
                      saveReview(
                        candidate.id,
                        "Confirmed Duplicate"
                      )
                    }
                  >
                    {savingId === candidate.id
                      ? "Saving..."
                      : "Confirm Duplicate"}
                  </button>

                  <button
                    className="fuzzy-reject-button"
                    disabled={savingId === candidate.id}
                    onClick={() =>
                      saveReview(
                        candidate.id,
                        "Not Duplicate"
                      )
                    }
                  >
                    Mark Not Duplicate
                  </button>
                </div>
              )}

              {candidate.reviewed_at && (
                <div className="fuzzy-reviewed-info">
                  Reviewed {new Date(candidate.reviewed_at).toLocaleString()}
                  {candidate.reviewed_by
                    ? ` by ${candidate.reviewed_by}`
                    : ""}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
