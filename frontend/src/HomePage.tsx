import { useEffect, useState } from "react";
import { ApiError, getHome, logout, type User } from "./api";
import AshaHome from "./AshaHome";
import BulkUpload from "./BulkUpload";
import SheetRows from "./SheetRows";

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
      .catch((err) => {
        setMessage("");
        showError(err);
      });
  }, [user.role]);

  function showError(err: Error) {
    if (err instanceof ApiError && err.status === 401)
      onLoggedOut(); // the session has expired
    else setError(err.message);
  }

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
        {user.role === "anm" && <BulkUpload onError={showError} />}
        {user.role === "anm" && <SheetRows onError={showError} onRetry={() => setError("")} />}
        {user.role === "asha" && <AshaHome onError={showError} onRetry={() => setError("")} />}
      </main>
    </>
  );
}
