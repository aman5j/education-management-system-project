
import SiteSettings from "../models/SiteSettings.js";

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
