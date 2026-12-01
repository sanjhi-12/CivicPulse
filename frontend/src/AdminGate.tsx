
import { useEffect, useState, type ReactNode } from "react";
import "./AdminGate.css";

const API = "/api";

type Props = {
  children: ReactNode;
};

export default function AdminGate({ children }: Props) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    async function verifySession() {
      const token = sessionStorage.getItem(
        "civicpulse_admin_token"
      );

      if (!token) {
        setChecking(false);
        return;
      }

      try {
        const response = await fetch(`${API}/auth/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (response.ok) {
          setAuthenticated(true);
        } else {
          sessionStorage.removeItem(
            "civicpulse_admin_token"
          );
        }
      } catch {
        setError("Cannot connect to CivicPulse backend.");
      } finally {
        setChecking(false);
      }
    }

    verifySession();
  }, []);

  async function handleLogin(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username,
          password,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Login failed. Check your credentials."
        );
      }

      sessionStorage.setItem(
        "civicpulse_admin_token",
        data.access_token
      );

      setAuthenticated(true);
      setPassword("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to log in."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleLogout() {
    sessionStorage.removeItem(
      "civicpulse_admin_token"
    );
    setAuthenticated(false);
    setPassword("");
    setError("");
  }

  if (checking) {
    return (
      <div className="admin-gate-loading">
        Verifying admin session...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <section className="admin-gate">
        <div className="admin-gate-card">
          <div className="admin-gate-symbol">C</div>

          <p className="admin-gate-eyebrow">
            CIVICPULSE / ADMINISTRATION
          </p>

          <h2>Welcome back.</h2>

          <p className="admin-gate-description">
            Sign in to access the CivicPulse
            administration dashboard.
          </p>

          <form onSubmit={handleLogin}>
            <label htmlFor="admin-username">
              Username
            </label>

            <input
              id="admin-username"
              type="text"
              value={username}
              onChange={(event) =>
                setUsername(event.target.value)
              }
              autoComplete="username"
              required
            />

            <label htmlFor="admin-password">
              Password
            </label>

            <input
              id="admin-password"
              type="password"
              value={password}
              onChange={(event) =>
                setPassword(event.target.value)
              }
              autoComplete="current-password"
              required
            />

            {error && (
              <div className="admin-gate-error">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading}>
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <p className="admin-gate-footer">
            Authorized administrators only
          </p>
        </div>
      </section>
    );
  }

  return (
    <div className="admin-gate-authenticated">
      <div className="admin-gate-session">
        <span>
          <span className="admin-gate-dot" />
          Admin session active
        </span>

        <button onClick={handleLogout}>
          Logout
        </button>
      </div>

      {children}
    </div>
  );
}
