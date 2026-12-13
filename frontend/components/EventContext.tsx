"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { useLang } from "@/lib/i18n";
import { ApiError, isDemo, updateContext, type EventContext } from "@/lib/api";

/** Ce a înțeles AI-ul despre eveniment (căutat pe web). Organizatorul îl corectează cu o propoziție. */
export function EventContextCard({ projectId, context, about, onChange }: { projectId: string; context?: EventContext; about?: string; onChange?: (c: EventContext) => void }) {
  const { t } = useLang();
  const c = t.context;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(about ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!context) return null;

  async function save() {
    setBusy(true);
    setError("");
    try {
      onChange?.(await updateContext(projectId, text));
      setOpen(false);
    } catch (e) {
      setError(e instanceof ApiError && e.detail ? e.detail : c.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass rounded-[24px] p-5 sm:p-6" data-context>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[0.9rem] text-muted">{c.title}</span>
          <span className="chip chip-hot" data-context-kind>{context.kind_name}</span>
          <span className="text-[0.75rem] text-muted">{c.source[context.source] ?? ""}</span>
        </div>
        {!isDemo(projectId) && (
          <button className="btn btn-ghost !min-h-10 !px-4 text-sm" onClick={() => setOpen(!open)} data-context-edit>
            <Icon name="edit" size={14} /> {c.fix}
          </button>
        )}
      </div>
      <p className="mt-3 text-[0.98rem] leading-relaxed">{context.summary}</p>
      <div className="mt-3 grid gap-1 text-[0.85rem] text-muted">
        {context.vocabulary.length > 0 && <span>{c.words}: <span className="text-ink">{context.vocabulary.join(", ")}</span></span>}
        {context.avoid.length > 0 && <span>{c.avoid}: <span className="text-ink">{context.avoid.join(", ")}</span></span>}
        {context.cta && <span>{c.cta}: <span className="text-ink">„{context.cta}”</span></span>}
        {context.sources.some((s) => /^https?:\/\//i.test(s.url)) && (
          <span className="flex flex-wrap gap-x-3">
            {c.sources}:
            {context.sources.filter((s) => /^https?:\/\//i.test(s.url)).slice(0, 4).map((s) => (
              <a key={s.url} href={s.url} target="_blank" rel="noreferrer noopener" className="underline decoration-dotted hover:text-ink">{s.title || s.url.replace(/^https?:\/\/([^/]+).*/i, "$1")}</a>
            ))}
          </span>
        )}
      </div>
      {open && (
        <div className="mt-4 grid gap-3">
          <textarea className="field min-h-[84px] resize-y" value={text} onChange={(e) => setText(e.target.value)} placeholder={t.event.aboutPh} maxLength={600} data-context-about />
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn btn-primary !min-h-11 !px-6 text-sm" disabled={busy} onClick={save} data-context-save>
              {busy ? c.searching : c.save}
            </button>
            <span className="text-[0.8rem] text-muted">{error || c.hint}</span>
          </div>
        </div>
      )}
    </div>
  );
}
