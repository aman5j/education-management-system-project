
import { useCallback, useEffect, useState } from "react";
import {
  FiCheckCircle,
  FiClock,
  FiFileText,
  FiGlobe,
  FiRefreshCw,
  FiSave,
  FiUpload,
  FiEye,
} from "react-icons/fi";

import WebsitePolicyPreviewModal from "./WebsitePolicyPreviewModal";

import websiteEditorService from "../../../../services/websiteEditorService";
import RichTextEditor from "../../../../components/common/RichTextEditor";
import { getAssetUrl } from "../../../../utils/assetUrl";
import notification, {
  getApiErrorMessage,
} from "../../../../utils/notification";

import "./WebsitePoliciesControls.css";

const POLICY_TYPES = [
  {
    value: "privacy-policy",
    label: "Privacy Policy",
    description: "Explain how your institute collects and uses personal information.",
  },
  {
    value: "terms-and-conditions",
    label: "Terms & Conditions",
    description: "Define the rules and conditions for using your institute website and services.",
  },
  {
    value: "refund-policy",
    label: "Refund Policy",
    description: "Explain your institute's fee refund and cancellation rules.",
  },
];

const createEmptyPolicy = (type) => ({
  policyType: type.value,
  draft: {
    title: type.label,
    contentHtml: "",
    bannerImageUrl: "",
  },
  published: null,
  isPublished: false,
  publishedAt: null,
});

export default function WebsitePoliciesControls() {
  const [policies, setPolicies] = useState([]);
  const [activeType, setActiveType] = useState(POLICY_TYPES[0].value);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const activePolicyType = POLICY_TYPES.find(
    (item) => item.value === activeType
  );

  const activePolicy =
    policies.find((item) => item.policyType === activeType) ||
    createEmptyPolicy(activePolicyType);

  const draft = activePolicy.draft || {
    title: activePolicyType.label,
    contentHtml: "",
    bannerImageUrl: "",
  };

  const updateActiveDraft = (field, value) => {
    setPolicies((current) =>
      current.map((policy) =>
        policy.policyType === activeType
          ? {
              ...policy,
              draft: {
                ...(policy.draft || {}),
                [field]: value,
              },
            }
          : policy
      )
    );
  };

  const loadPolicies = useCallback(async () => {
    setLoading(true);

    try {
      const response = await websiteEditorService.getWebsitePolicies();
      const receivedPolicies = Array.isArray(response?.policies)
        ? response.policies
        : [];

      const normalizedPolicies = POLICY_TYPES.map((type) => {
        const existing = receivedPolicies.find(
          (item) => item.policyType === type.value
        );

        return existing || createEmptyPolicy(type);
      });

      setPolicies(normalizedPolicies);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to load website policies."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPolicies();
  }, [loadPolicies]);

  const handleSaveDraft = async () => {
    const title = String(draft.title || "").trim();

    if (!title) {
      notification.warning("Enter a policy title.");
      return;
    }

    if (!String(draft.contentHtml || "").replace(/<[^>]*>/g, "").trim()) {
      notification.warning("Enter policy content before saving.");
      return;
    }

    setSaving(true);

    try {
      const response = await websiteEditorService.saveWebsitePolicyDraft(
        activeType,
        {
          title,
          contentHtml: draft.contentHtml || "",
          bannerImageUrl: draft.bannerImageUrl || "",
        }
      );

      const savedPolicy = response?.policy;

      if (savedPolicy) {
        setPolicies((current) =>
          current.map((policy) =>
            policy.policyType === activeType ? savedPolicy : policy
          )
        );
      }

      notification.success("Policy draft saved successfully.");
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to save policy draft."
      );
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    const confirmed = await notification.confirm({
      title: `Publish ${activePolicyType.label}?`,
      text: "The saved draft will become visible on the public institute website.",
      icon: "warning",
      confirmText: "Publish Policy",
      cancelText: "Cancel",
    });

    if (!confirmed) return;

    setPublishing(true);

    try {
      const response = await websiteEditorService.publishWebsitePolicy(
        activeType
      );

      const publishedPolicy = response?.policy;

      if (publishedPolicy) {
        setPolicies((current) =>
          current.map((policy) =>
            policy.policyType === activeType ? publishedPolicy : policy
          )
        );
      }

      notification.success("Policy published successfully.");
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to publish policy."
      );
    } finally {
      setPublishing(false);
    }
  };

  const publishedBannerUrl = activePolicy.published?.bannerImageUrl
    ? getAssetUrl(activePolicy.published.bannerImageUrl)
    : "";

  const draftBannerUrl = draft.bannerImageUrl
    ? getAssetUrl(draft.bannerImageUrl)
    : "";

  if (loading) {
    return (
      <div className="we-policies-loading">
        <FiRefreshCw className="we-policies-spin" />
        Loading policies...
      </div>
    );
  }

  return (
    <div className="we-policies">
      <div className="we-policies-intro">
        <div className="we-policies-intro-icon">
          <FiFileText />
        </div>

        <div>
          <h3>Policies Management</h3>
          <p>
            Manage your institute's privacy policy, terms and conditions,
            and refund policy.
          </p>
        </div>
      </div>

      <div className="we-policies-tabs">
        {POLICY_TYPES.map((type) => {
          const policy = policies.find(
            (item) => item.policyType === type.value
          );

          return (
            <button
              type="button"
              key={type.value}
              className={`we-policy-tab ${
                activeType === type.value ? "active" : ""
              }`}
              onClick={() => setActiveType(type.value)}
            >
              <span className="we-policy-tab-title">{type.label}</span>

              <span className="we-policy-tab-status">
                {policy?.isPublished ? (
                  <>
                    <FiCheckCircle />
                    Published
                  </>
                ) : (
                  <>
                    <FiClock />
                    Draft
                  </>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="we-policy-editor">
        <div className="we-policy-editor-heading">
          <div>
            <h4>{activePolicyType.label}</h4>
            <p>{activePolicyType.description}</p>
          </div>

          {activePolicy.isPublished && (
            <span className="we-policy-published-badge">
              <FiCheckCircle />
              Published
            </span>
          )}
        </div>

        <label className="we-policy-field">
          <span>Policy Page Title</span>
          <input
            type="text"
            maxLength={150}
            value={draft.title || ""}
            onChange={(event) =>
              updateActiveDraft("title", event.target.value)
            }
            placeholder="Enter policy title"
          />
        </label>

        <div className="we-policy-field">
          <span>Policy Content</span>
          <RichTextEditor
            value={draft.contentHtml || ""}
            onChange={(value) => updateActiveDraft("contentHtml", value)}
            placeholder="Write your policy content here..."
          />
        </div>

        <div className="we-policy-field">
          <span>Banner Image URL</span>
          <input
            type="text"
            maxLength={1000}
            value={draft.bannerImageUrl || ""}
            onChange={(event) =>
              updateActiveDraft("bannerImageUrl", event.target.value)
            }
            placeholder="/uploads/your-policy-banner.jpg"
          />
          <small>
            Media Library selection will be connected when the shared Media
            Library is implemented. For now, enter an existing valid image URL.
          </small>
        </div>

        {draftBannerUrl && (
          <div className="we-policy-banner-preview">
            <span>Draft banner preview</span>
            <img src={draftBannerUrl} alt="Policy draft banner" />
          </div>
        )}

        {publishedBannerUrl && (
          <div className="we-policy-published-info">
            <FiGlobe />
            A published version exists. Saving a new draft does not change
            the currently published policy.
          </div>
        )}

        {activePolicy.publishedAt && (
          <p className="we-policy-published-date">
            Last published:{" "}
            {new Date(activePolicy.publishedAt).toLocaleString()}
          </p>
        )}

        <div className="we-policy-actions">
          <button
            type="button"
            className="we-policy-preview-button"
            onClick={() => setShowPreview(true)}
            disabled={saving || publishing}
          >
            <FiEye />
            Preview Draft
          </button>

          <button
            type="button"
            className="we-policy-save-button"
            onClick={handleSaveDraft}
            disabled={saving || publishing}
          >
            {saving ? (
              <FiRefreshCw className="we-policies-spin" />
            ) : (
              <FiSave />
            )}
            {saving ? "Saving..." : "Save Draft"}
          </button>

          <button
            type="button"
            className="we-policy-publish-button"
            onClick={handlePublish}
            disabled={saving || publishing || !activePolicy._id}
          >
            {publishing ? (
              <FiRefreshCw className="we-policies-spin" />
            ) : (
              <FiUpload />
            )}
            {publishing ? "Publishing..." : "Publish Policy"}
          </button>
        </div>
      </div>

      {showPreview && (
        <WebsitePolicyPreviewModal
          policyType={activeType}
          policy={draft}
          onClose={() => setShowPreview(false)}
        />
      )}
    </div>
  );
}
