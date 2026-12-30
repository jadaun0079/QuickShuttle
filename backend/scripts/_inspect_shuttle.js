require("dotenv").config();
const mongoose = require("mongoose");

(async () => {
  await mongoose.connect(process.env.MONGO_URI, { directConnection: true });
  const Bus = require("../models/Bus");
  const SeatLayoutTemplate = require("../models/SeatLayoutTemplate");

  const buses = await Bus.find({})
    .select("busName busNumber isShuttle totalCapacity seatLayout seatLayoutTemplate")
    .lean();

  console.log("=== BUSES ===");
  for (const b of buses) {
    console.log({
      busName: b.busName,
      busNumber: b.busNumber,
      isShuttle: b.isShuttle,
      totalCapacity: b.totalCapacity,
      seatLayoutLen: Array.isArray(b.seatLayout) ? b.seatLayout.length : 0,
      seatLayoutTemplate: b.seatLayoutTemplate ? String(b.seatLayoutTemplate) : null,
    });
  }

  console.log("\n=== SHUTTLE TEMPLATES ===");
  const tpls = await SeatLayoutTemplate.find({ isShuttle: true })
    .select("name isShuttle totalCapacity seatLayout")
    .lean();
  for (const t of tpls) {
    console.log({
      _id: String(t._id),
      name: t.name,
      isShuttle: t.isShuttle,
      totalCapacity: t.totalCapacity,
      seatLayoutLen: Array.isArray(t.seatLayout) ? t.seatLayout.length : 0,
    });
  }

  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
