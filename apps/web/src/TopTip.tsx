import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** En rad i en faktaruta: beteckning, värde och ev. förtydligande. */
export function TipRow({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: "pos" | "neg" | undefined }) {
  return (
    <div className="tiprow">
      <span>{label}</span>
      <b className={tone}>{value}</b>
    </div>
  );
}

/**
 * Knapp (i toppraden, stridsfönstret m.m.) med en faktaruta: visas när musen står på den eller den har fokus. På pekskärm
 * visar första trycket rutan och det andra öppnar fönstret. Rutan ligger i en portal, eftersom
 * raderna i toppen rullar i sidled och annars skulle klippa den.
 */
export function TopTip({ label, tip, onClick, className, children }: { label: string; tip: ReactNode; onClick?: (() => void) | undefined; className: string; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ x: number; top?: number; bottom?: number } | null>(null);
  const touch = useRef(false);
  const show = useCallback(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(280, window.innerWidth - 16);
    setPos({ x: Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)), ...(r.bottom > window.innerHeight * 0.55 ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
  }, []);
  const hide = useCallback(() => setPos(null), []);
  // Tryck någon annanstans stänger rutan på pekskärm.
  useEffect(() => {
    if (!pos) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) hide();
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [pos, hide]);
  return (
    <>
      <button
        ref={ref}
        className={className}
        aria-label={label}
        onPointerEnter={(e) => e.pointerType === "mouse" && show()}
        onPointerLeave={(e) => e.pointerType === "mouse" && hide()}
        onPointerDown={(e) => (touch.current = e.pointerType !== "mouse")}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && !touch.current && show()}
        onBlur={hide}
        onClick={() => {
          if (touch.current && !pos) return show();
          hide();
          onClick?.();
        }}
      >
        {children}
      </button>
      {pos &&
        createPortal(
          <div className="toptip" role="tooltip" style={{ left: pos.x, top: pos.top, bottom: pos.bottom }}>
            {tip}
          </div>,
          document.body,
        )}
    </>
  );
}
