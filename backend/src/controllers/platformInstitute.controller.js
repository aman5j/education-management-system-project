
import mongoose from "mongoose";

import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";
import getPlatformAuditLogModel from "../models/PlatformAuditLog.js";
import { detachCustomDomainFromNetlify } from "../services/netlifyDomain.service.js";
import {
  getInstituteFreeSubdomain,
  isReservedSlug,
  isValidSlugFormat,
  slugifyInstituteName,
  validateCustomDomainPolicy,
} from "../utils/instituteDomain.js";

const getInstituteModelInstance = () => {
  return getInstituteModel(getPlatformConnection());
};

const getAuditLogModelInstance = () => {
  return getPlatformAuditLogModel(getPlatformConnection());
};

const escapeRegex = (value) => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const duplicateKeyResponse = (error) => {
  const keyPattern = error?.keyPattern || {};
  const msg = String(error?.message || "");

  if (keyPattern.domain || msg.includes("uniq_institute_domain_nonempty")) {
    return {
      code: "INSTITUTE_DOMAIN_ALREADY_EXISTS",
      message: "This domain is already registered to another institute.",
    };
  }

  if (keyPattern.slug || msg.includes("slug_1")) {
    return {
      code: "INSTITUTE_SLUG_ALREADY_EXISTS",
      message: "An institute with this slug already exists.",
    };
  }

  if (keyPattern.contactEmail || msg.includes("contactEmail")) {
    return {
      code: "INSTITUTE_EMAIL_ALREADY_EXISTS",
      message: "An institute with this contact email already exists.",
    };
  }

  return {
    code: "INSTITUTE_DUPLICATE_VALUE",
    message:
      "An institute with the same unique slug, domain, or database identifier already exists.",
  };
};

const serializeInstitute = (institute) => {
  const subdomainInfo = getInstituteFreeSubdomain(institute.slug);
  const verificationStatus =
    institute.domainVerificationStatus || "not_started";
  const routingStatus = institute.domainRoutingStatus || "not_configured";
  const sslStatus = institute.domainSslStatus || "not_configured";

  return {
    _id: institute._id,
    name: institute.name,
    slug: institute.slug,
    ...subdomainInfo,
    contactEmail: institute.contactEmail,
    phone: institute.phone || "",
    databaseName: institute.databaseName,
    domain: institute.domain || "",
    domainVerificationStatus: verificationStatus,
    domainRoutingStatus: routingStatus,
    domainSslStatus: sslStatus,
    netlifySiteId: institute.netlifySiteId || "",
    netlifySiteDefaultDomain: institute.netlifySiteDefaultDomain || "",
    netlifyAttachStatus: institute.netlifyDomainAttachStatus || "not_attached",
    netlifySslStatus: institute.netlifySslStatus || "",
    netlifySslExpiresAt: institute.netlifySslExpiresAt || null,
    domainOperational: Boolean(
      institute.domain &&
        verificationStatus === "verified" &&
        routingStatus === "verified" &&
        sslStatus === "active"
    ),
    status: institute.status,
    provisioningStatus: institute.provisioningStatus,
    provisionedAt: institute.provisionedAt || null,
    provisioningFailureSummary:
      institute.provisioningFailureSummary || "",
    provisioningLastCheckedAt:
      institute.provisioningLastCheckedAt || null,
    createdAt: institute.createdAt,
    updatedAt: institute.updatedAt,
  };
};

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

    const domainPolicy = validateCustomDomainPolicy(domain);
    if (!domainPolicy.valid) {
      return res.status(400).json({
        success: false,
        code: domainPolicy.code,
        message: domainPolicy.message,
      });
    }

    const normalizedDomain = domainPolicy.normalized;
    const slug = slugifyInstituteName(requestedSlug || name);

    if (!isValidSlugFormat(slug)) {
      return res.status(400).json({
        success: false,
        message: slug.length > 150
          ? "Institute slug cannot exceed 150 characters."
          : "A valid institute slug could not be generated.",
      });
    }

    if (isReservedSlug(slug)) {
      return res.status(400).json({
        success: false,
        code: "RESERVED_INSTITUTE_SLUG",
        message: "This institute slug is reserved by the platform.",
      });
    }

    const duplicateConditions = [{ slug }, { contactEmail }];
    if (normalizedDomain) {
      duplicateConditions.push({ domain: normalizedDomain });
    }

    const existing = await Institute.findOne({
      $or: duplicateConditions,
    })
      .select("_id slug contactEmail domain")
      .lean();

    if (existing) {
      const isSlugDup = existing.slug === slug;
      const isDomainDup =
        normalizedDomain && existing.domain === normalizedDomain;

      return res.status(409).json({
        success: false,
        code: isSlugDup
          ? "INSTITUTE_SLUG_ALREADY_EXISTS"
          : isDomainDup
            ? "INSTITUTE_DOMAIN_ALREADY_EXISTS"
            : "INSTITUTE_EMAIL_ALREADY_EXISTS",
        message: isSlugDup
          ? "An institute with this slug already exists."
          : isDomainDup
            ? "This domain is already registered to another institute."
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
      domain: normalizedDomain,
      databaseName: `ems_institute_${instituteId.toString()}`,

      // New institutes stay unavailable until provisioning is completed.
      status: "suspended",
      provisioningStatus: "pending",
      provisionedAt: null,
    });

    if (normalizedDomain && req.platformUser?._id) {
      await getAuditLogModelInstance().create({
        instituteId: institute._id,
        actorId: req.platformUser._id,
        actorEmail: req.platformUser.email || "",
        domain: normalizedDomain,
        previousDomain: "",
        action: "domain_added",
        previousStatus: "not_started",
        newStatus: "not_started",
        details: `Custom domain ${normalizedDomain} registered during institute creation.`,
      });
    }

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
      const duplicateError = duplicateKeyResponse(error);
      return res.status(409).json({
        success: false,
        code: duplicateError.code,
        message: duplicateError.message,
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
      const value = slugifyInstituteName(req.body.slug);

      if (!isValidSlugFormat(value)) {
        return res.status(400).json({
          success: false,
          message: "Enter a valid institute slug.",
        });
      }

      if (isReservedSlug(value)) {
        return res.status(400).json({
          success: false,
          code: "RESERVED_INSTITUTE_SLUG",
          message: "This institute slug is reserved by the platform.",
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

    const previousDomain = institute.domain || "";
    const previousVerificationStatus =
      institute.domainVerificationStatus || "not_started";
    let domainChanged = false;
    let nextNormalizedDomain = previousDomain;

    if (req.body.domain !== undefined) {
      const value = String(req.body.domain)
        .trim()
        .toLowerCase();

      const domainPolicy = validateCustomDomainPolicy(value);
      if (!domainPolicy.valid) {
        return res.status(400).json({
          success: false,
          code: domainPolicy.code,
          message: domainPolicy.message,
        });
      }

      nextNormalizedDomain = domainPolicy.normalized;
      domainChanged = previousDomain !== nextNormalizedDomain;
    }

    const duplicateConditions = [
      { slug: institute.slug },
      { contactEmail: institute.contactEmail },
    ];
    if (nextNormalizedDomain) {
      duplicateConditions.push({ domain: nextNormalizedDomain });
    }

    const duplicate = await Institute.findOne({
      _id: { $ne: institute._id },
      $or: duplicateConditions,
    })
      .select("_id slug contactEmail domain")
      .lean();

    if (duplicate) {
      const isSlugDup = duplicate.slug === institute.slug;
      const isDomainDup =
        nextNormalizedDomain && duplicate.domain === nextNormalizedDomain;

      return res.status(409).json({
        success: false,
        code: isSlugDup
          ? "INSTITUTE_SLUG_ALREADY_EXISTS"
          : isDomainDup
            ? "INSTITUTE_DOMAIN_ALREADY_EXISTS"
            : "INSTITUTE_EMAIL_ALREADY_EXISTS",
        message: isSlugDup
          ? "Another institute already uses this slug."
          : isDomainDup
            ? "This domain is already registered to another institute."
            : "Another institute already uses this contact email.",
      });
    }

    if (
      domainChanged &&
      previousDomain &&
      institute.netlifySiteId &&
      ["attached", "detach_pending", "failed"].includes(
        institute.netlifyDomainAttachStatus
      )
    ) {
      const detachedSiteId = institute.netlifySiteId;
      try {
        await detachCustomDomainFromNetlify({
          hostname: previousDomain,
          siteId: detachedSiteId,
        });

        if (req.platformUser?._id) {
          await getAuditLogModelInstance().create({
            instituteId: institute._id,
            actorId: req.platformUser._id,
            actorEmail: req.platformUser.email || "",
            domain: nextNormalizedDomain,
            previousDomain,
            action: "netlify_detach_succeeded",
            previousStatus: institute.netlifyDomainAttachStatus,
            newStatus: "not_attached",
            details: `Detached ${previousDomain} from Netlify site ${detachedSiteId} via institute edit.`,
          });
        }
      } catch (detachError) {
        institute.netlifyDomainAttachStatus = "detach_pending";
        institute.netlifyLastSyncedAt = new Date();
        institute.netlifyLastErrorCode =
          detachError?.code || "NETLIFY_DETACH_FAILED";
        institute.netlifyLastErrorDetails = String(
          detachError?.message || "Failed to detach custom domain from Netlify."
        ).slice(0, 500);
        await institute.save();

        if (req.platformUser?._id) {
          await getAuditLogModelInstance().create({
            instituteId: institute._id,
            actorId: req.platformUser._id,
            actorEmail: req.platformUser.email || "",
            domain: previousDomain,
            action: "netlify_detach_failed",
            previousStatus: institute.netlifyDomainAttachStatus,
            newStatus: "detach_pending",
            errorCode: institute.netlifyLastErrorCode,
            details: institute.netlifyLastErrorDetails,
          });
        }

        return res.status(detachError?.status || 502).json({
          success: false,
          code: institute.netlifyLastErrorCode,
          message:
            "Could not detach previous custom domain from Netlify. Please retry domain removal or replacement shortly.",
        });
      }
    }

    if (req.body.domain !== undefined) {
      institute.domain = nextNormalizedDomain;
    }

    await institute.save();

    if (domainChanged && req.platformUser?._id) {
      const nextDomain = institute.domain || "";
      const action = !nextDomain
        ? "domain_removed"
        : previousDomain
          ? "domain_edited"
          : "domain_added";

      await getAuditLogModelInstance().create({
        instituteId: institute._id,
        actorId: req.platformUser._id,
        actorEmail: req.platformUser.email || "",
        domain: nextDomain,
        previousDomain,
        action,
        previousStatus: previousVerificationStatus,
        newStatus: institute.domainVerificationStatus || "not_started",
        details:
          action === "domain_removed"
            ? `Custom domain ${previousDomain} cleared via institute edit.`
            : action === "domain_edited"
              ? `Custom domain updated from ${previousDomain} to ${nextDomain}.`
              : `Custom domain ${nextDomain} added via institute edit.`,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Institute details updated successfully.",
      data: {
        institute: serializeInstitute(institute),
      },
    });
  } catch (error) {
    if (error?.code === 11000) {
      const duplicateError = duplicateKeyResponse(error);
      return res.status(409).json({
        success: false,
        code: duplicateError.code,
        message: duplicateError.message,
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
export const PROVISIONING_MODEL_NAMES = [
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
  "CertificateDesign",
  "Course",
  "CourseEnquiry",
  "DocumentDesign",
  "DocumentIssuance",
  "DocumentIssuanceArtifact",
  "DocumentVerification",
  "Exam",
  "ExamAccessRequest",
  "ExamResult",
  "Expense",
  "HallTicket",
  "InstituteLogo",
  "InstituteSettings",
  "LeaveRequest",
  "LiveClass",
  "LiveClassAttendance",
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
  let institute = null;

  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const Institute = getInstituteModelInstance();

    institute = await Institute.findById(id);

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

    // Transition: pending/failed/ready -> provisioning
    institute.provisioningStatus = "provisioning";
    institute.provisioningFailureSummary = "";
    institute.provisioningLastCheckedAt = new Date();
    await institute.save();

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

    // 1. Verify institute registry data and free subdomain slug readiness.
    const slugValid =
      isValidSlugFormat(institute.slug) && !isReservedSlug(institute.slug);

    addCheck(
      "Institute registry",
      Boolean(institute.name && institute.slug && slugValid),
      slugValid
        ? "Institute name and free subdomain slug are valid."
        : "Institute name and a valid non-reserved slug must be configured."
    );

    // Free subdomain readiness does NOT require a purchased custom domain.
    // If an optional custom domain is set, validate its hostname policy.
    const hasCustomDomain = Boolean(institute.domain && institute.domain.trim());
    const customDomainPolicy = hasCustomDomain
      ? validateCustomDomainPolicy(institute.domain)
      : { valid: true };

    addCheck(
      "Free subdomain & optional custom domain policy",
      slugValid && customDomainPolicy.valid,
      hasCustomDomain
        ? customDomainPolicy.valid
          ? `Optional custom domain configured (${institute.domain}, verification: ${institute.domainVerificationStatus || "not_started"}).`
          : customDomainPolicy.message
        : "Free subdomain slug is ready; no custom domain required."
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

    const totalModels = PROVISIONING_MODEL_NAMES.length;
    addCheck(
      `All ${totalModels} institute-owned models`,
      modelResults.length === totalModels &&
        modelResults.every((item) => item.passed),
      `${modelResults.filter((item) => item.passed).length}/${totalModels} models passed.`
    );

    // 4. Never mark ready if any validation failed; record safe failure state.
    if (failures.length > 0) {
      const failureSummary = failures
        .map((item) => `${item.name}: ${item.details}`)
        .join(" | ")
        .slice(0, 1000);

      institute.provisioningStatus = "failed";
      institute.provisioningFailureSummary = failureSummary;
      institute.provisioningLastCheckedAt = new Date();
      await institute.save();

      return res.status(409).json({
        success: false,
        code: "INSTITUTE_PROVISIONING_VALIDATION_FAILED",
        message:
          "Institute provisioning checks failed. The institute has not been marked ready.",
        data: {
          instituteId: instituteIdString,
          currentStatus: institute.status,
          currentProvisioningStatus: institute.provisioningStatus,
          failureSummary,
          checks,
          modelResults,
          failures,
        },
      });
    }

    // 5. Mark provisioning ready, but do NOT activate the institute.
    institute.provisioningStatus = "ready";
    institute.provisionedAt = new Date();
    institute.provisioningFailureSummary = "";
    institute.provisioningLastCheckedAt = new Date();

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
    if (institute) {
      try {
        institute.provisioningStatus = "failed";
        institute.provisioningFailureSummary =
          "Provisioning failed due to an internal validation error.";
        institute.provisioningLastCheckedAt = new Date();
        await institute.save();
      } catch {
        // Preserve original error propagation.
      }
    }

    return next(error);
  }
};
// >>> END INSERTION: provisionPlatformInstitute controller & model checks <<<