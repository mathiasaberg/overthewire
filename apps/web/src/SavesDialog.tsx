import { useEffect, useRef, useState } from "react";
import type { ClientMessage, SaveInfo } from "@otw/protocol";
import { useEscape } from "./escape.js";
import { readZip } from "./zip.js";

/**
 * Sparade spel (lobbyn och spelmenyn): spara under eget namn, ladda, hämta och ta bort, och lägga
 * till egna filer (.json eller en .zip med flera), också genom att släppa dem på fönstret.
 */
export function SavesDialog({
  saves,
  note,
  error,
  connected,
  nationName,
  scenarioName,
  canSave,
  send,
  onClose,
}: {
  saves: SaveInfo[] | null;
  note: string | null;
  error: string | null;
  connected: boolean;
  nationName: (tag: string) => string;
  scenarioName: (id: string) => string;
  canSave: boolean;
  send: (msg: ClientMessage) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEscape(true, onClose);
  // Listan hämtas när fönstret öppnas, och på nytt efter ett avbrott.
  useEffect(() => {
    if (connected) send({ type: "listSaves" });
    else setLoading(null);
  }, [connected, send]);
  useEffect(() => {
    if (error) setLoading(null);
  }, [error]);

  const addFiles = async (files: Iterable<File>) => {
    setFileError(null);
    for (const f of [...files]) {
      try {
        const items = /\.zip$/i.test(f.name) ? await readZip(await f.arrayBuffer()) : [{ name: f.name, text: await f.text() }];
        if (items.length === 0) setFileError(`${f.name} contains no saved games`);
        for (const x of items) send({ type: "uploadSave", name: (x.name.split("/").pop() ?? x.name).slice(-200), data: x.text });
      } catch {
        setFileError(`${f.name} could not be opened`);
      }
    }
  };
  const typed = name.trim();
  const exists = !!typed && !!saves?.some((s) => s.name === typed);
  const message = fileError ?? error;

  return (
    <div
      className={`prodpanel savespanel${drag ? " drag" : ""}`}
      role="dialog"
      aria-label="Saved games"
      onDragOver={(e) => (e.preventDefault(), setDrag(true))}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void addFiles(e.dataTransfer.files);
      }}
    >
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Saved games</h2>
      {canSave && (
        <form
          className="saveform"
          onSubmit={(e) => {
            e.preventDefault();
            send(typed ? { type: "save", name: typed } : { type: "save" });
            setName("");
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name (or leave empty for the date)" aria-label="Name of the save" />
          <button type="submit">{exists ? "Overwrite" : "Save"}</button>
        </form>
      )}
      <div className="savesadd">
        <button onClick={() => fileRef.current?.click()}>Add files…</button>
        <span>.json, or a .zip with several. You can also drop them here.</span>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.zip,application/json,application/zip"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void addFiles(files);
          }}
        />
      </div>
      {message ? <p className="savesmsg error" role="alert">{message}</p> : note && <p className="savesmsg" role="status">{note}</p>}
      {saves === null && <p className="prodnote">Reading the saved games…</p>}
      {saves?.length === 0 && <p className="prodnote">No saved games yet.</p>}
      <ul className="savelist">
        {saves?.map((s) => (
          <li key={s.name}>
            <div className="saveinfo">
              <strong>{s.name}</strong>
              <span>
                {gameDate(s.date)} · {scenarioName(s.scenario)}
                {s.nations.length > 0 && ` · ${s.nations.map(nationName).join(", ")}`}
              </span>
              <span className="savedat">
                Saved {savedAt(s.savedAt)} · {(s.bytes / 1e6).toFixed(1)} MB
              </span>
            </div>
            <div className="saveactions">
              <button className="primary" disabled={!!loading} onClick={() => (setLoading(s.name), setFileError(null), send({ type: "loadSave", name: s.name }))} aria-label={`Load ${s.name}`}>
                {loading === s.name ? "Loading…" : "Load"}
              </button>
              <button onClick={() => send({ type: "downloadSave", name: s.name })} aria-label={`Download ${s.name}`}>
                Download
              </button>
              <button
                className={confirm === s.name ? "danger" : ""}
                onClick={() => {
                  if (confirm !== s.name) return setConfirm(s.name);
                  setConfirm(null);
                  send({ type: "deleteSave", name: s.name });
                }}
                onBlur={() => setConfirm(null)}
                aria-label={confirm === s.name ? `Confirm: delete ${s.name}` : `Delete ${s.name}`}
              >
                {confirm === s.name ? "Really delete?" : "Delete"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="prodnote">Loading takes you back to the choice of nation. A game in progress is saved first, as “before-load-…”.</p>
    </div>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function gameDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}
function savedAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}
