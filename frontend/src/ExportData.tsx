
import { useState } from "react";
import "./ExportData.css";

const API = "/api";

const STATUSES = [
  "All",
  "Submitted",
  "Under Review",
  "In Progress",
  "Resolved",
  "Rejected",
];

export default function ExportData() {
  const [status, setStatus] = useState("All");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function downloadCSV() {
    try {
      setLoading(true);
      setError("");

      const token = sessionStorage.getItem(
        "civicpulse_admin_token"
      );

      if (!token) {
        throw new Error(
          "Admin session not found. Please log in again."
        );
      }

      let url = `${API}/export/complaints.csv`;

      if (status !== "All") {
        url += `?status=${encodeURIComponent(status)}`;
      }

      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.status === 401) {
        sessionStorage.removeItem(
          "civicpulse_admin_token"
        );

        throw new Error(
          "Your Admin session expired. Please log in again."
        );
      }

      if (response.status === 403) {
        throw new Error(
          "You do not have permission to export this data."
        );
      }

      if (!response.ok) {
        const message = await response.text();

        throw new Error(
          message || "CSV export failed."
        );
      }

      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = "civicpulse_complaints.csv";

      document.body.appendChild(link);
      link.click();
      link.remove();

      URL.revokeObjectURL(downloadUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to download CSV."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="export-panel">
      <div className="export-info">
        <p className="export-eyebrow">
          DATA MANAGEMENT
        </p>

        <h2>Export Complaint Data</h2>

        <p>
          Download complaint records for Excel,
          Power BI, or further analysis.
        </p>
      </div>

      <div className="export-controls">
        <label htmlFor="export-status">
          Complaint status
        </label>

        <select
          id="export-status"
          value={status}
          onChange={(event) =>
            setStatus(event.target.value)
          }
        >
          {STATUSES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>

        <button
          onClick={downloadCSV}
          disabled={loading}
        >
          {loading ? "Preparing CSV..." : "Download CSV"}
        </button>

        {error && (
          <p className="export-error">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
