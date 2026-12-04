import { useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import { BrandLockup } from "../components/BrandMark";

export function AuthPage() {
  const { login, register, error } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(username, password);
      } else {
        await register(username, password);
      }
    } catch {
      // error is surfaced via context state
    } finally {
      setSubmitting(false);
    }
  }

  const loginMode = mode === "login";

  return (
    <div className="auth-screen">
      <section className="auth-hero">
        <BrandLockup />
        <h1>The table, kept in one book.</h1>
        <p className="lede">
          Character sheets that do the arithmetic, a full SRD bestiary, dice, and campaigns — for a
          solo evening or the whole party. It lives on your server.
        </p>
        <ul className="auth-points">
          <li>D&amp;D 5e sheets with scores, saves, AC, HP, and spell slots calculated for you</li>
          <li>Spells, monsters, and equipment from the Systems Reference Document</li>
          <li>Optional campaigns: initiative, a shared dice feed, and a DM shop</li>
        </ul>
      </section>

      <section className="auth-card">
        <div className="auth-panel">
          <p className="eyebrow">{loginMode ? "Welcome back" : "Join the table"}</p>
          <h2>{loginMode ? "Log in" : "Create an account"}</h2>
          <form onSubmit={handleSubmit}>
            <label>
              Username
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={loginMode ? "current-password" : "new-password"}
                required
                minLength={loginMode ? undefined : 8}
              />
            </label>
            {error && <p className="auth-error">{error}</p>}
            <button type="submit" disabled={submitting}>
              {submitting ? "One moment…" : loginMode ? "Log in" : "Create account"}
            </button>
          </form>
          <button type="button" className="auth-switch" onClick={() => setMode(loginMode ? "register" : "login")}>
            {loginMode ? "Need an account? Register" : "Have an account? Log in"}
          </button>
        </div>
      </section>
    </div>
  );
}
