
import mongoose from "mongoose";

import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";

const getInstituteModelInstance = () => {
  return getInstituteModel(getPlatformConnection());
};

const slugify = (value) => {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
};

const escapeRegex = (value) => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const validDomain = (domain) => {
  if (!domain) return true;

  // Hostname only. No protocol, path, port, or spaces.
  return /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(
    domain
  );
};

const serializeInstitute = (institute) => ({
  _id: institute._id,
  name: institute.name,
  slug: institute.slug,
  contactEmail: institute.contactEmail,
  phone: institute.phone || "",
  databaseName: institute.databaseName,
  domain: institute.domain || "",
  status: institute.status,
  provisioningStatus: institute.provisioningStatus,
  provisionedAt: institute.provisionedAt || null,
  createdAt: institute.createdAt,
  updatedAt: institute.updatedAt,
});

// GET /api/platform/institutes
export const listPlatformInstitutes = async (req, res, next) => {
  try {
    const Institute = getInstituteModelInstance();

    const {
      search = "",
      status = "",
      provisioningStatus = "",
      page = "1",
      limit = "10",
      sortOrder = "desc",
    } = req.query;

    const pageNumber = Math.max(
      Number.parseInt(page, 10) || 1,
      1
    );

    const limitNumber = Math.min(
      Math.max(Number.parseInt(limit, 10) || 10, 1),
      100
    );

    const filter = {};

    if (status) {
      const allowed = ["active", "suspended", "deactivated"];

      if (!allowed.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid institute status filter.",
        });
      }

      filter.status = status;
    }

    if (provisioningStatus) {
      const allowed = [
        "pending",
        "provisioning",
        "ready",
        "failed",
      ];

      if (!allowed.includes(provisioningStatus)) {
        return res.status(400).json({
          success: false,
          message: "Invalid provisioning status filter.",
        });
      }

      filter.provisioningStatus = provisioningStatus;
    }

    if (typeof search === "string" && search.trim()) {
      const regex = new RegExp(
        escapeRegex(search.trim()),
        "i"
      );

      filter.$or = [
        { name: regex },
        { slug: regex },
        { contactEmail: regex },
        { domain: regex },
      ];
    }

    const direction = sortOrder === "asc" ? 1 : -1;

    const [institutes, total] = await Promise.all([
      Institute.find(filter)
        .sort({ createdAt: direction, _id: direction })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean(),

      Institute.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        institutes: institutes.map(serializeInstitute),
        pagination: {
          page: pageNumber,
          limit: limitNumber,
          total,
          totalPages: Math.ceil(total / limitNumber),
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

// GET /api/platform/institutes/:id
export const getPlatformInstitute = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const Institute = getInstituteModelInstance();

    const institute = await Institute.findById(
      req.params.id
    ).lean();

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        institute: serializeInstitute(institute),
      },
    });
  } catch (error) {
    return next(error);
  }
};

// POST /api/platform/institutes
export const createPlatformInstitute = async (req, res, next) => {
  try {
    const Institute = getInstituteModelInstance();

    const name =
      typeof req.body.name === "string"
        ? req.body.name.trim()
        : "";

    const contactEmail =
      typeof req.body.contactEmail === "string"
        ? req.body.contactEmail.trim().toLowerCase()
        : "";

    const phone =
      typeof req.body.phone === "string"
        ? req.body.phone.trim()
        : "";

    const domain =
      typeof req.body.domain === "string"
        ? req.body.domain.trim().toLowerCase()
        : "";

    const requestedSlug =
      typeof req.body.slug === "string"
        ? req.body.slug.trim()
        : "";

    if (!name || name.length < 2 || name.length > 150) {
      return res.status(400).json({
        success: false,
        message: "Institute name must contain 2–150 characters.",
      });
    }

    if (
      !contactEmail ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid institute contact email.",
      });
    }

    if (phone.length > 25) {
      return res.status(400).json({
        success: false,
        message: "Phone number cannot exceed 25 characters.",
      });
    }

    if (!validDomain(domain)) {
      return res.status(400).json({
        success: false,
        message:
          "Enter a valid hostname without https:// or a path.",
      });
    }

    const slug = slugify(requestedSlug || name);

    if (!slug) {
      return res.status(400).json({
        success: false,
        message: "A valid institute slug could not be generated.",
      });
    }

    if (slug.length > 150) {
      return res.status(400).json({
        success: false,
        message: "Institute slug cannot exceed 150 characters.",
      });
    }

    const existing = await Institute.findOne({
      $or: [
        { slug },
        { contactEmail },
      ],
    })
      .select("_id slug contactEmail")
      .lean();

    if (existing) {
      return res.status(409).json({
        success: false,
        message:
          existing.slug === slug
            ? "An institute with this slug already exists."
            : "An institute with this contact email already exists.",
      });
    }

    // Generate a stable registry ID first.
    // The databaseName field is retained for legacy schema compatibility.
    // This does NOT create a separate MongoDB database.
    const instituteId = new mongoose.Types.ObjectId();

    const institute = await Institute.create({
      _id: instituteId,
      name,
      slug,
      contactEmail,
      phone,
      domain,
      databaseName: `ems_institute_${instituteId.toString()}`,

      // New institutes stay unavailable until provisioning is completed.
      status: "suspended",
      provisioningStatus: "pending",
      provisionedAt: null,
    });

    return res.status(201).json({
      success: true,
      message:
        "Institute registered successfully. Provisioning is pending.",
      data: {
        institute: serializeInstitute(institute),
      },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "An institute with the same unique slug or database identifier already exists.",
      });
    }

    return next(error);
  }
};

// PUT /api/platform/institutes/:id
export const updatePlatformInstitute = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const Institute = getInstituteModelInstance();

    const institute = await Institute.findById(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    const allowedFields = [
      "name",
      "slug",
      "contactEmail",
      "phone",
      "domain",
    ];

    for (const field of Object.keys(req.body || {})) {
      if (!allowedFields.includes(field)) {
        return res.status(400).json({
          success: false,
          message: `Field '${field}' cannot be updated through this endpoint.`,
        });
      }
    }

    if (req.body.name !== undefined) {
      const value = String(req.body.name).trim();

      if (value.length < 2 || value.length > 150) {
        return res.status(400).json({
          success: false,
          message: "Institute name must contain 2–150 characters.",
        });
      }

      institute.name = value;
    }

    if (req.body.slug !== undefined) {
      const value = slugify(req.body.slug);

      if (!value || value.length > 150) {
        return res.status(400).json({
          success: false,
          message: "Enter a valid institute slug.",
        });
      }

      institute.slug = value;
    }

    if (req.body.contactEmail !== undefined) {
      const value = String(req.body.contactEmail)
        .trim()
        .toLowerCase();

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        return res.status(400).json({
          success: false,
          message: "Enter a valid contact email.",
        });
      }

      institute.contactEmail = value;
    }

    if (req.body.phone !== undefined) {
      const value = String(req.body.phone).trim();

      if (value.length > 25) {
        return res.status(400).json({
          success: false,
          message: "Phone number cannot exceed 25 characters.",
        });
      }

      institute.phone = value;
    }

    if (req.body.domain !== undefined) {
      const value = String(req.body.domain)
        .trim()
        .toLowerCase();

      if (!validDomain(value)) {
        return res.status(400).json({
          success: false,
          message: "Enter a valid hostname.",
        });
      }

      institute.domain = value;
    }

    const duplicate = await Institute.findOne({
      _id: { $ne: institute._id },
      $or: [
        { slug: institute.slug },
        { contactEmail: institute.contactEmail },
      ],
    })
      .select("_id slug contactEmail")
      .lean();

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message:
          duplicate.slug === institute.slug
            ? "Another institute already uses this slug."
            : "Another institute already uses this contact email.",
      });
    }

    await institute.save();

    return res.status(200).json({
      success: true,
      message: "Institute details updated successfully.",
      data: {
        institute: serializeInstitute(institute),
      },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An institute with the same unique value already exists.",
      });
    }

    return next(error);
  }
};

// PATCH /api/platform/institutes/:id/status
export const updatePlatformInstituteStatus = async (
  req,
  res,
  next
) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const { status } = req.body || {};

    const allowedStatuses = [
      "active",
      "suspended",
      "deactivated",
    ];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute status.",
      });
    }

    const Institute = getInstituteModelInstance();

    const institute = await Institute.findById(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    // Do not activate an institute before provisioning is complete.
    if (
      status === "active" &&
      institute.provisioningStatus !== "ready"
    ) {
      return res.status(409).json({
        success: false,
        code: "INSTITUTE_PROVISIONING_NOT_READY",
        message:
          "Institute cannot be activated until provisioning status is ready.",
      });
    }

    institute.status = status;
    await institute.save();

    return res.status(200).json({
      success: true,
      message: `Institute ${status} successfully.`,
      data: {
        institute: serializeInstitute(institute),
      },
    });
  } catch (error) {
    return next(error);
  }
};
