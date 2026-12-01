
import { useEffect, useState } from "react";

type DataQualityData = {
  total_records: number;
  quality_score: number;
  missing_field_count: number;
  invalid_status_count: number;
  duplicate_record_count: number;
  missing_field_examples: {
    complaint_id: string | number;
    field: string;
  }[];
  invalid_status_examples: {
    complaint_id: string | number;
    status: string;
  }[];
  duplicate_examples: {
    complaint_ids: (string | number)[];
    duplicate_count: number;
  }[];
  error?: string;
};

const API = "/api";

export default function DataQuality() {
  const [data, setData] = useState<DataQualityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadData() {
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

      const response = await fetch(
        `${API}/data-quality/summary`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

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
          "You do not have permission to view this report."
        );
      }

      if (!response.ok) {
        const message = await response.text();

        throw new Error(
          message || "Could not load data quality report."
        );
      }

      const result: DataQualityData =
        await response.json();

      if (result.error) {
        throw new Error(result.error);
      }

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
    loadData();
  }, []);

  if (loading) {
    return (
      <div className="dq-page">
        Loading data quality report...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="dq-page">
        <h2>Data Quality</h2>
        <p className="dq-error">
          {error || "No data available."}
        </p>
        <button onClick={loadData}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="dq-page">
      <style>{`
        .dq-page {
          font-family: Arial, sans-serif;
          padding: 24px;
          color: #172033;
        }

        .dq-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 22px;
        }

        .dq-header h2 {
          margin: 0;
          font-size: 28px;
        }

        .dq-page button {
          padding: 10px 16px;
          border: none;
          border-radius: 8px;
          background: #263b80;
          color: white;
          cursor: pointer;
        }

        .dq-page button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .dq-cards {
          display: grid;
          grid-template-columns: repeat(
            auto-fit,
            minmax(180px, 1fr)
          );
          gap: 16px;
          margin-bottom: 24px;
        }

        .dq-card {
          background: white;
          border: 1px solid #e4e8f0;
          border-radius: 12px;
          padding: 20px;
          box-shadow: 0 3px 12px rgba(0,0,0,0.04);
        }

        .dq-card span {
          display: block;
          color: #687386;
          font-size: 14px;
          margin-bottom: 10px;
        }

        .dq-card strong {
          font-size: 30px;
        }

        .dq-section {
          background: white;
          border: 1px solid #e4e8f0;
          border-radius: 12px;
          padding: 20px;
          margin-bottom: 20px;
          overflow-x: auto;
        }

        .dq-section h3 {
          margin-top: 0;
        }

        .dq-page table {
          width: 100%;
          border-collapse: collapse;
          min-width: 400px;
        }

        .dq-page th,
        .dq-page td {
          padding: 12px;
          border-bottom: 1px solid #edf0f5;
          text-align: left;
        }

        .dq-page th {
          background: #f7f8fb;
        }

        .dq-error {
          color: #b42318;
        }

        .dq-empty {
          color: #667085;
        }

        .dq-score {
          color: ${
            data.quality_score >= 90
              ? "#16803c"
              : data.quality_score >= 70
              ? "#b7791f"
              : "#b42318"
          };
        }
      `}</style>

      <div className="dq-header">
        <div>
          <h2>Data Quality</h2>
          <p>
            Review missing data, invalid statuses and
            possible duplicates.
          </p>
        </div>

        <button onClick={loadData}>
          Refresh Report
        </button>
      </div>

      <div className="dq-cards">
        <div className="dq-card">
          <span>Quality Score</span>
          <strong className="dq-score">
            {data.quality_score}%
          </strong>
        </div>

        <div className="dq-card">
          <span>Total Records</span>
          <strong>{data.total_records}</strong>
        </div>

        <div className="dq-card">
          <span>Missing Fields</span>
          <strong>{data.missing_field_count}</strong>
        </div>

        <div className="dq-card">
          <span>Invalid Statuses</span>
          <strong>{data.invalid_status_count}</strong>
        </div>

        <div className="dq-card">
          <span>Possible Duplicate Records</span>
          <strong>{data.duplicate_record_count}</strong>
        </div>
      </div>

      <div className="dq-section">
        <h3>Missing Fields</h3>

        {data.missing_field_examples.length === 0 ? (
          <p className="dq-empty">
            No missing fields detected.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Complaint ID</th>
                <th>Missing Field</th>
              </tr>
            </thead>
            <tbody>
              {data.missing_field_examples.map(
                (item, index) => (
                  <tr
                    key={`${item.complaint_id}-${item.field}-${index}`}
                  >
                    <td>{item.complaint_id}</td>
                    <td>{item.field}</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        )}
      </div>

      <div className="dq-section">
        <h3>Invalid Statuses</h3>

        {data.invalid_status_examples.length === 0 ? (
          <p className="dq-empty">
            No invalid statuses detected.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Complaint ID</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.invalid_status_examples.map(
                (item, index) => (
                  <tr
                    key={`${item.complaint_id}-${index}`}
                  >
                    <td>{item.complaint_id}</td>
                    <td>{item.status}</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        )}
      </div>

      <div className="dq-section">
        <h3>Potential Duplicates</h3>

        {data.duplicate_examples.length === 0 ? (
          <p className="dq-empty">
            No potential duplicates detected.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Complaint IDs</th>
                <th>Records in Group</th>
              </tr>
            </thead>
            <tbody>
              {data.duplicate_examples.map(
                (item, index) => (
                  <tr key={index}>
                    <td>
                      {item.complaint_ids.join(", ")}
                    </td>
                    <td>{item.duplicate_count}</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
