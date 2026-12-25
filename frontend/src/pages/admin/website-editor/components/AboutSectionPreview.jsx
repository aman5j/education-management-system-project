
import { useState } from "react";
import "./AboutSectionPreview.css";

export default function AboutSectionPreview({ settings = null }) {
  const [activeTab, setActiveTab] = useState("mission");

  if (!settings || settings.isVisible === false) {
    return null;
  }

  const tabs = Array.isArray(settings.tabs) ? settings.tabs : [];
  const selectedTab =
    tabs.find((tab) => tab.key === activeTab) || tabs[0];

  const primaryImageUrl = settings.primaryImageUrl || "";
  const secondaryImageUrl = settings.secondaryImageUrl || "";

  return (
    <section className="we-about-section" data-section="about">
      <div className="we-about-container">
        <div className="we-about-primary-image">
          {primaryImageUrl ? (
            <img
              src={primaryImageUrl}
              alt={settings.title || "About our institute"}
              loading="lazy"
            />
          ) : (
            <div className="we-about-image-placeholder">
              About Our Institute
            </div>
          )}
        </div>

        <div className="we-about-content">
          <span className="we-about-eyebrow">
            {settings.eyebrow || "ABOUT US"}
          </span>

          <h2>{settings.title || "About Our Institute"}</h2>

          {settings.description && (
            <p className="we-about-description">
              {settings.description}
            </p>
          )}

          {tabs.length > 0 && (
            <div className="we-about-tabs">
              <div
                className="we-about-tab-buttons"
                role="tablist"
                aria-label="About institute information"
              >
                {tabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={selectedTab?.key === tab.key}
                    className={
                      selectedTab?.key === tab.key ? "active" : ""
                    }
                    onClick={() => setActiveTab(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {selectedTab && (
                <div
                  className="we-about-tab-content"
                  role="tabpanel"
                  dangerouslySetInnerHTML={{
                    __html: selectedTab.contentHtml || "",
                  }}
                />
              )}
            </div>
          )}

          <div className="we-about-support">
            {secondaryImageUrl && (
              <img
                src={secondaryImageUrl}
                alt={
                  settings.secondaryImageDescription ||
                  "Institute experience"
                }
                loading="lazy"
              />
            )}

            <div className="we-about-experience">
              <strong>
                {settings.experienceValue ?? 0}
                {settings.experienceSuffix || "+"}
              </strong>
              <span>
                {settings.experienceLabel || "Years of Experience"}
              </span>
            </div>
          </div>

          {settings.secondaryImageDescription && (
            <p className="we-about-image-description">
              {settings.secondaryImageDescription}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
