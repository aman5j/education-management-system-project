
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





// ============================================================================
// EXISTING CONTROLLER CODE ABOVE — KEEP UNCHANGED
// ============================================================================

// >>> START INSERTION: provisionPlatformInstitute controller & model checks <<<
const PROVISIONING_MODEL_NAMES = [
  "AlertNotice",
  "AlertNoticeDismissal",
  "Assignment",
  "AssignmentEvaluation",
  "AssignmentSubmission",
  "AssignmentSubmissionVersion",
  "Attendance",
  "Batch",
  "Category",
  "Certificate",
  "Course",
  "CourseEnquiry",
  "Exam",
  "ExamAccessRequest",
  "ExamResult",
  "Expense",
  "HallTicket",
  "InstituteLogo",
  "InstituteSettings",
  "LeaveRequest",
  "Note",
  "Notification",
  "Payment",
  "PracticeAttempt",
  "PracticeTest",
  "Role",
  "Student",
  "StudentAdmission",
  "Subject",
  "SupportCounter",
  "SupportMessage",
  "SupportTicket",
  "User",
  "WebsiteBannerImage",
  "WebsiteBannerSettings",
  "WebsiteCareerSettings",
  "WebsiteCategoryHighlightSettings",
  "WebsiteCertificateSectionSettings",
  "WebsiteContactSettings",
  "WebsiteCourseCategorySettings",
  "WebsiteFooterSettings",
  "WebsiteFreeVideoSettings",
  "WebsiteHeaderSettings",
  "WebsiteMenuSettings",
  "WebsitePartnerSettings",
  "WebsitePlacementSettings",
  "WebsiteStudyResourceSettings",
  "WebsiteTeamSettings",
  "WebsiteTestimonialSettings",
  "WebsiteTrendingCourseSettings",
];

// POST /api/platform/institutes/:id/provision
export const provisionPlatformInstitute = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const Institute = getInstituteModelInstance();

    const institute = await Institute.findById(id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    // The application models use the default Mongoose connection.
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        code: "APPLICATION_DATABASE_UNAVAILABLE",
        message: "Application database is not connected.",
      });
    }

    const instituteId = institute._id;
    const instituteIdString = String(instituteId);
    const checks = [];
    const failures = [];

    const addCheck = (name, passed, details = "") => {
      checks.push({ name, passed, details });

      if (!passed) {
        failures.push({ name, details });
      }
    };

    // 1. Verify institute registry data.
    addCheck(
      "Institute registry",
      Boolean(institute.name && institute.slug),
      "Institute name and slug must be configured."
    );

    addCheck(
      "Registered domain",
      Boolean(institute.domain && institute.domain.trim()),
      "A registered domain is required."
    );

    // 2. Verify an active Admin account exists for this institute.
    const User = (await import("../models/User.js")).default;

    const activeAdminCount = await User.countDocuments({
      instituteId,
      role: "admin",
      status: "active",
    });

    addCheck(
      "Active institute administrator",
      activeAdminCount > 0,
      `Found ${activeAdminCount} active Admin account(s). At least one is required.`
    );

    // 3. Verify all institute-owned models and their records.
    const modelResults = [];

    for (const modelName of PROVISIONING_MODEL_NAMES) {
      try {
        const imported = await import(`../models/${modelName}.js`);
        const Model = imported.default;

        if (!Model?.schema || !Model?.countDocuments) {
          throw new Error("Invalid Mongoose model export.");
        }

        const ownershipPath = Model.schema.path("instituteId");

        if (!ownershipPath || ownershipPath.instance !== "ObjectId") {
          throw new Error(
            "Missing instituteId ObjectId schema field."
          );
        }

        const missingFilter = {
          $or: [
            { instituteId: { $exists: false } },
            { instituteId: null },
          ],
        };

        const [total, missing, assigned, distinctIds] =
          await Promise.all([
            Model.countDocuments({}),
            Model.countDocuments(missingFilter),
            Model.countDocuments({ instituteId }),
            Model.distinct("instituteId", {
              instituteId: { $exists: true, $ne: null },
            }),
          ]);

        const knownInstituteIds = await Institute.distinct("_id", {
          _id: { $in: distinctIds },
        });

        const knownInstituteIdSet = new Set(
          knownInstituteIds.map((value) => String(value))
        );

        const unknownIds = distinctIds.filter(
          (value) => !knownInstituteIdSet.has(String(value))
        );

        const unknownCount = unknownIds.length
          ? await Model.countDocuments({
              instituteId: { $in: unknownIds },
            })
          : 0;

        const passed = missing === 0 && unknownCount === 0;

        modelResults.push({
          model: modelName,
          total,
          assigned,
          missing,
          unknown: unknownCount,
          passed,
        });

        if (!passed) {
          failures.push({
            name: modelName,
            details: `Missing ownership: ${missing}; unknown ownership: ${unknownCount}.`,
          });
        }
      } catch (error) {
        modelResults.push({
          model: modelName,
          passed: false,
          error: error.message,
        });

        failures.push({
          name: modelName,
          details: error.message,
        });
      }
    }

    addCheck(
      "All 50 institute-owned models",
      modelResults.length === 50 &&
        modelResults.every((item) => item.passed),
      `${modelResults.filter((item) => item.passed).length}/50 models passed.`
    );

    // 4. Never mark ready if any validation failed.
    if (failures.length > 0) {
      return res.status(409).json({
        success: false,
        code: "INSTITUTE_PROVISIONING_VALIDATION_FAILED",
        message:
          "Institute provisioning checks failed. The institute has not been marked ready.",
        data: {
          instituteId: instituteIdString,
          currentStatus: institute.status,
          currentProvisioningStatus: institute.provisioningStatus,
          checks,
          modelResults,
          failures,
        },
      });
    }

    // 5. Mark provisioning ready, but do NOT activate the institute.
    institute.provisioningStatus = "ready";
    institute.provisionedAt = new Date();

    await institute.save();

    return res.status(200).json({
      success: true,
      message:
        "Institute provisioning completed. The institute is ready for activation.",
      data: {
        institute: serializeInstitute(institute),
        checks,
        modelCount: modelResults.length,
      },
    });
  } catch (error) {
    return next(error);
  }
};
// >>> END INSERTION: provisionPlatformInstitute controller & model checks <<<