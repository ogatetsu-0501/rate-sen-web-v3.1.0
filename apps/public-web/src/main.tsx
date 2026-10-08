import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { AnalyticsTracker } from "./features/analytics/AnalyticsTracker";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AnalyticsTracker />
    <App />
  </StrictMode>,
);
