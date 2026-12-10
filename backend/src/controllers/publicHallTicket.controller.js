import mongoose from "mongoose";
import HallTicket from "../models/HallTicket.js";
import InstituteSettings from "../models/InstituteSettings.js";

export const verifyHallTicket = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { id } = req.params;

    if (!mongoose.isValidObjectId(instituteId)) {
      return res.status(403).json({
        success: false,
        message: "Institute context is missing or invalid.",
      });
    }

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hall ticket verification link.",
      });
    }

    const [ticket, settings] = await Promise.all([
      HallTicket.findOne({ _id: id, instituteId })
        .populate({
          path: "student_id",
          select: "firstName middleName surname rollNo",
          match: { instituteId },
        })
        .populate({
          path: "course_id",
          select: "courseTitle",
          match: { instituteId },
        })
        .populate({
          path: "exam_id",
          select: "totalQuestions totalMarks marksPerQuestion",
          match: { instituteId },
        })
        .lean(),

      InstituteSettings.findOne({ key: "default", instituteId })
        .select("instituteName designation address city state postalCode country logoUrl")
        .lean(),
    ]);

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Hall ticket not found. This ticket could not be verified.",
      });
    }

    const instituteAddress = [
      settings?.address,
      settings?.city,
      settings?.state,
      settings?.postalCode,
      settings?.country,
    ]
      .filter((value) => typeof value === "string" && value.trim())
      .map((value) => value.trim())
      .join(", ");

    return res.status(200).json({
      success: true,
      data: {
        hallTicketNo: ticket.hallTicketNo,
        status: ticket.status,
        studentName: [
          ticket.student_id?.firstName,
          ticket.student_id?.middleName,
          ticket.student_id?.surname,
        ]
          .filter(Boolean)
          .join(" "),
        rollNo: ticket.student_id?.rollNo || "",
        course: ticket.course_id?.courseTitle || "",
        examDate: ticket.examDate,
        reportingTime: ticket.reportingTime,
        startTime: ticket.startTime,
        endTime: ticket.endTime,
        totalQuestions: ticket.exam_id?.totalQuestions ?? null,
        totalMarks: ticket.exam_id?.totalMarks ?? null,
        institute: {
          name: settings?.instituteName || "Institute Name Not Configured",
          designation: settings?.designation || "",
          address: instituteAddress,
          logoUrl: settings?.logoUrl || "",
        },
      },
    });
  } catch (error) {
    next(error);
  }
};