import { useCallback, useEffect, useRef, useState } from "react";
import { FiChevronLeft, FiChevronRight, FiExternalLink, FiVideo, FiX } from "react-icons/fi";
import "./LiveClassDrawer.css";

export function useDrawerClose(onClose) {
  const [closing, setClosing] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const requestClose = useCallback(() => {
    clearTimeout(timer.current);
    setClosing(true);
    timer.current = setTimeout(() => {
      onClose();
      setClosing(false);
    }, 260);
  }, [onClose]);
  return [closing, requestClose];
}

// index = position of the <section className="lc-form-section">
const TABS = [
  { label: "General info", index: 0 },
  { label: "Academic", index: 1 },
  { label: "Meeting", index: 2 },
  { label: "Faculty", index: 3 },
  { label: "Audience", index: 4 },
  { label: "Schedule", index: 6 },
];

export default function LiveClassDrawerHeader({ form, editingClass, hostName, saving, onClose }) {
  const ref = useRef(null);
  const [active, setActive] = useState(0);
  const [compact, setCompact] = useState(false);

  const getBody = () => ref.current?.closest(".lc-modal")?.querySelector(".lc-modal-body");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  useEffect(() => {
    const body = getBody();
    if (!body) return;
    const onScroll = () => {
      const sections = body.querySelectorAll(".lc-form-section");
      const line = body.getBoundingClientRect().top + 90;
      let current = 0;
      TABS.forEach((tab, i) => {
        if (sections[tab.index]?.getBoundingClientRect().top <= line) current = i;
      });
      const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 4;
      setActive(atEnd ? TABS.length - 1 : current);
      setCompact((was) => (was ? body.scrollTop > 4 : body.scrollTop > 80));
    };
    body.addEventListener("scroll", onScroll, { passive: true });
    return () => body.removeEventListener("scroll", onScroll);
  }, []);

  const goTo = (i) => {
    const body = getBody();
    const section = body?.querySelectorAll(".lc-form-section")[TABS[i]?.index];
    if (!section) return;
    setActive(i);
    const offset = section.getBoundingClientRect().top - body.getBoundingClientRect().top;
    body.scrollTo({ top: body.scrollTop + offset - 8, behavior: "smooth" });
  };

  const checks = [
    ["title", Boolean(form.title?.trim())],
    ["meeting link", Boolean(form.meetingUrl?.trim() || editingClass)],
    [
      "schedule",
      Boolean(form.scheduledStartAt && form.scheduledEndAt) &&
        new Date(form.scheduledEndAt) > new Date(form.scheduledStartAt),
    ],
    [
      "audience",
      form.studentMode === "selected"
        ? form.studentIds.length > 0
        : Boolean(form.studentMode || editingClass),
    ],
  ];
  const missing = checks.filter(([, done]) => !done).map(([name]) => name);
  const done = checks.length - missing.length;
  const tone = missing.length === 0 ? "ok" : done >= 2 ? "mid" : "low";
  const link = /^https:\/\//i.test(form.meetingUrl?.trim() || "") ? form.meetingUrl.trim() : "";

  return (
    <header ref={ref} className={`lcd-head is-${tone} ${compact ? "is-compact" : ""}`}>
      <div className="lcd-topbar">
        <button type="button" className="lcd-nav" onClick={() => goTo(active - 1)} disabled={active === 0} aria-label="Previous section">
          <FiChevronLeft />
        </button>
        <button type="button" className="lcd-nav" onClick={() => goTo(active + 1)} disabled={active === TABS.length - 1} aria-label="Next section">
          <FiChevronRight />
        </button>
        <span>
          Section <b>{active + 1}</b> of <b>{TABS.length}</b>
        </span>
        <button type="button" className="lcd-close" onClick={onClose} disabled={saving} aria-label="Close panel">
          <FiX />
        </button>
      </div>

      <div className="lcd-cover">
        <div className="lcd-avatar"><FiVideo /></div>
        <div className="lcd-score" title={`${done} of ${checks.length} required details done`}>{done}</div>
      </div>

      <div className="lcd-profile">
        <div>
          <h2 id="lc-form-title">
            {form.title?.trim() || (editingClass ? "Edit live class" : "New live class")}
          </h2>
          <p>
            Hosted by {hostName}
            {missing.length > 0 && <em>. Still needed: {missing.join(", ")}</em>}
          </p>
        </div>
        {link && (
          <a className="lcd-action" href={link} target="_blank" rel="noopener noreferrer">
            <FiExternalLink /> Test link
          </a>
          
        )}
      </div>

      <nav className="lcd-tabs" aria-label="Form sections">
        {TABS.map((tab, i) => (
          <button key={tab.label} type="button" className={active === i ? "is-active" : ""} onClick={() => goTo(i)}>
            {tab.label}
          </button>
        ))}
      </nav>
    </header>
  );
}