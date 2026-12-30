const SeatLayoutTemplate = require("../models/SeatLayoutTemplate");
const Bus = require("../models/Bus");

const createTemplate = async (req, res) => {
  try {
    const {
      name,
      description,
      seatLayout,
      totalCapacity,
      hasUpperDeck,
      layoutBlueprint,
    } = req.body;
    const isShuttle = Boolean(req.body.isShuttle);
    if (!name || !String(name).trim()) {
      return res
        .status(400)
        .json({ success: false, message: "Template name is required." });
    }
    // Shuttle layouts have no seat grid — only ticket capacity matters.
    if (!isShuttle && (!Array.isArray(seatLayout) || seatLayout.length === 0)) {
      return res.status(400).json({
        success: false,
        message: "Seat layout array is required.",
      });
    }
    if (isShuttle && !(Number(totalCapacity) > 0)) {
      return res.status(400).json({
        success: false,
        message: "Total ticket capacity is required for a shuttle layout.",
      });
    }

    const doc = await SeatLayoutTemplate.create({
      name: String(name).trim(),
      description: String(description || "").trim(),
      isShuttle,
      seatLayout: isShuttle ? [] : seatLayout,
      totalCapacity: Number(totalCapacity) || 0,
      hasUpperDeck: isShuttle ? false : Boolean(hasUpperDeck),
      layoutBlueprint: isShuttle ? null : (layoutBlueprint ?? null),
      owner_id: req.user?._id,
    });

    res.status(201).json({
      success: true,
      message: "Seat layout template created.",
      data: doc,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to create template.",
      error: error.message,
    });
  }
};

const getTemplates = async (req, res) => {
  try {
    const list = await SeatLayoutTemplate.find()
      .sort({ updatedAt: -1 })
      .select("-__v")
      .lean();
    res.status(200).json({
      success: true,
      count: list.length,
      data: list,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch templates.",
      error: error.message,
    });
  }
};

const getTemplateById = async (req, res) => {
  try {
    const doc = await SeatLayoutTemplate.findById(req.params.id);
    if (!doc) {
      return res
        .status(404)
        .json({ success: false, message: "Template not found." });
    }
    res.status(200).json({ success: true, data: doc });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch template.",
      error: error.message,
    });
  }
};

const updateTemplate = async (req, res) => {
  try {
    const {
      name,
      description,
      seatLayout,
      totalCapacity,
      hasUpperDeck,
      layoutBlueprint,
    } = req.body;

    const payload = {};
    if (name != null) payload.name = String(name).trim();
    if (description != null) payload.description = String(description).trim();
    if (req.body.isShuttle != null) payload.isShuttle = Boolean(req.body.isShuttle);
    if (totalCapacity != null) payload.totalCapacity = Number(totalCapacity);

    // When a template is (or becomes) shuttle, it carries no seat grid.
    const willBeShuttle =
      payload.isShuttle != null ? payload.isShuttle : undefined;
    if (willBeShuttle === true) {
      payload.seatLayout = [];
      payload.hasUpperDeck = false;
      payload.layoutBlueprint = null;
    } else {
      if (seatLayout != null) payload.seatLayout = seatLayout;
      if (hasUpperDeck != null) payload.hasUpperDeck = Boolean(hasUpperDeck);
      if (layoutBlueprint !== undefined) payload.layoutBlueprint = layoutBlueprint;
    }

    const doc = await SeatLayoutTemplate.findByIdAndUpdate(
      req.params.id,
      payload,
      { returnDocument: "after", runValidators: true }
    );

    if (!doc) {
      return res
        .status(404)
        .json({ success: false, message: "Template not found." });
    }

    res.status(200).json({
      success: true,
      message: "Template updated.",
      data: doc,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update template.",
      error: error.message,
    });
  }
};

const deleteTemplate = async (req, res) => {
  try {
    const inUse = await Bus.countDocuments({
      seatLayoutTemplate: req.params.id,
    });
    if (inUse > 0) {
      return res.status(400).json({
        success: false,
        message: `This layout is assigned to ${inUse} bus(es). Change those buses to another layout first.`,
      });
    }

    const doc = await SeatLayoutTemplate.findByIdAndDelete(req.params.id);
    if (!doc) {
      return res
        .status(404)
        .json({ success: false, message: "Template not found." });
    }

    res.status(200).json({
      success: true,
      message: "Template deleted.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete template.",
      error: error.message,
    });
  }
};

module.exports = {
  createTemplate,
  getTemplates,
  getTemplateById,
  updateTemplate,
  deleteTemplate,
};
