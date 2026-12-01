
import AdminGate from "./AdminGate";
import ExportData from "./ExportData";
import FuzzyReview from "./FuzzyReview";
import DataQuality from "./DataQuality";
import AnalyticsTrends from "./AnalyticsTrends";
import Analytics from "./Analytics";
import Admin from "./Admin";
import { FormEvent, ChangeEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import Tracking from "./Tracking";
import "./App.css";

const API_BASE = "/api";

type Tab = "report" | "dashboard" | "guidelines";

const categories = [
  { name: "Potholes or damaged roads", department: "Roads & Transportation" },
  { name: "Damaged footpaths", department: "Roads & Transportation" },
  { name: "Traffic signal malfunction", department: "Roads & Transportation" },
  { name: "Missing or damaged road signs", department: "Roads & Transportation" },
  { name: "Illegal parking or road obstruction", department: "Roads & Transportation" },

  { name: "Garbage not collected", department: "Waste & Sanitation" },
  { name: "Overflowing public dustbins", department: "Waste & Sanitation" },
  { name: "Illegal dumping of waste", department: "Waste & Sanitation" },
  { name: "Public toilet maintenance", department: "Waste & Sanitation" },
  { name: "Drain or sewage blockage", department: "Waste & Sanitation" },

  { name: "Streetlight not working", department: "Public Infrastructure" },
  { name: "Damaged public benches or shelters", department: "Public Infrastructure" },
  { name: "Damaged public park equipment", department: "Public Infrastructure" },
  { name: "Damaged public property", department: "Public Infrastructure" },

  { name: "Water leakage", department: "Water & Environment" },
  { name: "Irregular water supply", department: "Water & Environment" },
  { name: "Waterlogging or flooding", department: "Water & Environment" },
  { name: "Air pollution or excessive dust", department: "Water & Environment" },

  { name: "Fallen tree or dangerous branches", department: "Public Safety" },
  { name: "Open manhole or uncovered drain", department: "Public Safety" },
  { name: "Stray animal nuisance", department: "Public Safety" },
  { name: "Construction debris blocking public space", department: "Public Safety" },

  { name: "Park or garden maintenance", department: "Civic Services" },
  { name: "Public drainage or stormwater issue", department: "Civic Services" },
  { name: "Other civic issue", department: "Civic Services" },
];

type SubmittedComplaint = {
  complaint_id: string;
  status: string;
  message: string;
};

function App() {
    const { t, i18n } = useTranslation();

  function changeLanguage(language: string) {
    i18n.changeLanguage(language);
    localStorage.setItem("civicpulse_language", language);
  }
  const [activeTab, setActiveTab] = useState<Tab>("report");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<SubmittedComplaint | null>(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [location, setLocation] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsMessage, setGpsMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setSuccess(null);
    setLoading(true);

    const form = event.currentTarget;
    const formData = new FormData(form);

    try {
      const response = await fetch(`${API_BASE}/complaints`, {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Unable to submit complaint."
        );
      }

      setSuccess(data);

      form.reset();
      setPhotoPreview("");
      setLocation("");
      setLatitude("");
      setLongitude("");
      setGpsMessage("");
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} Make sure the backend is running.`
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    setError("");

    if (!file) {
      setPhotoPreview("");
      return;
    }

    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      event.target.value = "";
      setPhotoPreview("");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("Photo size must be less than 5 MB.");
      event.target.value = "";
      setPhotoPreview("");
      return;
    }

    setPhotoPreview(URL.createObjectURL(file));
  }

  function detectLocation() {
    setError("");
    setGpsMessage("");

    if (!navigator.geolocation) {
      setGpsMessage("GPS is not supported by this browser. Enter your location manually.");
      return;
    }

    setGpsLoading(true);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude.toFixed(6);
        const lng = position.coords.longitude.toFixed(6);

        setLatitude(lat);
        setLongitude(lng);
        setLocation(`GPS location: ${lat}, ${lng}`);
        setGpsMessage("Location detected successfully. You can edit the location field if needed.");
        setGpsLoading(false);
      },
      (gpsError) => {
        let message = "Unable to detect your location. Please enter it manually.";

        if (gpsError.code === gpsError.PERMISSION_DENIED) {
          message = "Location permission was denied. You can still enter your location manually.";
        } else if (gpsError.code === gpsError.TIMEOUT) {
          message = "Location request timed out. Please try again or enter it manually.";
        }

        setGpsMessage(message);
        setGpsLoading(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 30000,
      }
    );
  }

  return (
    <main className="page">
      {/* Top navigation */}
      <nav className="topbar">
        <a
          className="brand"
          href="#report"
          onClick={() => setActiveTab("report")}
        >
          <span className="brand-mark">C</span>
          <span>CivicPulse</span>
        </a>

        <div className="nav-right">
  <span className="nav-label">{t("nav.portal")}</span>

  <select
    className="language-selector"
    value={i18n.language}
    onChange={(event) => changeLanguage(event.target.value)}
    aria-label={t("language.label")}
  >
    <option value="en">English</option>
    <option value="hi">हिन्दी</option>
    <option value="mr">मराठी</option>
  </select>
</div>
      </nav>

      {/* Main tab navigation */}
      <div className="main-tabs" role="tablist" aria-label="CivicPulse sections">
        <button
          type="button"
          className={`main-tab ${activeTab === "report" ? "active" : ""}`}
          role="tab"
          aria-selected={activeTab === "report"}
          onClick={() => setActiveTab("report")}
        >
          <span>01</span>
          Report
        </button>

        <button
          type="button"
          className={`main-tab ${activeTab === "dashboard" ? "active" : ""}`}
          role="tab"
          aria-selected={activeTab === "dashboard"}
          onClick={() => setActiveTab("dashboard")}
        >
          <span>02</span>
          Dashboard
        </button>

        <button
          type="button"
          className={`main-tab ${activeTab === "guidelines" ? "active" : ""}`}
          role="tab"
          aria-selected={activeTab === "guidelines"}
          onClick={() => setActiveTab("guidelines")}
        >
          <span>03</span>
          Guidelines
        </button>
      </div>

      {/* REPORT TAB */}
      {activeTab === "report" && (
        <>
          <section className="hero">
            <div className="eyebrow">
              <span className="dot" />
              YOUR CITY. YOUR VOICE.
            </div>

            <h1>
              Make your city
              <br />
              <em>better, together.</em>
            </h1>

            <p className="hero-copy">
              Report a civic issue in your neighbourhood. Your complaint
              helps make public services more responsive and your
              community more livable.
            </p>
          </section>

          <section className="form-section">
            <div className="section-heading">
              <div>
                <p className="section-kicker">RAISE A CONCERN</p>
                <h2>Submit a complaint</h2>
              </div>

              <span className="step-pill">01 / REPORT</span>
            </div>

            {success && (
              <div className="notice success" role="status">
                <strong>Complaint submitted successfully.</strong>
                <p>
                  Your tracking ID is <b>{success.complaint_id}</b>.
                  Save it to track your complaint.
                </p>
              </div>
            )}

            {error && (
              <div className="notice error" role="alert">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="complaint-form">
              {/* Title */}
              <div className="field">
                <label htmlFor="title">
                  Complaint title <span>*</span>
                </label>

                <input
                  id="title"
                  name="title"
                  required
                  maxLength={120}
                  placeholder="e.g. Large pothole on main road"
                />
              </div>

              {/* Category */}
              <div className="field">
                <label htmlFor="category">
                  Civic problem category <span>*</span>
                </label>

                <select
                  id="category"
                  name="category"
                  required
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select a civic problem
                  </option>

                  {categories.map((category) => (
                    <option key={category.name} value={category.name}>
                      {category.name} — {category.department}
                    </option>
                  ))}
                </select>

                <small className="field-help">
                  Choose the category that best describes your issue.
                </small>
              </div>

              {/* Description */}
              <div className="field">
                <label htmlFor="description">
                  Describe the issue <span>*</span>
                </label>

                <textarea
                  id="description"
                  name="description"
                  required
                  rows={5}
                  maxLength={2000}
                  placeholder="Tell us what happened, when you noticed it, and how it affects the neighbourhood."
                />
              </div>

              {/* Location and GPS */}
              <div className="field">
                <label htmlFor="location">
                  Location / landmark <span>*</span>
                </label>

                <div className="location-row">
                  <input
                    id="location"
                    name="location"
                    required
                    value={location}
                    onChange={(event) => setLocation(event.target.value)}
                    placeholder="Street, area, landmark, or ward"
                  />

                  <button
                    type="button"
                    className="gps-button"
                    onClick={detectLocation}
                    disabled={gpsLoading}
                  >
                    {gpsLoading ? "Detecting..." : "◎ Use GPS"}
                  </button>
                </div>

                <input type="hidden" name="latitude" value={latitude} />
                <input type="hidden" name="longitude" value={longitude} />

                {gpsMessage && (
                  <small className="field-help">{gpsMessage}</small>
                )}
              </div>

              {/* Citizen details */}
              <div className="two-columns">
                <div className="field">
                  <label htmlFor="citizen_name">
                    Your name <span>*</span>
                  </label>

                  <input
                    id="citizen_name"
                    name="citizen_name"
                    required
                    placeholder="Full name"
                  />
                </div>

                <div className="field">
                  <label htmlFor="citizen_email">
                    Email address <span>*</span>
                  </label>

                  <input
                    id="citizen_email"
                    name="citizen_email"
                    type="email"
                    required
                    placeholder="you@example.com"
                  />
                </div>
              </div>

              {/* Photo / camera */}
              <div className="field">
                <label htmlFor="photo">
                  Capture evidence <small>(optional, max 5 MB)</small>
                </label>

                <label className="upload-box" htmlFor="photo">
                  <input
                    id="photo"
                    name="photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={handlePhotoChange}
                  />

                  {photoPreview ? (
                    <img
                      className="photo-preview"
                      src={photoPreview}
                      alt="Selected complaint preview"
                    />
                  ) : (
                    <>
                      <span className="upload-icon">＋</span>
                      <span>
                        <b>Take a photo or choose an image</b>
                        <small>JPG, PNG or WEBP · Maximum 5 MB</small>
                      </span>
                    </>
                  )}
                </label>

                <small className="field-help">
                  On supported mobile devices, this may open the rear camera.
                </small>
              </div>

              {/* Submit */}
              <div className="form-footer">
                <p>
                  <span>*</span> Required fields
                </p>

                <button type="submit" disabled={loading}>
                  {loading ? "Submitting..." : "Submit complaint"}
                  <span>↗</span>
                </button>
              </div>
            </form>
          </section>

          {/* Complaint tracking */}
          <section className="tracking-section">
            <Tracking />
          </section>
        </>
      )}

      {/* DASHBOARD TAB */}
      {activeTab === "dashboard" && (
        <section className="dashboard-tab">
          <div className="hero dashboard-hero">
            <div className="eyebrow">
  <span className="dot" />
  {t("dashboard.eyebrow")}
</div>

<h1>
  {t("dashboard.title")}
  <br />
  <em>{t("dashboard.highlight")}</em>
</h1>

<p className="hero-copy">
  {t("dashboard.description")}
</p>
          </div>

          <AdminGate>
            <Analytics />
            <AnalyticsTrends />
            <DataQuality />
            <FuzzyReview />
            <ExportData />
            <Admin />
          </AdminGate>
        </section>
      )}

      {/* GUIDELINES TAB */}
      {activeTab === "guidelines" && (
        <section className="guidelines-page">
          <div className="hero">
            <div className="eyebrow">
              <span className="dot" />
              CIVICPULSE GUIDE
            </div>

            <h1>
              A better city
              <br />
              <em>starts with a report.</em>
            </h1>

            <p className="hero-copy">
              Learn how to report civic issues, track complaints,
              and understand the information displayed by CivicPulse.
            </p>
          </div>

          <div className="guidelines-content">
            <section className="guide-card">
              <p className="section-kicker">FOR CITIZENS</p>
              <h2>How to report an issue</h2>

              <ol className="guide-steps">
                <li>
                  <strong>Select a civic problem</strong>
                  <p>
                    Choose the category that best matches the issue,
                    such as road damage, waste collection, or water leakage.
                  </p>
                </li>

                <li>
                  <strong>Add the location</strong>
                  <p>
                    Use GPS to detect your location or enter the
                    street, locality, landmark, or ward manually.
                  </p>
                </li>

                <li>
                  <strong>Capture evidence</strong>
                  <p>
                    Add a clear photograph when possible. Avoid
                    including unnecessary personal information.
                  </p>
                </li>

                <li>
                  <strong>Describe the problem</strong>
                  <p>
                    Explain what happened and how it affects
                    people in the neighbourhood.
                  </p>
                </li>

                <li>
                  <strong>Submit and track</strong>
                  <p>
                    Save the complaint ID shown after submission.
                    Use it in the tracking section to check updates.
                  </p>
                </li>
              </ol>
            </section>

            <section className="guide-card">
              <p className="section-kicker">DASHBOARD GUIDE</p>
              <h2>What does the dashboard show?</h2>

              <div className="guide-metric">
                <strong>Total complaints</strong>
                <p>
                  The number of complaints registered in the system
                  for the selected date range.
                </p>
              </div>

              <div className="guide-metric">
                <strong>Resolution rate</strong>
                <p>
                  The percentage of complaints marked as resolved
                  out of the total complaints counted.
                </p>
              </div>

              <div className="guide-metric">
                <strong>Average resolution time</strong>
                <p>
                  The average time between complaint submission
                  and resolution, calculated from resolved records.
                </p>
              </div>

              <div className="guide-metric">
                <strong>Department performance</strong>
                <p>
                  A comparison of departments using complaint
                  volume, resolution time, and resolution rate.
                </p>
              </div>

              <div className="guide-metric">
                <strong>Complaint trends</strong>
                <p>
                  Shows how the number of complaints changes
                  over days, weeks, or months.
                </p>
              </div>

              <div className="guide-metric">
                <strong>Data quality</strong>
                <p>
                  Highlights missing or invalid information and
                  possible duplicate complaint records.
                </p>
              </div>
            </section>

            <section className="guide-card">
              <p className="section-kicker">REPORTING GUIDELINES</p>
              <h2>Help us keep reports useful</h2>

              <ul className="guide-list">
                <li>Report genuine civic issues.</li>
                <li>Provide accurate location details.</li>
                <li>Use clear and respectful descriptions.</li>
                <li>Avoid submitting the same issue repeatedly.</li>
                <li>Upload relevant evidence when available.</li>
                <li>Keep your complaint ID for tracking.</li>
              </ul>
            </section>

            <section className="guide-card">
              <p className="section-kicker">IMPORTANT TO KNOW</p>
              <h2>Frequently asked questions</h2>

              <div className="guide-metric">
                <strong>Does CivicPulse directly repair civic problems?</strong>
                <p>
                  CivicPulse records and organizes complaints.
                  The responsible authority or administrator must
                  review and update the complaint.
                </p>
              </div>

              <div className="guide-metric">
                <strong>Does the dashboard show official city data?</strong>
                <p>
                  The dashboard displays data recorded in this
                  CivicPulse application. It is not automatically
                  connected to official municipal systems.
                </p>
              </div>

              <div className="guide-metric">
                <strong>Who can access the admin dashboard?</strong>
                <p>
                  The dashboard and administrative tools require
                  an authorized administrator login.
                </p>
              </div>

              <div className="guide-metric">
                <strong>Can I report without GPS?</strong>
                <p>
                  Yes. GPS is optional. You can enter the location
                  manually if you do not grant location permission.
                </p>
              </div>
            </section>
          </div>
        </section>
      )}

      {/* Footer */}
      <footer>
        <span>© 2026 CivicPulse</span>
        <span>Small reports. Meaningful change.</span>
      </footer>
    </main>
  );
}

export default App;


