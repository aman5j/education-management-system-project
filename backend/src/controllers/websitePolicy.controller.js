
import sanitizeHtml from "sanitize-html";

import WebsitePolicy from "../models/WebsitePolicy.js";

const POLICY_DEFAULTS = {
  "privacy-policy": {
    title: "Privacy Policy",
  },
  "terms-and-conditions": {
    title: "Terms & Conditions",
  },
  "refund-policy": {
    title: "Refund Policy",
  },
};

const POLICY_TYPES = Object.keys(POLICY_DEFAULTS);

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getInstituteId = (req) =>
  req.institute?.instituteId || null;

const isValidPolicyType = (policyType) =>
  POLICY_TYPES.includes(policyType);

const sanitizePolicyHtml = (html) =>
  sanitizeHtml(html, {
    allowedTags: [
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "p",
      "div",
      "span",
      "br",
      "hr",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "s",
      "strike",
      "blockquote",
      "pre",
      "code",
      "ol",
      "ul",
      "li",
      "a",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "sub",
      "sup",
    ],

    allowedAttributes: {
      "*": ["style"],
      a: ["href", "target", "rel"],
      th: ["colspan", "rowspan"],
      td: ["colspan", "rowspan"],
    },

    allowedStyles: {
      "*": {
        color: [
          /^#[0-9a-fA-F]{3,8}$/,
          /^rgb\([0-9\s.,%]+\)$/,
          /^rgba\([0-9\s.,%]+\)$/,
          /^[a-zA-Z]+$/,
        ],
        "background-color": [
          /^#[0-9a-fA-F]{3,8}$/,
          /^rgb\([0-9\s.,%]+\)$/,
          /^rgba\([0-9\s.,%]+\)$/,
          /^[a-zA-Z]+$/,
        ],
        "text-align": [
          /^(left|right|center|justify)$/,
        ],
        "font-size": [
          /^\d+(\.\d+)?(px|pt|em|rem|%)$/,
        ],
        "font-family": [
          /^[a-zA-Z0-9\s,"'-]+$/,
        ],
        "font-weight": [
          /^(normal|bold|[1-9]00)$/,
        ],
        "font-style": [
          /^(normal|italic|oblique)$/,
        ],
        "text-decoration": [
          /^(none|underline|line-through)$/,
        ],
      },
    },

    allowedSchemes: [
      "http",
      "https",
      "mailto",
      "tel",
    ],

    allowedSchemesByTag: {
      a: ["http", "https", "mailto", "tel"],
    },

    allowProtocolRelative: false,
  });

const isValidBannerUrl = (value) => {
  if (typeof value !== "string") {
    return false;
  }

  const url = value.trim();

  if (!url) {
    return true;
  }

  if (
    url.length > 1000 ||
    url.startsWith("//") ||
    /[\u0000-\u001f]/.test(url)
  ) {
    return false;
  }

  // Allow application-relative image paths.
  if (url.startsWith("/")) {
    return true;
  }

  try {
    const parsed = new URL(url);

    return (
      ["http:", "https:"].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
};

const getOrCreatePolicy = async (
  instituteId,
  policyType
) => {
  const defaultPolicy = POLICY_DEFAULTS[policyType];

  return WebsitePolicy.findOneAndUpdate(
    {
      instituteId,
      policyType,
    },
    {
      $setOnInsert: {
        instituteId,
        policyType,
        draft: {
          title: defaultPolicy.title,
          contentHtml: "",
          bannerImageUrl: "",
        },
        published: null,
        isPublished: false,
        publishedAt: null,
      },
    },
    {
      new: true,
      upsert: true,
      runValidators: true,
      setDefaultsOnInsert: true,
    }
  );
};

// ADMIN: GET ALL THREE POLICIES
export const getWebsitePolicies = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(
        res,
        400,
        "Institute context is required."
      );
    }

    const policies = await Promise.all(
      POLICY_TYPES.map((policyType) =>
        getOrCreatePolicy(instituteId, policyType)
      )
    );

    return res.status(200).json({
      success: true,
      data: {
        policies,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: SAVE POLICY DRAFT
export const saveWebsitePolicyDraft = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);
    const { policyType } = req.params;
    const body = req.body || {};

    if (!instituteId) {
      return sendError(
        res,
        400,
        "Institute context is required."
      );
    }

    if (!isValidPolicyType(policyType)) {
      return sendError(
        res,
        400,
        "Invalid policy type."
      );
    }

    const title =
      typeof body.title === "string"
        ? body.title.trim()
        : "";

    if (!title || title.length > 150) {
      return sendError(
        res,
        400,
        "Policy title is required and cannot exceed 150 characters."
      );
    }

    if (typeof body.contentHtml !== "string") {
      return sendError(
        res,
        400,
        "Policy content must be valid HTML text."
      );
    }

    if (body.contentHtml.length > 200000) {
      return sendError(
        res,
        400,
        "Policy content cannot exceed 200000 characters."
      );
    }

    const bannerImageUrl =
      body.bannerImageUrl === undefined
        ? ""
        : body.bannerImageUrl;

    if (!isValidBannerUrl(bannerImageUrl)) {
      return sendError(
        res,
        400,
        "Enter a valid HTTP, HTTPS or application-relative banner image URL."
      );
    }

    const contentHtml = sanitizePolicyHtml(
      body.contentHtml
    );

    const policy = await WebsitePolicy.findOneAndUpdate(
      {
        instituteId,
        policyType,
      },
      {
        $set: {
          draft: {
            title,
            contentHtml,
            bannerImageUrl: bannerImageUrl.trim(),
          },
          updatedBy: req.user._id,
        },
        $setOnInsert: {
          instituteId,
          policyType,
          isPublished: false,
          published: null,
          publishedAt: null,
        },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      }
    );

    return res.status(200).json({
      success: true,
      message: "Policy draft saved successfully.",
      data: {
        policy,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: PUBLISH POLICY
export const publishWebsitePolicy = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);
    const { policyType } = req.params;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "Institute context is required."
      );
    }

    if (!isValidPolicyType(policyType)) {
      return sendError(
        res,
        400,
        "Invalid policy type."
      );
    }

    const policy = await WebsitePolicy.findOne({
      instituteId,
      policyType,
    });

    if (!policy) {
      return sendError(
        res,
        404,
        "Save the policy draft before publishing."
      );
    }

    const draft = policy.draft;

    if (
      !draft?.title?.trim() ||
      !draft?.contentHtml?.replace(/<[^>]*>/g, "").trim()
    ) {
      return sendError(
        res,
        400,
        "Add policy content before publishing."
      );
    }

    // Publish an immutable snapshot of the current draft.
    // Later draft changes will not change this published version.
    policy.published = {
      title: draft.title,
      contentHtml: sanitizePolicyHtml(
        draft.contentHtml
      ),
      bannerImageUrl: draft.bannerImageUrl || "",
    };

    policy.isPublished = true;
    policy.publishedAt = new Date();
    policy.updatedBy = req.user._id;

    await policy.save();

    return res.status(200).json({
      success: true,
      message: "Policy published successfully.",
      data: {
        policy,
      },
    });
  } catch (error) {
    next(error);
  }
};

// PUBLIC: GET PUBLISHED POLICY ONLY
export const getPublicWebsitePolicy = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);
    const { policyType } = req.params;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "Institute context is required."
      );
    }

    if (!isValidPolicyType(policyType)) {
      return sendError(
        res,
        400,
        "Invalid policy type."
      );
    }

    const policy = await WebsitePolicy.findOne({
      instituteId,
      policyType,
      isPublished: true,
    })
      .select(
        "policyType published publishedAt"
      )
      .lean();

    if (!policy?.published) {
      return sendError(
        res,
        404,
        "This policy has not been published."
      );
    }

    return res.status(200).json({
      success: true,
      data: {
        policy: {
          policyType: policy.policyType,
          title: policy.published.title,
          contentHtml: sanitizePolicyHtml(
            policy.published.contentHtml
          ),
          bannerImageUrl:
            policy.published.bannerImageUrl || "",
          publishedAt: policy.publishedAt,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};
