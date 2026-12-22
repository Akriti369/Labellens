import { useState } from "react";
import { EvaluationDashboard } from "./components/EvaluationDashboard";
import { LandingPage } from "./components/LandingPage";
import { LabelLensLogo } from "./components/Logo";
import { ScannerWorkspace } from "./components/ScannerWorkspace";
import { TestLab } from "./components/TestLab";

type Tab = "landing" | "scanner" | "test-lab" | "evaluation";

export function App() {
  const [tab, setTab] = useState<Tab>("landing");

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
