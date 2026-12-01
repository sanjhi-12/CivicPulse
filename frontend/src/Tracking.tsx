import { FormEvent, useState } from "react";
import "./Tracking.css";

const API_BASE = "http://127.0.0.1:8000";

type Complaint = {
  complaint_id: string;
  title: string;
  description?: string;
  category: string;
  location: string;
  status: string;
  created_at: string;
};
type ResolutionEvidence = {
  photo_path: string;
  description: string;
  uploaded_at: string;
  uploaded_by: string;
};

const stages = ["Submitted", "Under Review", "In Progress", "Resolved"];

function dateLabel(value?: string) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function Tracking() {
  const [id, setId] = useState("");
  const [complaint, setComplaint] = useState<Complaint | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resolutionEvidence, setResolutionEvidence] =
  useState<ResolutionEvidence[]>([]);
  const [feedbackEmail, setFeedbackEmail] = useState("");
const [feedbackDecision, setFeedbackDecision] = useState<
  "verified" | "reinspection_requested"
>("verified");

const [feedbackRating, setFeedbackRating] = useState(5);
const [feedbackReview, setFeedbackReview] = useState("");
const [reinspectionReason, setReinspectionReason] = useState("");

const [feedbackLoading, setFeedbackLoading] = useState(false);
const [feedbackMessage, setFeedbackMessage] = useState("");

  async function track(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
setComplaint(null);
setResolutionEvidence([]);
    const complaintId = id.trim().toUpperCase();
    if (!complaintId) {
      setError("Enter your complaint tracking ID.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(
        `${API_BASE}/api/complaints/${encodeURIComponent(complaintId)}`
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Complaint not found.");
      setComplaint(data);

// Fetch department-submitted resolution evidence
try {
  const evidenceResponse = await fetch(
    `${API_BASE}/api/complaints/${encodeURIComponent(
      complaintId
    )}/resolution`
  );

  if (evidenceResponse.ok) {
    const evidenceData = await evidenceResponse.json();

    setResolutionEvidence(
      Array.isArray(evidenceData.evidence)
        ? evidenceData.evidence
        : []
    );
  }
} catch {
  console.error("Could not load resolution evidence.");
}
    } catch (e) {
      setError(e instanceof Error
        ? `${e.message} Check that the backend is running.`
        : "Unable to track complaint.");
    } finally {
      setLoading(false);
    }
  }

  async function submitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!complaint) return;

    setFeedbackLoading(true);
    setFeedbackMessage("");
    setError("");

    try {
      const response = await fetch(
        `${API_BASE}/api/complaints/${encodeURIComponent(
          complaint.complaint_id
        )}/feedback`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            citizen_email: feedbackEmail.trim(),
            decision: feedbackDecision,
            rating:
              feedbackDecision === "verified"
                ? feedbackRating
                : null,
            review:
              feedbackDecision === "verified"
                ? feedbackReview.trim()
                : null,
            reason:
              feedbackDecision === "reinspection_requested"
                ? reinspectionReason.trim()
                : null,
          }),
        }
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.detail || "Could not submit your feedback."
        );
      }

      setFeedbackMessage(result.message || "Feedback submitted successfully.");

      setFeedbackReview("");
      setReinspectionReason("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to submit feedback."
      );
    } finally {
      setFeedbackLoading(false);
    }
  }

  const status = complaint?.status || "Submitted";
  const current = stages.indexOf(status);

  return (
    <section className="tracking-card">
      <p className="tracking-kicker">CIVICPULSE / TRACKING</p>
      <h2>Track your complaint</h2>
      <p className="tracking-help">Enter the complaint ID you received after submitting your report.</p>

      <form className="tracking-form" onSubmit={track}>
        <input
          aria-label="Complaint tracking ID"
          value={id}
          onChange={(event) => setId(event.target.value)}
          placeholder="e.g. CP-A1B2C3D4"
          required
        />
        <button type="submit" disabled={loading}>
          {loading ? "Searching..." : "Track complaint"} →
        </button>
      </form>

      {error && <div className="tracking-error" role="alert">{error}</div>}

      {complaint && (
        <div className="tracking-details">
          <div className="tracking-result-head">
            <div>
              <small>COMPLAINT FOUND</small>
              <h3>{complaint.title}</h3>
            </div>
            <span className="tracking-status">{status}</span>
          </div>

          {status === "Resolved" && (
            <div className="tracking-resolution-notice">
              <h3>✓ Your complaint has been marked as resolved</h3>

              <p>
                The department has reported that work on your complaint
                is complete. Please review the evidence below and confirm
                whether the issue has actually been fixed.
              </p>

              {resolutionEvidence.length === 0 ? (
                <p>
                  Resolution proof has not been uploaded yet.
                </p>
              ) : (
                <div className="tracking-resolution-evidence">
                  <h4>Department Resolution Proof</h4>

                  {resolutionEvidence.map((evidence, index) => (
                    <div
                      className="tracking-evidence-item"
                      key={`${evidence.photo_path}-${index}`}
                    >
                      <img
                        src={`${API_BASE}${evidence.photo_path}`}
                        alt="Photograph submitted by the department as resolution proof"
                      />

                      <p>{evidence.description}</p>

                      <small>
                        Submitted on: {dateLabel(evidence.uploaded_at)}
                      </small>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}


          <div className="tracking-info">
            <div><small>Tracking ID</small><strong>{complaint.complaint_id}</strong></div>
            <div><small>Category</small><strong>{complaint.category}</strong></div>
            <div><small>Location</small><strong>{complaint.location}</strong></div>
            <div><small>Submitted</small><strong>{dateLabel(complaint.created_at)}</strong></div>
          </div>

          {complaint.description && (
            <div className="tracking-description">
              <small>Description</small>
              <p>{complaint.description}</p>
            </div>
          )}

          <div className="tracking-timeline">
            <small>STATUS TIMELINE</small>
            {stages.map((stage, index) => {
              const done = current >= index;
              const active = current === index;
              return (
                <div className={`tracking-stage ${done ? "done" : ""}`} key={stage}>
                  <span>{done ? "✓" : index + 1}</span>
                  <div>
                    <strong>{stage}</strong>
                    {active && <small>Current status</small>}
                  </div>

          {/* CITIZEN FEEDBACK */}

          {status === "Resolved" && (
            <div className="tracking-feedback">
              <h3>Was your issue actually resolved?</h3>

              <p>
                Your feedback helps CivicPulse measure the quality
                of public services and hold departments accountable.
              </p>

              <form onSubmit={submitFeedback}>
                <label htmlFor="feedback-email">
                  Registered email address
                </label>

                <input
                  id="feedback-email"
                  type="email"
                  value={feedbackEmail}
                  onChange={(event) =>
                    setFeedbackEmail(event.target.value)
                  }
                  placeholder="Enter the email used to submit this complaint"
                  required
                />

                <div className="tracking-feedback-options">
                  <label>
                    <input
                      type="radio"
                      name="feedbackDecision"
                      checked={feedbackDecision === "verified"}
                      onChange={() =>
                        setFeedbackDecision("verified")
                      }
                    />
                    Yes, the issue has been fixed
                  </label>

                  <label>
                    <input
                      type="radio"
                      name="feedbackDecision"
                      checked={
                        feedbackDecision === "reinspection_requested"
                      }
                      onChange={() =>
                        setFeedbackDecision("reinspection_requested")
                      }
                    />
                    No, the issue still exists
                  </label>
                </div>

                {feedbackDecision === "verified" ? (
                  <div className="tracking-review-fields">
                    <label htmlFor="feedback-rating">
                      Rate the resolution
                    </label>

                    <select
                      id="feedback-rating"
                      value={feedbackRating}
                      onChange={(event) =>
                        setFeedbackRating(Number(event.target.value))
                      }
                    >
                      <option value={5}>★★★★★ - Excellent</option>
                      <option value={4}>★★★★ - Good</option>
                      <option value={3}>★★★ - Average</option>
                      <option value={2}>★★ - Poor</option>
                      <option value={1}>★ - Very Poor</option>
                    </select>

                    <label htmlFor="feedback-review">
                      Your review (optional)
                    </label>

                    <textarea
                      id="feedback-review"
                      value={feedbackReview}
                      onChange={(event) =>
                        setFeedbackReview(event.target.value)
                      }
                      placeholder="Share your experience..."
                      rows={3}
                    />
                  </div>
                ) : (
                  <div className="tracking-review-fields">
                    <label htmlFor="reinspection-reason">
                      Explain why the issue is not resolved
                    </label>

                    <textarea
                      id="reinspection-reason"
                      value={reinspectionReason}
                      onChange={(event) =>
                        setReinspectionReason(event.target.value)
                      }
                      placeholder="Describe what is still wrong..."
                      required
                      rows={4}
                    />
                  </div>
                )}

                <button type="submit" disabled={feedbackLoading}>
                  {feedbackLoading
                    ? "Submitting..."
                    : feedbackDecision === "verified"
                      ? "Confirm Resolution & Submit Review"
                      : "Request Reinspection"}
                </button>
              </form>

              {feedbackMessage && (
                <div className="tracking-feedback-success" role="status">
                  {feedbackMessage}
                </div>
              )}
            </div>
          )}

                </div>
                
              );
            })}
            <p className="tracking-footnote">This displays the latest status currently recorded by CivicPulse.</p>
          </div>
        </div>
        
      )}
    </section>
  );
}
