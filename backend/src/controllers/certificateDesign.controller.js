
import mongoose from "mongoose";
import CertificateDesign from "../models/CertificateDesign.js";

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getInstituteId = (req, res) => {
  const instituteId = req.institute?.instituteId;

  if (!instituteId) {
    fail(res, 400, "Institute context is missing.");
    return null;
  }

  return instituteId;
};

const actorId = (req) =>
  req.user?._id || req.user?.id || null;

const validId = (id) =>
  mongoose.isValidObjectId(id);

const serialize = (item) => ({
  id: String(item._id),
  name: item.name,
  description: item.description || "",
  orientation: item.orientation,
  canvas: item.canvas,
  designConfiguration: item.designConfiguration || {},
  status: item.status,
  isDefault: Boolean(item.isDefault),
  version: item.version,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
});

const validateDesignPayload = (body, creating = false) => {
  const errors = [];

  if (creating || body.name !== undefined) {
    if (
      typeof body.name !== "string" ||
      body.name.trim().length < 2 ||
      body.name.trim().length > 100
    ) {
      errors.push("Name must contain 2 to 100 characters.");
    }
  }

  if (
    body.description !== undefined &&
    (
      typeof body.description !== "string" ||
      body.description.length > 500
    )
  ) {
    errors.push("Description cannot exceed 500 characters.");
  }

  if (
    body.orientation !== undefined &&
    !["landscape", "portrait"].includes(body.orientation)
  ) {
    errors.push("Orientation must be landscape or portrait.");
  }

  if (body.status !== undefined &&
      !["Draft", "Active"].includes(body.status)) {
    errors.push("Status must be Draft or Active.");
  }

  if (body.canvas !== undefined) {
    const { width, height } = body.canvas || {};

    if (
      !Number.isFinite(Number(width)) ||
      !Number.isFinite(Number(height)) ||
      Number(width) < 100 ||
      Number(height) < 100 ||
      Number(width) > 5000 ||
      Number(height) > 5000
    ) {
      errors.push("Canvas dimensions must be between 100 and 5000.");
    }
  }

  if (body.designConfiguration !== undefined) {
    const config = body.designConfiguration;

    if (
      !config ||
      typeof config !== "object" ||
      Array.isArray(config)
    ) {
      errors.push("Design configuration must be an object.");
    } else {
      try {
        if (
            Buffer.byteLength(JSON.stringify(config), "utf8") >
            8 * 1024 * 1024
        ) {
            errors.push("Design configuration cannot exceed 8 MB.");
        }
      } catch {
        errors.push("Design configuration is invalid.");
      }
    }
  }

  return errors;
};

// GET /api/certificate-designs
// Never returns the Fabric JSON (can be several MB). Returns `hasLayout`.
export const getCertificateDesigns = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(res, 400, "Institute context is invalid.");
    }

    const match = { instituteId: new mongoose.Types.ObjectId(String(instituteId)) };

    if (["Draft", "Active"].includes(req.query.status)) {
      match.status = req.query.status;
    }

    const designs = await CertificateDesign.aggregate([
      { $match: match },
      { $sort: { isDefault: -1, updatedAt: -1 } },
      {
        $project: {
          name: 1,
          description: 1,
          orientation: 1,
          canvas: 1,
          status: 1,
          isDefault: 1,
          version: 1,
          createdAt: 1,
          updatedAt: 1,
          hasLayout: {
            $ne: [{ $type: "$designConfiguration.fabric" }, "missing"],
          },
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      data: designs.map((item) => ({
        id: String(item._id),
        name: item.name,
        description: item.description || "",
        orientation: item.orientation,
        canvas: item.canvas,
        status: item.status,
        isDefault: Boolean(item.isDefault),
        version: item.version,
        hasLayout: Boolean(item.hasLayout),
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      })),
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/certificate-designs/:id
export const getCertificateDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid certificate design ID.");
    }

    const design = await CertificateDesign.findOne({
      _id: req.params.id,
      instituteId,
    }).lean();

    if (!design) {
      return fail(res, 404, "Certificate design not found.");
    }

    return res.json({
      success: true,
      data: serialize(design),
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/certificate-designs
export const createCertificateDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const errors = validateDesignPayload(req.body || {}, true);
    if (errors.length) {
      return res.status(400).json({
        success: false,
        message: "Please correct the certificate design details.",
        errors,
      });
    }

    const orientation = req.body.orientation || "landscape";

    const canvas = req.body.canvas || (
      orientation === "portrait"
        ? { width: 794, height: 1123 }
        : { width: 1123, height: 794 }
    );

    const design = await CertificateDesign.create({
      instituteId,
      name: req.body.name.trim(),
      description: req.body.description?.trim() || "",
      orientation,
      canvas,
      designConfiguration: req.body.designConfiguration || {},
      status: req.body.status || "Draft",
      isDefault: false,
      createdBy: actorId(req),
      updatedBy: actorId(req),
    });

    return res.status(201).json({
      success: true,
      message: "Certificate design created successfully.",
      data: serialize(design),
    });
  } catch (error) {
    if (error.code === 11000) {
      return fail(res, 409, "A certificate design with this name already exists.");
    }
    next(error);
  }
};

// PUT /api/certificate-designs/:id
export const updateCertificateDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid certificate design ID.");
    }

    const errors = validateDesignPayload(req.body || {});
    if (errors.length) {
      return res.status(400).json({
        success: false,
        message: "Please correct the certificate design details.",
        errors,
      });
    }

    const design = await CertificateDesign.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!design) {
      return fail(res, 404, "Certificate design not found.");
    }

    const allowedFields = [
      "name",
      "description",
      "orientation",
      "canvas",
      "designConfiguration",
      "status",
    ];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        design[field] =
          field === "name" || field === "description"
            ? req.body[field].trim()
            : req.body[field];
      }
    }

    if (design.isDefault && design.status !== "Active") {
      return fail(res, 400, "The default design must remain Active.");
    }

    design.updatedBy = actorId(req);
    design.version += 1;

    await design.save();

    return res.json({
      success: true,
      message: "Certificate design updated successfully.",
      data: serialize(design),
    });
  } catch (error) {
    if (error.code === 11000) {
      return fail(res, 409, "A certificate design with this name already exists.");
    }
    next(error);
  }
};

// POST /api/certificate-designs/:id/duplicate
export const duplicateCertificateDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid certificate design ID.");
    }

    const source = await CertificateDesign.findOne({
      _id: req.params.id,
      instituteId,
    }).lean();

    if (!source) {
      return fail(res, 404, "Certificate design not found.");
    }

    const baseName = `${source.name} Copy`;
    let name = baseName;
    let suffix = 2;

    while (
      await CertificateDesign.exists({ instituteId, name })
    ) {
      name = `${baseName} ${suffix}`;
      suffix += 1;
    }

    const copy = await CertificateDesign.create({
      instituteId,
      name,
      description: source.description,
      orientation: source.orientation,
      canvas: source.canvas,
      designConfiguration: source.designConfiguration || {},
      status: "Draft",
      isDefault: false,
      version: 1,
      createdBy: actorId(req),
      updatedBy: actorId(req),
    });

    return res.status(201).json({
      success: true,
      message: "Certificate design duplicated successfully.",
      data: serialize(copy),
    });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/certificate-designs/:id/status
export const updateCertificateDesignStatus = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid certificate design ID.");
    }

    const { status } = req.body || {};

    if (!["Draft", "Active"].includes(status)) {
      return fail(res, 400, "Status must be Draft or Active.");
    }

    const design = await CertificateDesign.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!design) {
      return fail(res, 404, "Certificate design not found.");
    }

    if (design.isDefault && status === "Draft") {
      return fail(
        res,
        400,
        "Choose another default design before moving this design to Draft."
      );
    }

    design.status = status;
    design.updatedBy = actorId(req);
    design.version += 1;

    await design.save();

    return res.json({
      success: true,
      message: `Certificate design moved to ${status}.`,
      data: serialize(design),
    });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/certificate-designs/:id/default
export const setDefaultCertificateDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid certificate design ID.");
    }

    const design = await CertificateDesign.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!design) {
      return fail(res, 404, "Certificate design not found.");
    }

    if (design.status !== "Active") {
      return fail(res, 400, "Only Active designs can be set as default.");
    }

    await CertificateDesign.updateMany(
      { instituteId, isDefault: true },
      {
        $set: { isDefault: false },
      }
    );

    design.isDefault = true;
    design.updatedBy = actorId(req);
    design.version += 1;

    await design.save();

    return res.json({
      success: true,
      message: "Default certificate design updated.",
      data: serialize(design),
    });
  } catch (error) {
    if (error.code === 11000) {
      return fail(res, 409, "Another default design was selected at the same time. Please retry.");
    }
    next(error);
  }
};

// DELETE /api/certificate-designs/:id
export const deleteCertificateDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid certificate design ID.");
    }

    const design = await CertificateDesign.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!design) {
      return fail(res, 404, "Certificate design not found.");
    }

    if (design.isDefault) {
      return fail(
        res,
        400,
        "Choose another default design before deleting this design."
      );
    }

    await CertificateDesign.deleteOne({
      _id: design._id,
      instituteId,
    });

    return res.json({
      success: true,
      message: "Certificate design deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
