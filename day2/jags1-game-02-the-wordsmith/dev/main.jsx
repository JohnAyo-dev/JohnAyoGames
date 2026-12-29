import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { createClient } from "@supabase/supabase-js";
import WordsmithDevHarness from "./WordsmithDevHarness.jsx";
import "./base.css";
import "../src/wordsmith.css";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = url && key ? createClient(url, key) : null;

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <WordsmithDevHarness supabase={supabase} />
  </BrowserRouter>
);
