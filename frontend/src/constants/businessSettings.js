export const LEGAL_BUSINESS_DETAILS = Object.freeze({
  brandName: "QuickShuttle",
  registeredTradeName: "UNIVERSAL NCR TRANSPORT",
  proprietorName: "BHWANENDRA PRATAP SINGH",
  constitution: "Proprietorship",
  registeredAddress:
    "B-266, ALPHA-1, Greater Noida, Gautambuddha Nagar, Uttar Pradesh - 201308, India",
});

export const DEFAULT_BUSINESS_SETTINGS = Object.freeze({
  appName: "QuickShuttle",
  supportEmail: "support@quickshuttle.in",
  supportPhone: "+91-8076215169",
  supportWhatsApp: "+91-8076215169",
  registeredBusinessName: LEGAL_BUSINESS_DETAILS.registeredTradeName,
  businessConstitution: LEGAL_BUSINESS_DETAILS.constitution,
  registeredBusinessAddress: LEGAL_BUSINESS_DETAILS.registeredAddress,
  supportHours: "Monday to Sunday, 24 hours",
  grievanceOfficerName: "Shobhit Thakur",
  websiteUrl: "https://quickshuttle.in",
});

export const phoneHref = (phone) => `tel:${String(phone || "").replace(/[^+\d]/g, "")}`;
export const whatsappHref = (phone) =>
  `https://wa.me/${String(phone || "").replace(/\D/g, "")}`;
