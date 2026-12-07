import type { ReactNode } from "react";

/**
 * A Settings section, closed until she opens it: the title (and an optional short note on the right)
 * is all that shows. Native <details>, so it works without state and opens from a link
 * (SettingsPage opens the one a #/settings/<id> link points at).
 */
export function Fold({ title, id, meta, className = "", children }: { title: ReactNode; id?: string; meta?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <details className={`card fold ${className}`.trim()} id={id}>
      <summary>
        <h2>{title}</h2>
        {meta && <span className="fold-meta">{meta}</span>}
        <span className="fold-chev" aria-hidden>›</span>
      </summary>
      <div className="stack fold-body">{children}</div>
    </details>
  );
}
