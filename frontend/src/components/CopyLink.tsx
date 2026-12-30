import { useEffect, useState } from "react";

export function CopyLink({ url }: { url: string }) {
  const [status, setStatus] = useState<"idle" | "pending" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status !== "copied") return;
    const timer = window.setTimeout(() => setStatus("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    setStatus("pending");
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <>
      <button type="button" className="copy-link" onClick={copy} disabled={status === "pending"}>
        <span aria-live="polite">
          {status === "copied" ? <span className="copy-confirm">✓ Copied</span> : "Copy link"}
        </span>
      </button>
      {status === "failed" && <small role="alert">Select the link and copy it manually.</small>}
    </>
  );
}
