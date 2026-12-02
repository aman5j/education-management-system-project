
import mongoose from "mongoose";

const supportCounterSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    sequence: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true }
);

supportCounterSchema.add({
  instituteId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
});

supportCounterSchema.index({ instituteId: 1, name: 1 }, { unique: true, name: "institute_support_counter_unique" });

const SupportCounter = mongoose.model(
  "SupportCounter",
  supportCounterSchema
);

export default SupportCounter;
