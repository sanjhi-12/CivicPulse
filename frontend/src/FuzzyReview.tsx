
import "./FuzzyReview.css";
import { useEffect, useState } from "react";
import { adminFetch } from "./adminApi";

type Candidate = {
  complaint_id_a: string | number;
  complaint_id_b: string | number;
  category: string | null;
  location: string | null;
  sequence_similarity: number;
  token_similarity: number;
  confidence: string;

  description_a: string | null;
  status_a: string | null;
  created_at_a: string | null;

  description_b: string | null;
  status_b: string | null;
  created_at_b: string | null;

  review_decision: string;
  review_notes: string | null;
};

type Summary = {
  total_candidates: number;
  reviewed: number;
  pending: number;
  confirmed_duplicates: number;
  not_duplicates: number;
  needs_review: number;
};

export default function FuzzyReview() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filter, setFilter] = useState("Pending");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  function pairKey(item: Candidate) {
    return `${item.complaint_id_a}-${item.complaint_id_b}`;
  }

  async function loadData() {
    setLoading(true);
    setMessage("");

    try {
      const [candidateResponse, summaryResponse] =
        await Promise.all([
          adminFetch(
            `/etl/fuzzy-review/candidates?decision=${encodeURIComponent(filter)}`
          ),
          adminFetch("/etl/fuzzy-review/summary"),
        ]);

      if (!candidateResponse.ok) {
        const data = await candidateResponse.json().catch(() => ({}));
        throw new Error(
          data.detail || "Could not load fuzzy review candidates."
        );
      }

      if (!summaryResponse.ok) {
        const data = await summaryResponse.json().catch(() => ({}));
        throw new Error(
          data.detail || "Could not load fuzzy review summary."
        );
      }

      const candidateData = await candidateResponse.json();
      const summaryData = await summaryResponse.json();

      setCandidates(candidateData.candidates || []);
      setSummary(summaryData);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to connect to the backend."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [filter]);

  async function submitDecision(
    item: Candidate,
    decision: string
  ) {
    setMessage("");

    try {
      const response = await adminFetch(
        "/etl/fuzzy-review/decision",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            complaint_id_a: String(item.complaint_id_a),
            complaint_id_b: String(item.complaint_id_b),
            decision,
            reviewer_name: "Admin",
            notes: notes[pairKey(item)] || "",
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Could not save decision."
        );
      }

      setMessage(`Decision saved: ${decision}`);
      await loadData();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not save review decision."
      );
    }
  }

  const percent = (value: number) =>
    `${(value * 100).toFixed(1)}%`;

  return (
    <section className="fuzzy-review">
      <div className="fr-header">
        <div>
          <p className="fr-eyebrow">DATA QUALITY / REVIEW</p>
          <h2>Fuzzy Duplicate Review</h2>
          <p className="fr-subtitle">
            Compare similar complaints and verify whether
            they refer to the same issue.
          </p>
        </div>

        <button
          className="fr-refresh"
          onClick={loadData}
          disabled={loading}
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {summary && (
        <div className="fr-summary">
          <div className="fr-stat">
            <span>Total Candidates</span>
            <strong>{summary.total_candidates}</strong>
          </div>

          <div className="fr-stat">
            <span>Pending</span>
            <strong>{summary.pending}</strong>
          </div>

          <div className="fr-stat">
            <span>Confirmed Duplicates</span>
            <strong>{summary.confirmed_duplicates}</strong>
          </div>

          <div className="fr-stat">
            <span>Not Duplicates</span>
            <strong>{summary.not_duplicates}</strong>
          </div>
        </div>
      )}

      <div className="fr-toolbar">
        <label htmlFor="fr-filter">Review status</label>

        <select
          id="fr-filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="Pending">Pending</option>
          <option value="Duplicate">Confirmed Duplicate</option>
          <option value="Not Duplicate">Not Duplicate</option>
          <option value="Needs Review">Needs Review</option>
        </select>
      </div>

      {message && (
        <div className="fr-message">{message}</div>
      )}

      {loading ? (
        <p className="fr-empty">Loading candidates...</p>
      ) : candidates.length === 0 ? (
        <div className="fr-empty">
          <strong>No candidates found.</strong>
          <p>
            Run the ETL pipeline and fuzzy detection to
            generate candidate pairs.
          </p>
        </div>
      ) : (
        <div className="fr-list">
          {candidates.map((item) => (
            <article
              className="fr-card"
              key={pairKey(item)}
            >
              <div className="fr-card-top">
                <div>
                  <span className="fr-category">
                    {item.category || "Uncategorized"}
                  </span>

                  <h3>
                    Complaint #{item.complaint_id_a}{" "}
                    <span className="fr-vs">vs</span>{" "}
                    #{item.complaint_id_b}
                  </h3>
                </div>

                <span
                  className={`fr-confidence ${item.confidence.toLowerCase()}`}
                >
                  {item.confidence} confidence
                </span>
              </div>

              <div className="fr-comparison">
                <div className="fr-complaint">
                  <div className="fr-complaint-label">
                    Complaint A
                  </div>

                  <p>
                    {item.description_a ||
                      "No description available."}
                  </p>

                  <small>
                    Status: {item.status_a || "Unknown"}
                  </small>

                  <small>
                    Created: {item.created_at_a || "Unknown"}
                  </small>
                </div>

                <div className="fr-complaint">
                  <div className="fr-complaint-label">
                    Complaint B
                  </div>

                  <p>
                    {item.description_b ||
                      "No description available."}
                  </p>

                  <small>
                    Status: {item.status_b || "Unknown"}
                  </small>

                  <small>
                    Created: {item.created_at_b || "Unknown"}
                  </small>
                </div>
              </div>

              <div className="fr-similarity">
                <span>
                  Text similarity{" "}
                  <strong>
                    {percent(item.sequence_similarity)}
                  </strong>
                </span>

                <span>
                  Token similarity{" "}
                  <strong>
                    {percent(item.token_similarity)}
                  </strong>
                </span>
              </div>

              <div className="fr-location">
                <span>Location</span>
                <strong>
                  {item.location || "Not provided"}
                </strong>
              </div>

              <textarea
                value={notes[pairKey(item)] || ""}
                onChange={(event) =>
                  setNotes((previous) => ({
                    ...previous,
                    [pairKey(item)]: event.target.value,
                  }))
                }
                placeholder="Optional review notes..."
                rows={2}
              />

              <div className="fr-actions">
                <button
                  className="fr-button duplicate"
                  onClick={() =>
                    submitDecision(item, "Duplicate")
                  }
                >
                  Confirm Duplicate
                </button>

                <button
                  className="fr-button not-duplicate"
                  onClick={() =>
                    submitDecision(item, "Not Duplicate")
                  }
                >
                  Not a Duplicate
                </button>

                <button
                  className="fr-button review"
                  onClick={() =>
                    submitDecision(item, "Needs Review")
                  }
                >
                  Needs Review
                </button>
              </div>

              {item.review_decision !== "Pending" && (
                <div className="fr-reviewed">
                  Current decision: {item.review_decision}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}


