import { useEffect, useState } from "react";
import DashboardPage from "./DashboardPage.tsx";
import { startData, type Data } from "./data.ts";
import SessionPage from "./SessionPage.tsx";

const STORAGE_KEY = "mock-uwin-v2";

function loadData(): Data {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved ? JSON.parse(saved) : startData();
}

export default function App() {
  const [data, setData] = useState(loadData);
  const [site, setSite] = useState("DEMO TOLA 1");
  const [inSession, setInSession] = useState(false);
  const [toast, setToast] = useState({ text: "", bad: false });

  // Keep the practice data in this browser, so a page refresh does not lose it.
  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(data)), [data]);

  // Hide the message at the bottom after 4 seconds.
  useEffect(() => {
    if (!toast.text) return;
    const timer = setTimeout(() => setToast({ text: "", bad: false }), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const showGood = (text: string) => setToast({ text, bad: false });
  const showBad = (text: string) => setToast({ text, bad: true });
  const notBuilt = () => showBad("This part is not in the practice site yet.");

  function reset() {
    setData(startData());
    setInSession(false);
    showGood("Practice data reset");
  }

  return (
    <>
      <div className="practice">
        PRACTICE SITE. Not the real U-WIN. All patients are made up.
        <button onClick={reset}>Reset practice data</button>
      </div>
      <header>
        <button className="plain" aria-label="Menu" onClick={notBuilt}>
          ☰
        </button>
        <strong>{site}</strong>
        <span>Demo Vaccinator</span>
      </header>
      {inSession ? (
        <SessionPage
          data={data}
          setData={setData}
          onBack={() => setInSession(false)}
          showGood={showGood}
          showBad={showBad}
          notBuilt={notBuilt}
        />
      ) : (
        <DashboardPage
          data={data}
          site={site}
          setSite={setSite}
          onOpenSession={() => setInSession(true)}
          notBuilt={notBuilt}
        />
      )}
      <footer>Practice copy for the Sahayika student project</footer>
      <div role="status" className={toast.bad ? "toast bad" : "toast"} hidden={!toast.text}>
        {toast.text}
      </div>
    </>
  );
}
