/**
 * Short title/body for phone notification bar (FCM). Full text stays in-app only.
 */

const clamp = (text, max) => {
    const clean = String(text || "")
        .replace(/\s+/g, " ")
        .trim();
    if (!clean) return "";
    if (clean.length <= max) return clean;
    return `${clean.slice(0, Math.max(0, max - 1)).trim()}…`;
};

const PASSENGER_TYPE_LABEL = {
    booking_confirmed: "Booking",
    booking_failed: "Booking",
    booking_cancelled: "Booking",
    payment_failed: "Payment",
    refund_processed: "Refund",
    refund_failed: "Refund",
    eta_alert: "Pickup",
    offer: "Offer",
    general: "Alert",
    feedback_reply: "Feedback",
};

const DRIVER_TYPE_LABEL = {
    TRIP_ASSIGNED: "New duty",
    TRIP_REASSIGNED: "Assigned",
    TRIP_UNASSIGNED: "Removed",
    TRIP_CANCELLED: "Cancelled",
    TRIP_UPDATED: "Updated",
    TRIP_RESCHEDULED: "Rescheduled",
    DUTY_ALERT: "Duty alert",
    TRIP_AUTO_CANCELLED: "Auto cancel",
    STOP_DELAYED: "Delay",
};

const formatPassengerPushCopy = ({ type, title, message, data = {} }) => {
    const key = String(type || "general").toLowerCase();
    const category = PASSENGER_TYPE_LABEL[key] || "QuickShuttle";
    const trayTitle = clamp(title || category, 46) || "QuickShuttle";

    let trayBody = "";
    const pnr = data.pnr || data.pnrNumber || "";
    const route = data.routeName || data.routeLine || "";
    const promo = data.promoCode || "";

    if (key.includes("booking") && pnr) {
        trayBody = route ? `${clamp(route, 40)} · PNR ${pnr}` : `PNR ${pnr}`;
    } else if (key === "eta_alert" || data.alertKind) {
        const stop = data.stopName || data.boardingStop || "";
        trayBody = stop
            ? clamp(message || `Update for ${stop}`, 88)
            : clamp(message, 88);
    } else if (key === "offer" && promo) {
        trayBody = `Use code ${promo}`;
    } else {
        trayBody = clamp(message, 88);
    }

    return {
        title: trayTitle,
        body: trayBody || "Tap to open QuickShuttle",
        subtitle: `QuickShuttle · ${category}`,
    };
};

const formatDriverPushCopy = ({ type, title, message, meta = {} }) => {
    const key = String(type || "").toUpperCase();
    const category = DRIVER_TYPE_LABEL[key] || "Dispatch";
    const trayTitle = clamp(title || category, 46) || "QuickShuttle Driver";

    const line = meta.journeyLine || meta.routeName || "";
    const dep = meta.departureAt
        ? new Date(meta.departureAt).toLocaleString("en-IN", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
          })
        : "";

    let trayBody = "";
    if (line && dep) {
        trayBody = `${clamp(line, 52)} · ${dep}`;
    } else if (line) {
        trayBody = clamp(line, 88);
    } else if (key === "DUTY_ALERT") {
        trayBody = clamp(message, 88) || "Respond to your duty alert";
    } else if (key === "TRIP_CANCELLED" && meta.reason) {
        trayBody = clamp(String(meta.reason), 88);
    } else {
        trayBody = clamp(message, 88);
    }

    return {
        title: trayTitle,
        body: trayBody || "Tap to view duty details",
        subtitle: `Driver · ${category}`,
    };
};

module.exports = {
    formatPassengerPushCopy,
    formatDriverPushCopy,
};
