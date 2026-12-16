import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { EvaluationDashboard } from "./components/EvaluationDashboard";
import { LandingPage } from "./components/LandingPage";
import { LabelLensLogo } from "./components/Logo";
import { ScannerWorkspace } from "./components/ScannerWorkspace";
import { TestLab } from "./components/TestLab";

type Tab = "landing" | "scanner" | "test-lab" | "evaluation";

export function App() {
  const [tab, setTab] = useState<Tab>("landing");
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("labellens-theme");
    return saved === "dark" ? "dark" : "light";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("labellens-theme", theme);
  }, [theme]);

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header className="navbar">
        <div className="container navbar-inner">
          <button className="brand" onClick={() => setTab("landing")}>
            <LabelLensLogo size={28} />
            <span className="brand-name">LabelLens</span>
          </button>

          <nav className="nav-links" aria-label="Primary navigation">
            <button
              className={`nav-btn ${tab === "scanner" ? "active" : ""}`}
              onClick={() => setTab("scanner")}
            >
              Scanner
            </button>
            <button
              className={`nav-btn ${tab === "test-lab" ? "active" : ""}`}
              onClick={() => setTab("test-lab")}
            >
              Test Lab
            </button>
            <button
              className={`nav-btn ${tab === "evaluation" ? "active" : ""}`}
              onClick={() => setTab("evaluation")}
            >
              Evaluation
            </button>
            <button
              className={`nav-btn ${tab === "landing" ? "active" : ""}`}
              onClick={() => setTab("landing")}
            >
              About
            </button>
            <button
              className="btn-secondary"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              aria-label="Toggle light or dark theme"
              title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              style={{ marginLeft: 6 }}
            >
              {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
            </button>
          </nav>
        </div>
      </header>

      <main style={{ flex: 1 }}>
        {tab === "landing" && (
          <LandingPage
            onStartScanning={() => setTab("scanner")}
            onOpenTestLab={() => setTab("test-lab")}
          />
        )}
        {tab === "scanner" && <ScannerWorkspace />}
        {tab === "test-lab" && <TestLab />}
        {tab === "evaluation" && <EvaluationDashboard />}
      </main>
    </div>
  );
}

export default App;
