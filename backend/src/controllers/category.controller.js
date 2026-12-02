
import mongoose from "mongoose";
import Category from "../models/Category.js";
import Course from "../models/Course.js";

const escapeRegex = (value = "") =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isValidStatus = (status) =>
  ["Active", "Inactive"].includes(status);

const isValidCategoryId = (id) =>
  mongoose.isValidObjectId(id);

// ==========================================
// Institute Context Helper
// ==========================================
const getInstituteId = (req, res) => {
  const instituteId = req.institute?.instituteId;

  if (!instituteId) {
    res.status(400).json({
      success: false,
      message: "Institute context is required.",
    });

    return null;
  }

  return instituteId;
};

const sendInvalidCategoryId = (res) =>
  res.status(400).json({
    success: false,
    message: "Invalid category ID.",
  });

const sendDuplicateNameError = (res) =>
  res.status(409).json({
    success: false,
    message: "A category with this name already exists.",
  });

// ==========================================
// GET ALL CATEGORIES
// ==========================================
export const getCategories = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const {
      search = "",
      status = "",
      page = 1,
      limit = 10,
      sortBy = "displayOrder",
      sortOrder = "asc",
    } = req.query;

    const pageNumber = Math.max(Number(page) || 1, 1);
    const limitNumber = Math.min(
      Math.max(Number(limit) || 10, 1),
      100
    );

    const skip = (pageNumber - 1) * limitNumber;

    // Only categories belonging to the current institute
    const filter = { instituteId };

    if (typeof status === "string" && status.trim()) {
      const normalizedStatus = status.trim();

      if (!isValidStatus(normalizedStatus)) {
        return res.status(400).json({
          success: false,
          message: "Invalid category status.",
        });
      }

      filter.status = normalizedStatus;
    }

    if (typeof search === "string" && search.trim()) {
      filter.categoryName = {
        $regex: escapeRegex(search.trim()),
        $options: "i",
      };
    }

    const allowedSortFields = [
      "categoryName",
      "displayOrder",
      "status",
      "createdAt",
      "updatedAt",
    ];

    const safeSortBy = allowedSortFields.includes(sortBy)
      ? sortBy
      : "displayOrder";

    const safeSortOrder = sortOrder === "desc" ? -1 : 1;

    const [categories, total] = await Promise.all([
      Category.find(filter)
        .collation({ locale: "en", strength: 2 })
        .sort({ [safeSortBy]: safeSortOrder, _id: 1 })
        .skip(skip)
        .limit(limitNumber)
        .lean(),

      Category.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        categories,
        pagination: {
          page: pageNumber,
          limit: limitNumber,
          total,
          totalPages: Math.ceil(total / limitNumber),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// GET SINGLE CATEGORY
// ==========================================
export const getCategory = async (req, res, next) => {
  try {
    if (!isValidCategoryId(req.params.id)) {
      return sendInvalidCategoryId(res);
    }

    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    // Find category only inside the current institute
    const category = await Category.findOne({
      _id: req.params.id,
      instituteId,
    }).lean();

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: category,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// CREATE CATEGORY
// ==========================================
export const createCategory = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const categoryName =
      typeof req.body.categoryName === "string"
        ? req.body.categoryName.trim()
        : "";

    const displayOrder = Number(req.body.displayOrder);
    const status = req.body.status;

    if (categoryName.length < 2 || categoryName.length > 100) {
      return res.status(400).json({
        success: false,
        message:
          "Category name must be between 2 and 100 characters.",
      });
    }

    if (!Number.isInteger(displayOrder) || displayOrder < 0) {
      return res.status(400).json({
        success: false,
        message:
          "Display order must be a whole number of 0 or greater.",
      });
    }

    if (!isValidStatus(status)) {
      return res.status(400).json({
        success: false,
        message:
          "Category status must be Active or Inactive.",
      });
    }

    // Duplicate check is limited to the current institute
    const existingCategory = await Category.findOne({
      instituteId,
      categoryName: {
        $regex: `^${escapeRegex(categoryName)}$`,
        $options: "i",
      },
    });

    if (existingCategory) {
      return sendDuplicateNameError(res);
    }

    const category = await Category.create({
      instituteId,
      categoryName,
      displayOrder,
      categoryIcon: req.file
        ? `/uploads/categories/${req.file.filename}`
        : "",
      status,
    });

    return res.status(201).json({
      success: true,
      message: "Category created successfully.",
      data: category,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return sendDuplicateNameError(res);
    }

    next(error);
  }
};

// ==========================================
// UPDATE CATEGORY
// ==========================================
export const updateCategory = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!isValidCategoryId(req.params.id)) {
      return sendInvalidCategoryId(res);
    }

    // Find category only inside the current institute
    const category = await Category.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    const {
      categoryName,
      displayOrder,
      status,
    } = req.body;

    if (categoryName !== undefined) {
      if (typeof categoryName !== "string") {
        return res.status(400).json({
          success: false,
          message: "Category name must be text.",
        });
      }

      const normalizedName = categoryName.trim();

      if (
        normalizedName.length < 2 ||
        normalizedName.length > 100
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Category name must be between 2 and 100 characters.",
        });
      }

      // Courses store category names as strings.
      // Prevent renaming a category that existing courses use.
      const isActualRename =
        normalizedName.toLowerCase() !==
        category.categoryName.trim().toLowerCase();

      if (isActualRename) {
        const categoryNameRegex = new RegExp(
          `^${escapeRegex(category.categoryName.trim())}$`,
          "i"
        );

        // Check only courses belonging to this institute
        const coursesUsingCategory =
          await Course.countDocuments({
            instituteId,
            courseCategory: categoryNameRegex,
          });

        if (coursesUsingCategory > 0) {
          return res.status(409).json({
            success: false,
            message:
              `Cannot rename "${category.categoryName}" because ` +
              `${coursesUsingCategory} course(s) use it. ` +
              "Reassign those courses first.",
            data: { coursesUsingCategory },
          });
        }
      }

      // Duplicate check is limited to the current institute
      const duplicateCategory = await Category.findOne({
        _id: { $ne: category._id },
        instituteId,
        categoryName: {
          $regex: `^${escapeRegex(normalizedName)}$`,
          $options: "i",
        },
      });

      if (duplicateCategory) {
        return sendDuplicateNameError(res);
      }

      category.categoryName = normalizedName;
    }

    if (displayOrder !== undefined) {
      const normalizedOrder = Number(displayOrder);

      if (
        !Number.isInteger(normalizedOrder) ||
        normalizedOrder < 0
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Display order must be a whole number of 0 or greater.",
        });
      }

      category.displayOrder = normalizedOrder;
    }

    if (status !== undefined) {
      if (!isValidStatus(status)) {
        return res.status(400).json({
          success: false,
          message:
            "Category status must be Active or Inactive.",
        });
      }

      category.status = status;
    }

    if (req.file) {
      category.categoryIcon =
        `/uploads/categories/${req.file.filename}`;
    }

    await category.save();

    return res.status(200).json({
      success: true,
      message: "Category updated successfully.",
      data: category,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return sendDuplicateNameError(res);
    }

    next(error);
  }
};

// ==========================================
// DELETE CATEGORY
// ==========================================
export const deleteCategory = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!isValidCategoryId(req.params.id)) {
      return sendInvalidCategoryId(res);
    }

    // Find category only inside the current institute
    const category = await Category.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    // Match category names case-insensitively because courses
    // currently store category names rather than Category IDs.
    const categoryNameRegex = new RegExp(
      `^${escapeRegex(category.categoryName.trim())}$`,
      "i"
    );

    // Check only courses belonging to this institute
    const coursesUsingCategory =
      await Course.countDocuments({
        instituteId,
        courseCategory: categoryNameRegex,
      });

    if (coursesUsingCategory > 0) {
      return res.status(409).json({
        success: false,
        message:
          `Cannot delete "${category.categoryName}" because ` +
          `${coursesUsingCategory} course(s) use it. ` +
          "Reassign those courses or mark this category Inactive instead.",
        data: {
          coursesUsingCategory,
        },
      });
    }

    await category.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Category deleted successfully.",
    });
  } catch (error) {
    if (error?.code === 11000) {
      return sendDuplicateNameError(res);
    }

    next(error);
  }
};
