import { useState } from "react";

/** Shares a result text: the share sheet where there is one, the clipboard otherwise. */
export default function ShareButton({ text }: { text: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  const handleShare = async () => {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch (e) {
      // A dismissed share sheet is not a failure.
      if (e instanceof DOMException && e.name === "AbortError") return;
      setStatus("failed");
    }
  };

  return (
    <>
      <button type="button" className="btn btn--primary" onClick={handleShare}>
        Share
      </button>
      <span className="copy-feedback" role="status">
        {status === "copied" ? "Copied to the clipboard" : status === "failed" ? "Couldn't share or copy" : ""}
      </span>
    </>
  );
}
