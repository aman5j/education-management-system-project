
import crypto from "crypto";
import sanitizeHtml from "sanitize-html";

import WebsiteAboutSectionSettings from "../models/WebsiteAboutSectionSettings.js";
import WebsiteBannerImage from "../models/WebsiteBannerImage.js";
import { isWebsiteEditorImageReferenced } from "../utils/websiteEditorImageReferences.js";

const TAB_KEYS = ["mission", "vision", "core-values"];

const DEFAULT_TABS = [
  {
    key: "mission",
    label: "Mission",
    contentHtml: "",
  },
  {
    key: "vision",
    label: "Vision",
    contentHtml: "",
  },
  {
    key: "core-values",
    label: "Core Values",
    contentHtml: "",
  },
];

const IMAGE_URL_PREFIX = "/api/website-editor/banner-image/";

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getInstituteId = (req) =>
  req.institute?.instituteId || null;

const sanitizeAboutHtml = (html) =>
  sanitizeHtml(html, {
    allowedTags: [
      "h1", "h2", "h3", "h4", "h5", "h6",
      "p", "div", "span", "br", "hr",
      "strong", "b", "em", "i", "u", "s",
      "strike", "blockquote", "pre", "code",
      "ol", "ul", "li", "a",
      "table", "thead", "tbody", "tr", "th", "td",
      "sub", "sup",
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
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: {
      a: ["http", "https", "mailto", "tel"],
    },
    allowProtocolRelative: false,
  });

const getOrCreateSettings = async (instituteId) => {
  return WebsiteAboutSectionSettings.findOneAndUpdate(
    { instituteId },
    {
      $setOnInsert: {
        instituteId,
        tabs: DEFAULT_TABS,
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

const normalizeText = (value, fieldName, maxLength) => {
  if (typeof value !== "string") {
    throw new Error(`${fieldName} must be text.`);
  }

  const normalized = value.trim();

  if (normalized.length > maxLength) {
    throw new Error(
      `${fieldName} cannot exceed ${maxLength} characters.`
    );
  }

  return normalized;
};

const validateImagePair = (
  imageUrl,
  imageVersion,
  imageName
) => {
  if (
    (imageUrl && !imageVersion) ||
    (!imageUrl && imageVersion)
  ) {
    throw new Error(
      `${imageName} is incomplete. Please upload the image again.`
    );
  }

  if (
    imageVersion &&
    (
      imageVersion.length > 100 ||
      imageUrl !== `${IMAGE_URL_PREFIX}${imageVersion}`
    )
  ) {
    throw new Error(
      `${imageName} is invalid. Please upload it again.`
    );
  }
};

const validateStoredImages = async (
  instituteId,
  versions
) => {
  const uniqueVersions = [...new Set(versions.filter(Boolean))];

  if (!uniqueVersions.length) return;

  const images = await WebsiteBannerImage.find({
    instituteId,
    version: { $in: uniqueVersions },
  })
    .select("version")
    .lean();

  if (images.length !== uniqueVersions.length) {
    throw new Error(
      "One or more About Section images were not found. Please upload them again."
    );
  }
};

const getPublicSettingsPayload = (settings) => ({
  isVisible: settings.isVisible,
  eyebrow: settings.eyebrow,
  title: settings.title,
  description: settings.description,
  tabs: settings.tabs,
  primaryImageUrl: settings.primaryImageUrl,
  primaryImageVersion: settings.primaryImageVersion,
  secondaryImageUrl: settings.secondaryImageUrl,
  secondaryImageVersion: settings.secondaryImageVersion,
  secondaryImageDescription:
    settings.secondaryImageDescription,
  experienceValue: settings.experienceValue,
  experienceSuffix: settings.experienceSuffix,
  experienceLabel: settings.experienceLabel,
});

// ADMIN: GET ABOUT SECTION SETTINGS
export const getWebsiteAboutSection = async (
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

    const settings = await getOrCreateSettings(instituteId);

    return res.status(200).json({
      success: true,
      data: { settings },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: UPDATE ABOUT SECTION SETTINGS
export const updateWebsiteAboutSection = async (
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

    const body = req.body || {};

    if (typeof body.isVisible !== "boolean") {
      return sendError(
        res,
        400,
        "About Section visibility must be a boolean value."
      );
    }

    if (!Array.isArray(body.tabs) || body.tabs.length !== 3) {
      return sendError(
        res,
        400,
        "About Section must contain exactly three tabs."
      );
    }

    const tabs = [];

    for (let index = 0; index < TAB_KEYS.length; index += 1) {
      const tab = body.tabs[index];

      if (!tab || tab.key !== TAB_KEYS[index]) {
        return sendError(
          res,
          400,
          "About Section tabs must be Mission, Vision and Core Values in the correct order."
        );
      }

      const label = normalizeText(
        tab.label,
        "Tab label",
        60
      );

      if (!label) {
        return sendError(
          res,
          400,
          "Every About Section tab needs a label."
        );
      }

      if (
        typeof tab.contentHtml !== "string" ||
        tab.contentHtml.length > 200000
      ) {
        return sendError(
          res,
          400,
          "Tab content must be valid HTML text and cannot exceed 200000 characters."
        );
      }

      tabs.push({
        key: TAB_KEYS[index],
        label,
        contentHtml: sanitizeAboutHtml(tab.contentHtml),
      });
    }

    const eyebrow = normalizeText(
      body.eyebrow,
      "Section label",
      100
    );

    const title = normalizeText(
      body.title,
      "About Section title",
      180
    );

    const description = normalizeText(
      body.description,
      "About Section description",
      2000
    );

    const primaryImageUrl = normalizeText(
      body.primaryImageUrl,
      "Primary image URL",
      1000
    );

    const primaryImageVersion = normalizeText(
      body.primaryImageVersion,
      "Primary image version",
      100
    );

    const secondaryImageUrl = normalizeText(
      body.secondaryImageUrl,
      "Secondary image URL",
      1000
    );

    const secondaryImageVersion = normalizeText(
      body.secondaryImageVersion,
      "Secondary image version",
      100
    );

    const secondaryImageDescription = normalizeText(
      body.secondaryImageDescription,
      "Secondary image description",
      1000
    );

    validateImagePair(
      primaryImageUrl,
      primaryImageVersion,
      "Primary image"
    );

    validateImagePair(
      secondaryImageUrl,
      secondaryImageVersion,
      "Secondary image"
    );

    await validateStoredImages(instituteId, [
      primaryImageVersion,
      secondaryImageVersion,
    ]);

    const experienceValue = Number(body.experienceValue);

    if (
      !Number.isInteger(experienceValue) ||
      experienceValue < 0 ||
      experienceValue > 100
    ) {
      return sendError(
        res,
        400,
        "Experience value must be a whole number between 0 and 100."
      );
    }

    const experienceSuffix = normalizeText(
      body.experienceSuffix,
      "Experience suffix",
      20
    );

    const experienceLabel = normalizeText(
      body.experienceLabel,
      "Experience label",
      100
    );

    const previousSettings = await getOrCreateSettings(instituteId);

    const previousVersions = [
      previousSettings.primaryImageVersion,
      previousSettings.secondaryImageVersion,
    ].filter(Boolean);

    const nextVersions = [
      primaryImageVersion,
      secondaryImageVersion,
    ].filter(Boolean);

    const settings = await WebsiteAboutSectionSettings.findOneAndUpdate(
      { instituteId },
      {
        $set: {
          isVisible: body.isVisible,
          eyebrow,
          title,
          description,
          tabs,
          primaryImageUrl,
          primaryImageVersion,
          secondaryImageUrl,
          secondaryImageVersion,
          secondaryImageDescription,
          experienceValue,
          experienceSuffix,
          experienceLabel,
          updatedBy: req.user._id,
        },
        $setOnInsert: {
          instituteId,
        },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      }
    );

    // Remove old images only after the settings update succeeds.
    const obsoleteVersions = [
      ...new Set(
        previousVersions.filter(
          (version) => !nextVersions.includes(version)
        )
      ),
    ];

    for (const version of obsoleteVersions) {
      try {
        const stillReferenced =
          await isWebsiteEditorImageReferenced(
            instituteId,
            version
          );

        if (!stillReferenced) {
          await WebsiteBannerImage.deleteOne({
            instituteId,
            version,
          });
        }
        } catch (error) {
            const validationMessages = [
            "must be text",
            "cannot exceed",
            "is incomplete",
            "is invalid",
            "not found. Please upload",
            ];

            if (
            validationMessages.some((message) =>
                error.message?.includes(message)
            )
            ) {
            return sendError(res, 400, error.message);
            }

            next(error);
        }
    }

    return res.status(200).json({
      success: true,
      message: "About Section settings saved successfully.",
      data: { settings },
    });
  } catch (error) {
    if (
      error.message?.includes("must be text") ||
      error.message?.includes("cannot exceed") ||
      error.message?.includes("is incomplete") ||
      error.message?.includes("is invalid")
    ) {
      return sendError(res, 400, error.message);
    }

    next(error);
  }
};

// PUBLIC: GET ABOUT SECTION SETTINGS
export const getPublicWebsiteAboutSection = async (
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

    const settings = await WebsiteAboutSectionSettings.findOne({
      instituteId,
    })
      .select(
        "isVisible eyebrow title description tabs primaryImageUrl primaryImageVersion secondaryImageUrl secondaryImageVersion secondaryImageDescription experienceValue experienceSuffix experienceLabel"
      )
      .lean();

    if (!settings) {
      return res.status(200).json({
        success: true,
        data: {
          settings: {
            isVisible: false,
            eyebrow: "ABOUT US",
            title: "",
            description: "",
            tabs: DEFAULT_TABS,
            primaryImageUrl: "",
            primaryImageVersion: "",
            secondaryImageUrl: "",
            secondaryImageVersion: "",
            secondaryImageDescription: "",
            experienceValue: 0,
            experienceSuffix: "+",
            experienceLabel: "Years of Experience",
          },
        },
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        settings: getPublicSettingsPayload(settings),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: UPLOAD PRIMARY OR SECONDARY ABOUT IMAGE
export const uploadWebsiteAboutSectionImage = async (
  req,
  res,
  next
) => {
  let createdImage = null;

  try {
    const instituteId = getInstituteId(req);
    const imageKey = String(req.params.imageKey || "");

    if (!instituteId) {
      return sendError(
        res,
        400,
        "Institute context is required."
      );
    }

    if (!["primary", "secondary"].includes(imageKey)) {
      return sendError(
        res,
        400,
        "Invalid About Section image type."
      );
    }

    if (!req.file?.buffer) {
      return sendError(
        res,
        400,
        "Please select an About Section image."
      );
    }

    const buffer = req.file.buffer;
    let contentType = null;

    if (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
      )
    ) {
      contentType = "image/png";
    } else if (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    ) {
      contentType = "image/jpeg";
    } else if (
      buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    ) {
      contentType = "image/webp";
    }

    if (!contentType || contentType !== req.file.mimetype) {
      return sendError(
        res,
        400,
        "Choose a valid JPG, PNG or WEBP image."
      );
    }

    const version = crypto.randomUUID();

    createdImage = await WebsiteBannerImage.create({
      instituteId,
      version,
      contentType,
      data: buffer,
      size: buffer.length,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "About Section image uploaded successfully.",
      data: {
        imageKey,
        imageUrl: `${IMAGE_URL_PREFIX}${version}`,
        imageVersion: version,
      },
    });
  } catch (error) {
    if (createdImage?.version) {
      await WebsiteBannerImage.deleteOne({
        instituteId: req.institute?.instituteId,
        version: createdImage.version,
      }).catch(() => {});
    }

    next(error);
  }
};
