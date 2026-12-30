const mongoose = require("mongoose");

const seatCellSchema = new mongoose.Schema(
  {
    seatNumber: { type: String, required: true },
    type: {
      type: String,
      enum: ["Seater", "Sleeper", "No-Seat"],
      default: "Seater",
    },
    deck: {
      type: String,
      enum: ["Lower", "Upper"],
      default: "Lower",
    },
    priceMultiplier: { type: Number, default: 1 },
  },
  { _id: false }
);

const seatLayoutTemplateSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Template name is required"],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    /**
     * Shuttle layout — passengers are not assigned seats. They just book a
     * ticket quantity (stand or sit anywhere). Shuttle templates do not need a
     * seat grid; only the total ticket capacity matters.
     */
    isShuttle: {
      type: Boolean,
      default: false,
    },
    /** Flat seat list — same shape as Bus.seatLayout (passenger app compatible). */
    seatLayout: {
      type: [seatCellSchema],
      // A seat grid is required only for seated layouts. Shuttle layouts have none.
      required: [
        function requireSeatsWhenNotShuttle() {
          return !this.isShuttle;
        },
        "Seat layout is required",
      ],
      validate: {
        validator: function validateSeatLayout(v) {
          if (this.isShuttle) return true;
          return Array.isArray(v) && v.length > 0;
        },
        message: "At least one seat cell is required",
      },
    },
    totalCapacity: {
      type: Number,
      required: [true, "Total capacity is required"],
      min: 1,
    },
    hasUpperDeck: {
      type: Boolean,
      default: false,
    },
    /** Saved row patterns so edit round-trips (left/right seats per row per deck). */
    layoutBlueprint: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    owner_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SeatLayoutTemplate", seatLayoutTemplateSchema);
