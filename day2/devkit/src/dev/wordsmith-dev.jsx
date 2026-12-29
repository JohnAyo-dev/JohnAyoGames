// DEV HARNESS ONLY. Lets the Wordsmith page be tested without signing in. Not shipped.
import React from "react";
import ReactDOM from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../contexts/AuthContext.jsx";
import WordsmithPage from "../pages/Wordsmith.jsx";
import "../styles.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <AuthProvider>
    <MemoryRouter>
      <WordsmithPage />
    </MemoryRouter>
  </AuthProvider>
);
