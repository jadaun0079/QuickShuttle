require("dotenv").config();
const mongoose = require("mongoose");

(async () => {
  await mongoose.connect(process.env.MONGO_URI, { directConnection: true });
  const Bus = require("../models/Bus");
  const Schedule = require("../models/Schedule");

  const bus = await Bus.findOne({ busName: "Kaveri" }).select("_id busName isShuttle").lean();
  console.log("bus:", bus);

  const schedules = await Schedule.find({ busId: bus._id })
    .select("_id busId routeId isRecurring departureDate")
    .populate("busId", "isShuttle busName")
    .populate("routeId", "routeName")
    .lean();

  console.log("schedules count:", schedules.length);
  for (const s of schedules.slice(0, 5)) {
    console.log({
      scheduleId: String(s._id),
      route: s.routeId?.routeName,
      isRecurring: s.isRecurring,
      busIsShuttle: s.busId?.isShuttle,
      departureDate: s.departureDate,
    });
  }

  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
