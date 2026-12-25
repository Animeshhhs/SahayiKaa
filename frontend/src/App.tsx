import { useEffect, useState } from "react";
import { ApiError, getMe, type User } from "./api";
import HomePage from "./HomePage";
import LoginPage from "./LoginPage";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // When the page opens, ask the backend if this browser is already logged in.
  useEffect(() => {
    getMe()
      .then(setUser)
      .catch((err: ApiError) => {
        // 401 only means "not logged in yet", so it is not shown as an error.
        if (err.status !== 401) setError(err.message);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="center">Loading...</p>;
  if (user) return <HomePage user={user} onLoggedOut={() => setUser(null)} />;
  return (
    <LoginPage
      startError={error}
      onLoggedIn={(loggedIn) => {
        setError("");
        setUser(loggedIn);
      }}
    />
  );
}
