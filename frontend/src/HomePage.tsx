import { useEffect, useState } from "react";
import { ApiError, getHome, logout, type User } from "./api";

type Props = {
  user: User;
  onLoggedOut: () => void;
};

const TITLES = { anm: "ANM home", asha: "ASHA home" };

export default function HomePage({ user, onLoggedOut }: Props) {
  const [message, setMessage] = useState("Loading...");
  const [error, setError] = useState("");

  // The backend checks the role again here. Hiding a page is not security.
  useEffect(() => {
    getHome(user.role)
      .then((home) => setMessage(home.message))
      .catch((err: ApiError) => {
        if (err.status === 401) {
          onLoggedOut(); // the session has expired
        } else {
          setMessage("");
          setError(err.message);
        }
      });
  }, [user.role]);

  async function handleLogout() {
    try {
      await logout();
      onLoggedOut();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <header>
        <strong>Sahayika</strong>
        <span className="muted">
          {user.full_name} · {user.area}
        </span>
        <button className="secondary" onClick={handleLogout}>
          Log out
        </button>
      </header>
      <main className="home">
        <h1>{TITLES[user.role]}</h1>
        <p>{message}</p>
        <p className="error" role="alert">
          {error}
        </p>
      </main>
    </>
  );
}
