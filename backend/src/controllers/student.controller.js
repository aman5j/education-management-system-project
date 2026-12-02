// import Student from "../models/Student.js";

import mongoose from "mongoose";

import Student from "../models/Student.js";
import StudentAdmission from "../models/StudentAdmission.js";
import Batch from "../models/Batch.js";

import Payment from "../models/Payment.js";
import Attendance from "../models/Attendance.js";
import User from "../models/User.js";
import ExamResult from "../models/ExamResult.js";
import HallTicket from "../models/HallTicket.js";
import PracticeAttempt from "../models/PracticeAttempt.js";
import AssignmentSubmission from "../models/AssignmentSubmission.js";
import AssignmentEvaluation from "../models/AssignmentEvaluation.js";
import Certificate from "../models/Certificate.js";
import LeaveRequest from "../models/LeaveRequest.js";
import SupportTicket from "../models/SupportTicket.js";
import ExamAccessRequest from "../models/ExamAccessRequest.js";



const normalizeStudentEmail = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

const checkStudentEmailAvailable = async (instituteId, email, excludeStudentId = null) => {
  const filter = { instituteId, email };

  if (excludeStudentId) {
    filter._id = { $ne: excludeStudentId };
  }

  return !(await Student.exists(filter));
};





// Atomically reserve one seat so concurrent requests cannot consume
// the same remaining seat. Reconcile stored seat counts before using this.



// const createRollNumber =
//   async () => {
//     const latestStudent =
//       await Student.findOne({
//         rollNo: {
//           $exists: true,
//           $ne: "",
//         },
//       })
//         .sort({
//           createdAt: -1,
//         })
//         .select("rollNo")
//         .lean();

//     let nextNumber = 1;

//     if (latestStudent?.rollNo) {
//       const match = latestStudent.rollNo.match(/RN(\d+)/);

//       if (match) {
//         nextNumber = Number(match[1]) + 1;
//       }
//     }

//     let rollNo = `RN${String(nextNumber).padStart(8, "0")}`;

//     let exists = await Student.exists({ rollNo });

//     while (exists) {
//       nextNumber += 1;
//       rollNo = `RN${String(nextNumber).padStart(8, "0")}`;
//       exists = await Student.exists({ rollNo });
//     }

//     return rollNo;
//   };

const escapeRegex = (value) => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

export const getAttendanceRoster = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { course_id, batch_id } = req.query;

    if (
      !course_id ||
      !batch_id ||
      !mongoose.Types.ObjectId.isValid(course_id) ||
      !mongoose.Types.ObjectId.isValid(batch_id)
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid course_id and batch_id are required.",
      });
    }

    // Verify that the selected batch belongs to the selected course.
    const batch = await Batch.findOne({
      _id: batch_id,
      course_id,
      instituteId,
    })
      .select("_id")
      .lean();

    if (!batch) {
      return res.status(400).json({
        success: false,
        message: "Selected batch does not belong to the selected course.",
      });
    }


    const admissions = await StudentAdmission.find({
      course_id,
      batch_id,
      instituteId,
      status: "Active",
    })
      .select("student_id")
      .populate({
        path: "student_id",
        select: "_id rollNo firstName surname status",
        match: { status: "active", instituteId },
      })
      .lean();

    const students = admissions
      .map((admission) => admission.student_id)
      .filter(Boolean)
      .filter(
        (student, index, all) =>
          all.findIndex(
            (item) => String(item._id) === String(student._id)
          ) === index
      )
      .sort((a, b) =>
        `${a.firstName} ${a.surname} ${a.rollNo}`.localeCompare(
          `${b.firstName} ${b.surname} ${b.rollNo}`
        )
      );

    return res.status(200).json({
      success: true,
      data: { students },
    });
  } catch (error) {
    next(error);
  }
};


export const getStudents = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const {
      search = "",
      status = "",
      course_id = "",
      batch_id = "",
      page = 1,
      limit = 10,
      sortBy = "createdAt",
      sortOrder = "desc",
    } = req.query;

    const pageNumber = Math.max(Number(page) || 1, 1);
    const limitNumber = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const skip = (pageNumber - 1) * limitNumber;

    const filter = { instituteId };

    if (status) {
      filter.status = status;
    }

    if (course_id && !mongoose.Types.ObjectId.isValid(course_id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid course ID.",
      });
    }

    if (batch_id && !mongoose.Types.ObjectId.isValid(batch_id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid batch ID.",
      });
    }

    if (course_id || batch_id) {
      const admissionFilter = { instituteId };

      if (course_id) admissionFilter.course_id = course_id;
      if (batch_id) admissionFilter.batch_id = batch_id;

      if (course_id && batch_id) {
        const batchExists = await Batch.exists({
          _id: batch_id,
          course_id,
          instituteId,
        });

        if (!batchExists) {
          return res.status(400).json({
            success: false,
            message: "Selected batch does not belong to the selected course.",
          });
        }
      }

      const admissions = await StudentAdmission.find(admissionFilter)
        .distinct("student_id");

      filter._id = { $in: admissions };
    }

    if (String(search).trim()) {
      const searchRegex = new RegExp(
        escapeRegex(String(search).trim()),
        "i"
      );

      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { firstName: searchRegex },
            { surname: searchRegex },
            { fatherName: searchRegex },
            { mobile: searchRegex },
            { email: searchRegex },
            { rollNo: searchRegex },
          ],
        },
      ];
    }

    const allowedSortFields = [
      "createdAt",
      "firstName",
      "surname",
      "rollNo",
      "mobile",
      "status",
    ];

    const safeSortBy = allowedSortFields.includes(sortBy)
      ? sortBy
      : "createdAt";

    const safeSortOrder = sortOrder === "asc" ? 1 : -1;

    const [students, total] = await Promise.all([
      Student.find(filter)
        .sort({ [safeSortBy]: safeSortOrder })
        .skip(skip)
        .limit(limitNumber)
        .lean(),

      Student.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        students,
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

export const getStudent = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID.",
      });
    }

    const student = await Student.findOne({ _id: req.params.id, instituteId }).lean();

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: student,
    });
  } catch (error) {
    next(error);
  }
};

export const createStudent = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const {
      rollNo,
      firstName,
      surname,
      fatherName,
      motherName,
      relationship,
      dob,
      gender,
      mobile,
      alternateMobile,
      email,
      address,
      pincode,
      showFatherName,
      showSurname,
      status,
    } = req.body;

    if (
      status !== undefined &&
      !["active", "inactive"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid student status. Use active or inactive.",
      });
    }

    if (!rollNo?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Roll number is required.",
      });
    }

    const existingRollNo = await Student.findOne({
      rollNo: rollNo.trim(),
      instituteId,
    });

    if (existingRollNo) {
      return res.status(409).json({
        success: false,
        message: "This roll number is already assigned to another student.",
      });
    }

    if (!firstName?.trim()) {
      return res.status(400).json({
        success: false,
        message: "First name is required.",
      });
    }

    if (!mobile?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Mobile number is required.",
      });
    }

    // const normalizedEmail = email?.trim()
    //   ? email.trim().toLowerCase()
    //   : "";

    const normalizedEmail = normalizeStudentEmail(email);
    
    if (!normalizedEmail) {
      return res.status(400).json({
        success: false,
        message: "Student email is required.",
      });
    }

    const emailAvailable = await checkStudentEmailAvailable(instituteId, normalizedEmail);

    if (!emailAvailable) {
      return res.status(409).json({
        success: false,
        message: "This email is already assigned to another student.",
      });
    }


    let student;

      student = await Student.create({
        instituteId,
        rollNo: rollNo.trim(),
        firstName: firstName.trim(),
        surname: surname?.trim() || "",
        fatherName: fatherName?.trim() || "",
        motherName: motherName?.trim() || "",
        relationship: relationship?.trim() || "Father",
        dob: dob || null,
        gender: gender || "",
        mobile: mobile.trim(),
        alternateMobile: alternateMobile?.trim() || "",
        email: normalizedEmail,
        address: address?.trim() || "",
        pincode: pincode?.trim() || "",

        profileImage: req.files?.profileImage?.[0]
          ? `/uploads/students/${req.files.profileImage[0].filename}`
          : "",

        signature: req.files?.signature?.[0]
          ? `/uploads/students/${req.files.signature[0].filename}`
          : "",

        showFatherName:
          showFatherName !== undefined
            ? showFatherName === "true"
            : true,

        showSurname:
          showSurname !== undefined
            ? showSurname === "true"
            : true,

        status: status || "active",
      });

    return res.status(201).json({
      success: true,
      message: "Student created successfully.",
      data: student,
    });
  } catch (error) {
    if (error?.code === 11000 && error?.keyPattern?.rollNo) {
      return res.status(409).json({
        success: false,
        message: "This roll number is already assigned to another student.",
      });
    }

    if (error?.code === 11000 && error?.keyPattern?.email) {
      return res.status(409).json({
        success: false,
        message: "This email is already assigned to another student.",
      });
    }

    next(error);
  }
};

export const updateStudent = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { id } = req.params;
    const student = await Student.findOne({ _id: id, instituteId });

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    const {
      firstName,
      surname,
      fatherName,
      motherName,
      relationship,
      dob,
      gender,
      mobile,
      alternateMobile,
      email,
      address,
      pincode,
      status,
      showFatherName,
      showSurname,
    } = req.body;



    // Roll number remains unchanged when editing a student.

    if (firstName !== undefined) {
      student.firstName = firstName.trim();
    }

    if (surname !== undefined) {
      student.surname = surname.trim();
    }

    if (fatherName !== undefined) {
      student.fatherName = fatherName.trim();
    }

    if (motherName !== undefined) {
      student.motherName = motherName.trim();
    }

    if (relationship !== undefined) {
      student.relationship = relationship;
    }

    if (dob !== undefined) {
      student.dob = dob;
    }

    if (gender !== undefined) {
      student.gender = gender;
    }

    if (mobile !== undefined) {
      student.mobile = mobile.trim();
    }

    if (alternateMobile !== undefined) {
      student.alternateMobile = alternateMobile.trim();
    }

        
    if (email !== undefined) {
      const normalizedEmail = normalizeStudentEmail(email);

      if (!normalizedEmail) {
        return res.status(400).json({
          success: false,
          message: "Student email is required.",
        });
      }

      const emailAvailable = await checkStudentEmailAvailable(
        instituteId,
        normalizedEmail,
        student._id
      );

      if (!emailAvailable) {
        return res.status(409).json({
          success: false,
          message: "This email is already assigned to another student.",
        });
      }

      student.email = normalizedEmail;
    }


    if (address !== undefined) {
      student.address = address.trim();
    }

    if (pincode !== undefined) {
      student.pincode = pincode.trim();
    }

    if (
      status !== undefined &&
      !["active", "inactive"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid student status. Use active or inactive.",
      });
    }


    if (status !== undefined) {
      student.status = status;
    }

    if (showFatherName !== undefined) {
      student.showFatherName =
        showFatherName === true || showFatherName === "true";
    }

    if (showSurname !== undefined) {
      student.showSurname =
        showSurname === true || showSurname === "true";
    }

    if (req.files?.profileImage?.[0]) {
      student.profileImage =
        `/uploads/students/${req.files.profileImage[0].filename}`;
    }

    if (req.files?.signature?.[0]) {
      student.signature =
        `/uploads/students/${req.files.signature[0].filename}`;
    }


    await student.save();

    return res.status(200).json({
      success: true,
      message: "Student updated successfully",
      data: student,
    });
  } catch (error) {    
    if (error?.code === 11000 && error?.keyPattern?.rollNo) {
      return res.status(409).json({
        success: false,
        message: "This roll number is already assigned to another student.",
      });
    }

    if (error?.code === 11000 && error?.keyPattern?.email) {
      return res.status(409).json({
        success: false,
        message: "This email is already assigned to another student.",
      });
    }

    next(error);
  }
};


export const deleteStudent = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID.",
      });
    }

    const student = await Student.findOne({ _id: id, instituteId });

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    const studentId = student._id;

    const dependencyChecks = await Promise.all([
      StudentAdmission.exists({ student_id: studentId, instituteId }),
      Payment.exists({ student_id: studentId, instituteId }),
      Attendance.exists({ student_id: studentId, instituteId }),
      User.exists({ studentRecord: studentId, instituteId }),
      ExamResult.exists({ student_id: studentId, instituteId }),
      HallTicket.exists({ student_id: studentId, instituteId }),
      PracticeAttempt.exists({ student_id: studentId, instituteId }),
      AssignmentSubmission.exists({ student_id: studentId, instituteId }),
      AssignmentEvaluation.exists({ student_id: studentId, instituteId }),
      Certificate.exists({ student_id: studentId, instituteId }),
      LeaveRequest.exists({ student_id: studentId, instituteId }),
      SupportTicket.exists({ student_id: studentId, instituteId }),
      ExamAccessRequest.exists({ student_id: studentId, instituteId }),
    ]);

    const hasDependencies = dependencyChecks.some(Boolean);

    if (hasDependencies) {
      return res.status(409).json({
        success: false,
        code: "STUDENT_HAS_LINKED_RECORDS",
        message:
          "This student has linked academic, financial, attendance, examination, certificate, support, or login records. Deactivate the student instead of deleting the record.",
      });
    }

    await student.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Student deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};


export const updateStudentStatus = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { status } = req.body;

    const allowedStatuses = ["active", "inactive"];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid student status.",
      });
    }

    const student = await Student.findByIdAndUpdate(
      { _id: req.params.id, instituteId },
      { status },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Student status updated successfully.",
      data: student,
    });
  } catch (error) {
    next(error);
  }
};
