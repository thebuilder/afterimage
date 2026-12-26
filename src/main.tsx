import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Analytics } from "@pageflock/analytics/react"

import App from "./App.tsx"
import "./index.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* Ahead of App, so a visit is counted at the URL it arrived on, before the feed rewrites it. */}
    <Analytics site="afterimage-thebuilder-dk" />
    <App />
  </StrictMode>
)
