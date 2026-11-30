import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { EditorApp } from "./editor/EditorApp.js";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {new URLSearchParams(location.search).has("editor") ? <EditorApp /> : <App />}
  </StrictMode>,
);
