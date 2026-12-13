import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LevelUpFeature, LevelUpSummary } from "shared";

const SOURCE_LABEL: Record<LevelUpFeature["source"], string> = {
  class: "Class",
  subclass: "Subclass",
  feat: "Feat",
  invocation: "Invocation",
};

export function LevelUpCelebration({
  summary,
  characterName,
  accent,
  fanfare,
  steps,
  error,
  onDismiss,
  onFinish,
  children,
}: {
  summary: LevelUpSummary;
  characterName: string;
  accent: string | null;
  /** Confetti on the way in. A second burst plays when every choice is resolved. */
  fanfare: boolean;
  steps: { id: string; label: string; status: "done" | "current" | "upcoming" }[];
  error: string | null;
  onDismiss: () => void;
  onFinish: () => void;
  children?: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const dismissRef = useRef(onDismiss);
  const finishRef = useRef(onFinish);
  const completeRef = useRef(summary.complete);
  dismissRef.current = onDismiss;
  finishRef.current = onFinish;
  completeRef.current = summary.complete;
  const titleId = "level-up-title";
  const showFanfare = fanfare || summary.complete;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (completeRef.current) finishRef.current();
      else dismissRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const identity = [summary.className, summary.subclassName].filter(Boolean).join(" · ");

  return createPortal(
    <div className="level-up-overlay">
      <div
        ref={dialogRef}
        className={`level-up-dialog${summary.complete ? " is-complete" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ "--lu-accent": accent ?? "var(--accent)" } as CSSProperties}
      >
        {showFanfare && (
          <div className="level-up-confetti" key={summary.complete ? "complete" : "arrive"} aria-hidden="true">
            {Array.from({ length: 18 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: `${(i * 53) % 100}%`,
                  animationDelay: `${(i % 7) * 0.08}s`,
                  animationDuration: `${2.2 + (i % 5) * 0.28}s`,
                }}
              />
            ))}
          </div>
        )}
        <div className="level-up-scroll">
        <header className="level-up-banner">
          <div className="level-up-crest" aria-hidden="true">
            <span />
            <strong>Level up</strong>
            <span />
          </div>
          <p className="level-up-kicker">{characterName.trim() || "Your character"}</p>
          <h2 id={titleId} className="level-up-title">
            <span className="sr-only">
              {characterName.trim() || "Your character"} advances from level {summary.fromLevel} to level {summary.toLevel}.{" "}
            </span>
            <span className="level-up-level" aria-hidden="true">
              Level {summary.fromLevel}
            </span>
            <span className="level-up-arrow" aria-hidden="true">
              →
            </span>
            <span className="level-up-level level-up-level--next" aria-hidden="true">
              Level {summary.toLevel}
            </span>
          </h2>
          {identity && <p className="level-up-identity">{identity}</p>}
          {summary.highlights.length > 0 && (
            <ul className="level-up-chips">
              {summary.highlights.map((highlight) => (
                <li key={highlight}>{highlight}</li>
              ))}
            </ul>
          )}
          {steps.length > 0 && (
            <ol className="level-up-steps">
              {steps.map((step) => (
                <li key={step.id} className={`is-${step.status}`} aria-current={step.status === "current" ? "step" : undefined}>
                  {step.label}
                </li>
              ))}
            </ol>
          )}
        </header>

        <div className={`level-up-layout${summary.complete ? " is-summary" : ""}`}>
          {!summary.complete && children && (
            <section className="level-up-choices" aria-label="Level-up choices">
              <h3>Your choices</h3>
              {error && <p className="level-up-error">{error}</p>}
              {children}
            </section>
          )}
          <section className="level-up-summary" aria-live="polite">
            <h3>{summary.complete ? "What changed" : "What is changing"}</h3>
            <p className="level-up-lead">
              {summary.complete
                ? "Everything this level rewrote, from hit points to the numbers on your sheet."
                : "This updates as you choose. Hit points and any ability scores or spells still waiting are marked below."}
            </p>
            {summary.sections.map((section) => (
              <article key={section.id} className="level-up-section">
                <h4>{section.title}</h4>
                {section.rows.length > 0 && (
                  <div className="level-up-rows">
                    {section.rows.map((row, index) => (
                      <div key={`${row.label}-${index}`} className="level-up-row">
                        <span className="level-up-row__label">{row.label}</span>
                        <span className="level-up-row__before">{row.before}</span>
                        <span className="level-up-row__after">{row.after}</span>
                        {row.note && <p className="level-up-row__note">{row.note}</p>}
                      </div>
                    ))}
                  </div>
                )}
                {section.features?.map((feature) => (
                  <div key={`${feature.source}-${feature.name}`} className="level-up-feature">
                    <div className="level-up-feature__head">
                      <strong>{feature.name}</strong>
                      <span className="level-up-tag">{feature.kind === "upgraded" ? "Improved" : "New"}</span>
                      <span className="level-up-tag level-up-tag--source">{SOURCE_LABEL[feature.source]}</span>
                    </div>
                    <p>{feature.description}</p>
                  </div>
                ))}
                {section.notes?.map((note) => (
                  <p key={note} className="level-up-note">
                    {note}
                  </p>
                ))}
              </article>
            ))}
          </section>
        </div>
        </div>

        <footer className="level-up-footer">
          {summary.complete ? (
            <button type="button" className="btn btn--primary" onClick={onFinish}>
              Continue
            </button>
          ) : (
            <button type="button" className="btn" onClick={onDismiss}>
              Close for now
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
