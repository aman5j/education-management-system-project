
import SiteSettings from "../models/SiteSettings.js";
import SiteFavicon from "../models/SiteFavicon.js";
import crypto from "crypto";

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getInstituteId = (req) =>
  req.institute?.instituteId || null;

const normalizeText = (value) =>
  typeof value === "string" ? value.trim() : null;

// ADMIN: GET SITE SETTINGS
export const getSiteSettings = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(
        res,
        400,
        "Institute context is required."
      );
    }

    const settings = await SiteSettings.findOne({
      instituteId,
    }).lean();

    return res.status(200).json({
      success: true,
      data: {
        settings: {
          siteTitle: settings?.siteTitle || "",
          siteDescription: settings?.siteDescription || "",
          faviconUrl: settings?.faviconUrl || "",
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: UPDATE SITE SETTINGS
export const updateSiteSettings = async (req, res, next) => {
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
    const updates = {};

    if (Object.hasOwn(body, "siteTitle")) {
      const siteTitle = normalizeText(body.siteTitle);

      if (siteTitle === null) {
        return sendError(
          res,
          400,
          "Site title must be text."
        );
      }

      if (siteTitle.length > 150) {
        return sendError(
          res,
          400,
          "Site title cannot exceed 150 characters."
        );
      }

      updates.siteTitle = siteTitle;
    }

    if (Object.hasOwn(body, "siteDescription")) {
      const siteDescription = normalizeText(
        body.siteDescription
      );

      if (siteDescription === null) {
        return sendError(
          res,
          400,
          "Site description must be text."
        );
      }

      if (siteDescription.length > 320) {
        return sendError(
          res,
          400,
          "Site description cannot exceed 320 characters."
        );
      }

      updates.siteDescription = siteDescription;
    }

    if (Object.keys(updates).length === 0) {
      return sendError(
        res,
        400,
        "Provide at least one supported site setting."
      );
    }

    updates.updatedBy = req.user._id;

    const settings = await SiteSettings.findOneAndUpdate(
      { instituteId },
      {
        $set: updates,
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
    ).lean();

    return res.status(200).json({
      success: true,
      message: "Site settings saved successfully.",
      data: {
        settings: {
          siteTitle: settings.siteTitle || "",
          siteDescription: settings.siteDescription || "",
          faviconUrl: settings.faviconUrl || "",
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// PUBLIC: GET SITE SETTINGS FOR RESOLVED INSTITUTE
export const getPublicSiteSettings = async (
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

    const settings = await SiteSettings.findOne({
      instituteId,
    })
      .select("siteTitle siteDescription faviconUrl")
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        siteSettings: {
          siteTitle:
            settings?.siteTitle ||
            req.institute?.name ||
            "",
          siteDescription:
            settings?.siteDescription || "",
          faviconUrl: settings?.faviconUrl || "",
        },
      },
    });
  } catch (error) {
    next(error);
  }
};




const detectFaviconType = (buffer) => {
  if (!Buffer.isBuffer(buffer)) return null;

  // PNG signature
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    )
  ) {
    return "image/png";
  }

  // ICO signature
  if (
    buffer.length >= 6 &&
    buffer[0] === 0x00 &&
    buffer[1] === 0x00 &&
    buffer[2] === 0x01 &&
    buffer[3] === 0x00
  ) {
    return "image/x-icon";
  }

  return null;
};

// ADMIN: UPLOAD FAVICON
export const uploadSiteFavicon = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 400, "Institute context is required.");
    }

    if (!req.file?.buffer) {
      return sendError(res, 400, "Please select a favicon file.");
    }

    const contentType = detectFaviconType(req.file.buffer);

    if (!contentType) {
      return sendError(
        res,
        400,
        "The selected file is not a valid PNG or ICO favicon."
      );
    }

    const version = crypto.randomUUID();

    await SiteFavicon.create({
      instituteId,
      version,
      contentType,
      data: req.file.buffer,
      size: req.file.buffer.length,
      updatedBy: req.user._id,
    });

    const faviconUrl =
      `/api/website-site-settings/favicon/${version}`;

    const settings = await SiteSettings.findOneAndUpdate(
      { instituteId },
      {
        $set: {
          faviconUrl,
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
    ).lean();

    // Keep the latest five favicon versions for cache-safe updates.
    const olderFavicons = await SiteFavicon.find({
      instituteId,
      version: { $ne: version },
    })
      .sort({ createdAt: -1 })
      .skip(4)
      .select("_id")
      .lean();

    if (olderFavicons.length) {
      await SiteFavicon.deleteMany({
        instituteId,
        _id: {
          $in: olderFavicons.map((item) => item._id),
        },
      });
    }

    return res.status(200).json({
      success: true,
      message: "Website favicon uploaded successfully.",
      data: {
        faviconUrl,
        settings: {
          siteTitle: settings.siteTitle || "",
          siteDescription: settings.siteDescription || "",
          faviconUrl,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// PUBLIC: SERVE INSTITUTE FAVICON
export const getSiteFavicon = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 400, "Institute context is required.");
    }

    const favicon = await SiteFavicon.findOne({
      instituteId,
      version: req.params.version,
    }).select("version contentType data size");

    if (!favicon) {
      return sendError(res, 404, "Website favicon not found.");
    }

    const imageBuffer = Buffer.isBuffer(favicon.data)
      ? favicon.data
      : Buffer.from(favicon.data || []);

    if (!imageBuffer.length) {
      return sendError(res, 500, "Favicon data is invalid.");
    }

    const etag = `"${favicon.version}"`;

    res.set({
      "Content-Type": favicon.contentType,
      "Content-Length": String(imageBuffer.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
    });

    if (req.headers["if-none-match"] === etag) {
      return res.status(304).end();
    }

    return res.status(200).end(imageBuffer);
  } catch (error) {
    next(error);
  }
};
