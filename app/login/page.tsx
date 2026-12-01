"use client";

import { signIn } from "next-auth/react";
import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginFallback />}>
      <LoginForm />
    </Suspense>
  );
}

/** The bare sign-in ground: white, one column, no ornament. */
function Ground({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-10">
      <div className="w-full max-w-[26rem]">{children}</div>
    </main>
  );
}

function LoginFallback() {
  return (
    <Ground>
      <p className="text-center text-soft" role="status">Apro l&apos;accesso…</p>
    </Ground>
  );
}

function LoginForm() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const result = await signIn("credentials", {
      email,
      password,
      callbackUrl,
      redirect: false
    });

    if (result?.error) {
      setError("Email o password non valide");
      setLoading(false);
    } else if (result?.url) {
      window.location.href = result.url;
    }
  };

  return (
    <Ground>
      <h1 className="document-title text-[2.5rem]">GGO Med</h1>
      <form onSubmit={handleCredentials} className="mt-8 space-y-5">
        <div>
          <label className="label" htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="field mt-1.5"
          />
        </div>

        <div>
          <label className="label" htmlFor="login-password">
            Password
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className="field mt-1.5"
          />
        </div>

        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}

        <button type="submit" disabled={loading} className="act-primary w-full">
          {loading ? "Accedo…" : "Accedi"}
        </button>
      </form>
      <p className="mt-6 text-soft">
        Ogni azione in questo registro è attribuibile.
      </p>
    </Ground>
  );
}
