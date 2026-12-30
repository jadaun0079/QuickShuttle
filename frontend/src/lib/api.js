// QuickShuttle API Service
const BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";
export const ADMIN_LOGIN_PATH = "/login";

const campaignQuery = (query = {}) => new URLSearchParams(Object.entries(query).filter(([, value]) => value !== '' && value != null)).toString();
const campaignRequest = (path = '', method = 'GET', body) => fetchApi(`/admin/campaigns${path}`, {
  method, ...(body !== undefined && { body: JSON.stringify(body) }),
});
export const campaignApi = {
  metadata: () => campaignRequest('/metadata'),
  list: (query) => campaignRequest(`?${campaignQuery(query)}`),
  detail: (id) => campaignRequest(`/${encodeURIComponent(id)}`),
  create: (body) => campaignRequest('', 'POST', body),
  update: (id, body) => campaignRequest(`/${encodeURIComponent(id)}`, 'PUT', body),
  remove: (id) => campaignRequest(`/${encodeURIComponent(id)}`, 'DELETE'),
  action: (id, action, body = {}) => campaignRequest(`/${encodeURIComponent(id)}/${encodeURIComponent(action)}`, 'POST', body),
  audience: (body, query) => campaignRequest(`/audience?${campaignQuery(query)}`, 'POST', body),
  recipients: (id, query) => campaignRequest(`/${encodeURIComponent(id)}/recipients?${campaignQuery(query)}`),
  trips: (q, id) => campaignRequest(`/trips?${campaignQuery({ q, id })}`),
  senders: () => campaignRequest('/senders'),
  saveSender: (body, id) => campaignRequest(`/senders${id ? `/${encodeURIComponent(id)}` : ''}`, id ? 'PUT' : 'POST', body),
  verifySender: (id) => campaignRequest(`/senders/${encodeURIComponent(id)}/verify`, 'POST', {}),
  testSender: (id) => campaignRequest(`/senders/${encodeURIComponent(id)}/test`, 'POST', {}),
  filters: () => campaignRequest('/filters'),
  saveFilter: (body) => campaignRequest('/filters', 'POST', body),
  deleteFilter: (id) => campaignRequest(`/filters/${encodeURIComponent(id)}`, 'DELETE'),
};

export const feedbackApi = {
  list: (params = {}) => fetchApi(`/feedback/admin?${encodeQueryString(params)}`),
  detail: (id) => fetchApi(`/feedback/admin/${encodeURIComponent(id)}`),
  attachment: (id) => fetchApi(`/feedback/${encodeURIComponent(id)}/attachment`),
  reply: (id, data) => fetchApi(`/feedback/admin/${encodeURIComponent(id)}/replies`, { method: 'POST', body: JSON.stringify(data) }),
  status: (id, status) => fetchApi(`/feedback/admin/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
};

export function toPublicAssetUrl(value) {
  const path = String(value || "").trim();
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const apiOrigin = String(BASE_URL).replace(/\/api\/?$/, "");
  return `${apiOrigin}${normalizedPath}`;
}

let authRedirectInProgress = false;

/** Clears admin session (same keys as Sidebar / Header logout). */
export function clearAdminSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
}

function isSessionExpiredResponse(response, data, hadToken) {
  if (!hadToken) return false;
  if (response?.status === 401) return true;
  const msg = String(data?.message || "").toLowerCase();
  return (
    msg.includes("invalid or expired token") ||
    msg.includes("jwt expired") ||
    msg.includes("token expired")
  );
}

/** Logout and send admin to login when the API rejects the bearer token. */
export function handleAdminSessionExpired() {
  if (authRedirectInProgress) return;
  authRedirectInProgress = true;
  clearAdminSession();
  const path = window.location.pathname || "";
  if (path !== ADMIN_LOGIN_PATH) {
    window.location.replace(`${ADMIN_LOGIN_PATH}?session=expired`);
  }
}

/**
 * Normalize query values so we never double-encode (e.g. literal `Greater%20Noida` → `Greater Noida`).
 * Also treats `+` as space (form-urlencoded convention).
 */
export function sanitizeQueryParamValue(value) {
  if (value == null) return "";
  let s = String(value).trim().replace(/\+/g, " ");
  if (!s) return "";
  for (let i = 0; i < 3; i += 1) {
    if (!/%[0-9A-Fa-f]{2}/.test(s)) break;
    try {
      const next = decodeURIComponent(s);
      if (next === s) break;
      s = next;
    } catch {
      break;
    }
  }
  return s.trim();
}

/**
 * RFC 3986-style query string: spaces encode as %20 (never `+`).
 * `URLSearchParams.toString()` uses `+` for spaces — avoid it for city names like "Greater Noida".
 */
export const encodeQueryString = (params = {}) =>
  Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => {
      const k = encodeURIComponent(String(key));
      const v = encodeURIComponent(sanitizeQueryParamValue(String(value)));
      return `${k}=${v}`;
    })
    .join("&");

/**
 * Generic fetch wrapper with error handling and automatic token inclusion
 * @param {string} endpoint - The API endpoint (e.g., '/admin/dashboard')
 * @param {object} options - Fetch options (method, body, headers, etc.)
 * @returns {Promise<any>} - The parsed JSON response
 */
async function fetchApi(endpoint, options = {}) {
  const token = localStorage.getItem("token");
  const hadToken = Boolean(token);

  const headers = {
    "Content-Type": "application/json",
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers,
  };

  try {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
      ...options,
      headers,
    });

    const contentType = response.headers?.get?.("content-type") || "";
    if (contentType.includes("text/html")) {
      const error = new Error(`API Error: Endpoint '${endpoint}' returned HTML instead of JSON. Check your API server and VITE_API_BASE_URL.`);
      error.status = response.status;
      throw error;
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (isSessionExpiredResponse(response, data, hadToken)) {
        handleAdminSessionExpired();
        throw new Error(data.message || "Session expired. Please sign in again.");
      }
      const error = new Error(data.message || `API Error: ${response.statusText}`);
      Object.assign(error, { code: data.code, correlationId: data.correlationId, nextAction: data.nextAction, status: response.status });
      throw error;
    }

    return data;
  } catch (error) {
    console.error(`Fetch error for ${endpoint}:`, error);
    throw error;
  }
}

// ─── Authentication API ───
export const authApi = {
  // Admin Login (Phone + Password) - For QuickShuttle Admin Dashboard
  login: (data) =>
    fetchApi("/auth/admin-login", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  registerAdmin: (data) =>
    fetchApi("/auth/register-admin", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  forgotPassword: (email) =>
    fetchApi("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  verifyResetOTP: (email, otp) =>
    fetchApi("/auth/verify-reset-otp", {
      method: "POST",
      body: JSON.stringify({ email, otp }),
    }),

  resetPassword: (email, otp, password) =>
    fetchApi("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ email, otp, password }),
    }),

  sendOtp: (phone) =>
    fetchApi("/auth/send-otp", {
      method: "POST",
      body: JSON.stringify({ phone }),
    }),

  verifyOtp: (phone, otp) =>
    fetchApi("/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify({ phone, otp }),
    }),

  driverLogin: (phone, password) =>
    fetchApi("/auth/driver-login", {
      method: "POST",
      body: JSON.stringify({ phone, password }),
    }),

  driverForgotPasswordSendOtp: (phone) =>
    fetchApi("/auth/driver/forgot-password/send-otp", {
      method: "POST",
      body: JSON.stringify({ phone }),
    }),

  driverForgotPasswordVerifyOtp: (phone, otp) =>
    fetchApi("/auth/driver/forgot-password/verify-otp", {
      method: "POST",
      body: JSON.stringify({ phone, otp }),
    }),

  driverForgotPasswordReset: (phone, otp, newPassword) =>
    fetchApi("/auth/driver/forgot-password/reset", {
      method: "POST",
      body: JSON.stringify({ phone, otp, newPassword }),
    }),

  // Admin Forgot Password (Phone SMS OTP)
  adminForgotPasswordSendOtp: (phone) =>
    fetchApi("/auth/admin/forgot-password/send-otp", {
      method: "POST",
      body: JSON.stringify({ phone }),
    }),

  adminForgotPasswordVerifyOtp: (phone, otp) =>
    fetchApi("/auth/admin/forgot-password/verify-otp", {
      method: "POST",
      body: JSON.stringify({ phone, otp }),
    }),

  adminForgotPasswordReset: (phone, otp, newPassword) =>
    fetchApi("/auth/admin/forgot-password/reset", {
      method: "POST",
      body: JSON.stringify({ phone, otp, newPassword }),
    }),
};

// ─── Public Contact API ───
export const contactApi = {
  submitInquiry: (payload) =>
    fetchApi("/contact", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

// ─── Admin Management API ───
export const supportApi = {
  submitPaymentHelpRequest: (payload) =>
    fetchApi("/support", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getMySupportRequests: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(
        ([, value]) => value !== undefined && value !== null && value !== "",
      ),
    ).toString();
    return fetchApi(`/support${query ? `?${query}` : ""}`);
  },
  getSupportRequest: (id) => fetchApi(`/support/${id}`),
};

export const adminApi = {
  // Bus Management
  getAllBuses: () => fetchApi("/admin/buses"),
  addBus: (busData) =>
    fetchApi("/admin/buses", {
      method: "POST",
      body: JSON.stringify(busData),
    }),
  updateBus: (id, busData) =>
    fetchApi(`/admin/buses/${id}`, {
      method: "PUT",
      body: JSON.stringify(busData),
    }),
  deleteBus: (id) =>
    fetchApi(`/admin/buses/${id}`, {
      method: "DELETE",
    }),

  // Seat layout templates (reusable bus cabin designs)
  getSeatLayoutTemplates: () => fetchApi("/admin/seat-layout-templates"),
  getSeatLayoutTemplate: (id) => fetchApi(`/admin/seat-layout-templates/${id}`),
  createSeatLayoutTemplate: (data) =>
    fetchApi("/admin/seat-layout-templates", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateSeatLayoutTemplate: (id, data) =>
    fetchApi(`/admin/seat-layout-templates/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteSeatLayoutTemplate: (id) =>
    fetchApi(`/admin/seat-layout-templates/${id}`, {
      method: "DELETE",
    }),

  // Route Management
  getAllRoutes: () => fetchApi("/admin/routes"),
  getRouteById: (id) => fetchApi(`/admin/routes/${id}`),
  copyRoute: (id) => fetchApi(`/admin/routes/${id}/copy`, { method: "POST" }),
  createRoute: (routeData) =>
    fetchApi("/admin/routes", {
      method: "POST",
      body: JSON.stringify(routeData),
    }),
  createReverseRoute: (id, body = {}) =>
    fetchApi(`/admin/routes/${id}/reverse`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateRoute: (id, routeData) =>
    fetchApi(`/admin/routes/${id}`, {
      method: "PUT",
      body: JSON.stringify(routeData),
    }),
  deleteRoute: (id) =>
    fetchApi(`/admin/routes/${id}`, {
      method: "DELETE",
    }),

  /** Driving directions (backend uses GOOGLE_MAPS_DIRECTIONS_API_KEY). */
  getDirectionsRoute: (body) =>
    fetchApi("/admin/maps/directions", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  /** Server-side Places Autocomplete (avoids broken Maps JS / browser widget). */
  searchPlacesAutocomplete: (input) =>
    fetchApi(`/admin/places/autocomplete?${new URLSearchParams({ input })}`),
  getPlaceDetails: (placeId) =>
    fetchApi(
      `/admin/places/details?${new URLSearchParams({ place_id: placeId })}`,
    ),

  // Schedule Management
  getAllSchedules: () => fetchApi("/admin/schedules"),
  copySchedule: (id) => fetchApi(`/admin/schedules/${id}/copy`, { method: "POST" }),
  getScheduleInstances: (id) => fetchApi(`/admin/schedules/${id}/instances`),
  updateScheduleInstanceStatus: (scheduleId, instanceId, status, assignmentVersion) =>
    fetchApi(`/admin/schedules/${scheduleId}/instances/${instanceId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, assignmentVersion }),
    }),
  previewScheduleInstance: (scheduleId, instanceId, payload) =>
    fetchApi(`/admin/schedules/${scheduleId}/instances/${instanceId}/impact`, { method: "POST", body: JSON.stringify(payload) }),
  updateScheduleInstance: (scheduleId, instanceId, payload) =>
    fetchApi(`/admin/schedules/${scheduleId}/instances/${instanceId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  overrideScheduleInstance: (scheduleId, instanceId, payload) =>
    fetchApi(`/admin/schedules/${scheduleId}/override/${instanceId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  createSchedule: (scheduleData) =>
    fetchApi("/admin/schedules", {
      method: "POST",
      body: JSON.stringify(scheduleData),
    }),
  updateSchedule: (id, scheduleData) =>
    fetchApi(`/admin/schedules/${id}`, {
      method: "PUT",
      body: JSON.stringify(scheduleData),
    }),
  updateDutyStatus: (id, dutyStatus) =>
    fetchApi(`/admin/schedules/${id}/duty-status`, {
      method: "PATCH",
      body: JSON.stringify({ dutyStatus }),
    }),
  updateScheduleVisibility: (id, isEnabled) =>
    fetchApi(`/admin/schedules/${id}/visibility`, {
      method: "PATCH",
      body: JSON.stringify({ isEnabled }),
    }),
  rescheduleJourney: (id, data) =>
    fetchApi(`/admin/schedules/${id}/reschedule`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteSchedule: (id) =>
    fetchApi(`/admin/schedules/${id}`, {
      method: "DELETE",
    }),

  // Driver Management
  getAllDrivers: () => fetchApi("/admin/drivers"),
  addDriver: (driverData) =>
    fetchApi("/admin/drivers", {
      method: "POST",
      body: JSON.stringify(driverData),
    }),
  updateDriver: (id, driverData) =>
    fetchApi(`/admin/drivers/${id}`, {
      method: "PUT",
      body: JSON.stringify(driverData),
    }),
  deleteDriver: (id) =>
    fetchApi(`/admin/drivers/${id}`, {
      method: "DELETE",
    }),

  // Passenger Management
  getAllPassengers: () => fetchApi("/admin/passengers"),
  getPassengerSettlementReport: (month) => fetchApi(`/admin/passengers/settlement-report?month=${encodeURIComponent(month)}`),
  getWalletSettlements: (id, page = 1) => fetchApi(`/admin/passengers/${encodeURIComponent(id)}/wallet-settlements?page=${page}`),
  getPlanSettlements: (id, page = 1) => fetchApi(`/admin/passengers/${encodeURIComponent(id)}/plan-settlements?page=${page}`),
  previewPlanSettlement: (id, entitlementId) => fetchApi(`/admin/passengers/${encodeURIComponent(id)}/plan-settlements/preview`, {
    method: 'POST', body: JSON.stringify({ entitlementId }),
  }),
  recordPlanSettlement: (id, data) => fetchApi(`/admin/passengers/${encodeURIComponent(id)}/plan-settlements`, {
    method: 'POST', body: JSON.stringify(data),
  }),
  recordWalletSettlement: (id, data) => fetchApi(`/admin/passengers/${encodeURIComponent(id)}/wallet-settlements`, {
    method: 'POST', body: JSON.stringify(data),
  }),

  // Offers & Discounts Management
  getAllOffers: () => fetchApi("/offers/admin"),
  getOfferPassengers: () => fetchApi("/offers/users"),
  createOffer: (offerData) =>
    fetchApi("/offers", {
      method: "POST",
      body: JSON.stringify(offerData),
    }),
  updateOffer: (id, offerData) =>
    fetchApi(`/offers/${id}`, {
      method: "PUT",
      body: JSON.stringify(offerData),
    }),
  deleteOffer: (id) =>
    fetchApi(`/offers/${id}`, {
      method: "DELETE",
    }),
  toggleOfferStatus: (id) =>
    fetchApi(`/offers/${id}/toggle`, {
      method: "PATCH",
    }),
  validateOffer: (payload) =>
    fetchApi("/offers/validate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Booking Management
  getAllBookings: () => fetchApi("/admin/bookings"),

  // Contact Inquiries (Admin)
  getContactInquiries: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).reduce((acc, [key, value]) => {
        if (value !== undefined && value !== null && value !== "") {
          acc[key] = String(value);
        }
        return acc;
      }, {})
    ).toString();

    return fetchApi(`/contact${query ? `?${query}` : ""}`);
  },
  deleteContactInquiry: (id) =>
    fetchApi(`/contact/${id}`, {
      method: "DELETE",
    }),

  // Need Help & Support Requests (Admin)
  getSupportRequests: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(
        ([, value]) => value !== undefined && value !== null && value !== "",
      ),
    ).toString();
    return fetchApi(`/support${query ? `?${query}` : ""}`);
  },
  getSupportRequest: (id) => fetchApi(`/support/${id}`),
  updateSupportRequestStatus: (id, data) =>
    fetchApi(`/support/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  // Admin Notification Read Tracking
  getNotificationReadStatus: () => fetchApi("/admin/notifications/read-status"),
  markAllNotificationsRead: (data = {}) =>
    fetchApi("/admin/notifications/mark-all-read", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  markNotificationsRead: (data = {}) =>
    fetchApi("/admin/notifications/mark-read", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  // Dashboard Statistics
  getDashboardStats: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== "")
    ).toString();
    return fetchApi(`/admin/dashboard${query ? `?${query}` : ""}`);
  },

  // Profile & Settings
  fetchAdminProfile: () => fetchApi("/admin/profile"),
  updateAdminProfile: (data) =>
    fetchApi("/admin/profile", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  changeAdminPassword: (data) =>
    fetchApi("/admin/change-password", {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  // Staff Management
  fetchStaffList: () => fetchApi("/admin/staff"),
  createStaff: (data) =>
    fetchApi("/admin/staff", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateStaff: (id, data) =>
    fetchApi(`/admin/staff/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteStaff: (id) =>
    fetchApi(`/admin/staff/${id}`, {
      method: "DELETE",
    }),

  // Transaction Management
  fetchTransactions: (params) => {
    const query = new URLSearchParams(params).toString();
    return fetchApi(`/admin/transactions?${query}`);
  },
  processRefund: (id) =>
    fetchApi(`/admin/refund/${id}`, {
      method: "PUT",
    }),
  deleteTransaction: (id) =>
    fetchApi(`/admin/transaction/${id}`, {
      method: "DELETE",
    }),
};

// ─── System Settings API ───
export const systemApi = {
  fetchSystemSettings: () => fetchApi("/settings"),
  updateSystemSettings: (data) =>
    fetchApi("/settings", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
};

export const publicSettingsApi = {
  fetchBusinessSettings: () => fetchApi("/settings/public"),
};

// ─── Customer / App API (Mounted on /api/app) ───
export const searchApi = {
  searchTrips: ({ startCity, endCity, journeyDate }) => {
    const query = encodeQueryString({ startCity, endCity, journeyDate });
    return fetchApi(`/search/trips?${query}`);
  },
};

export const customerApi = {
  getPassengerProfile: () => fetchApi("/app/profile"),
  updatePassengerProfile: (profileData) =>
    fetchApi("/app/profile", {
      method: "PUT",
      body: JSON.stringify(profileData),
    }),
  sendPassengerContactOtp: ({ type, value }) =>
    fetchApi("/app/profile/contact/send-otp", {
      method: "POST",
      body: JSON.stringify({ type, value }),
    }),
  verifyPassengerContactOtp: ({ type, value, otp }) =>
    fetchApi("/app/profile/contact/verify-otp", {
      method: "POST",
      body: JSON.stringify({ type, value, otp }),
    }),
  changePassengerPassword: (passwordData) =>
    fetchApi("/app/change-password", {
      method: "PUT",
      body: JSON.stringify(passwordData),
    }),
  searchBuses: (params = {}) => {
    const filtered = Object.entries(params).reduce((acc, [key, value]) => {
      if (value !== undefined && value !== null && value !== "") acc[key] = value;
      return acc;
    }, {});
    const query = encodeQueryString(filtered);
    return fetchApi(`/app/search?${query}`);
  },
  trackJourney: (journeyId) => fetchApi(`/app/track/${journeyId}`),
  getTripRouteData: (tripId) => fetchApi(`/app/trips/${tripId}/route-data`),
  getBusLayout: (busId) => fetchApi(`/app/layout/${busId}`),
  bookTicket: (bookingData) =>
    fetchApi("/app/book-ticket", {
      method: "POST",
      body: JSON.stringify(bookingData),
    }),
  verifyPayment: (paymentData) =>
    fetchApi("/payments/verify", {
      method: "POST",
      body: JSON.stringify(paymentData),
    }),
  getMyBookings: () => fetchApi("/app/my-bookings"),
  getScheduledTrips: (params = {}) => {
    const filtered = Object.entries(params).reduce((acc, [key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        acc[key] = String(value);
      }
      return acc;
    }, {});
    const query = encodeQueryString(filtered);

    return fetchApi(`/app/scheduled-trips${query ? `?${query}` : ""}`);
  },
  cancelBooking: (bookingId) =>
    fetchApi("/app/cancel-ticket", {
      method: "POST",
      body: JSON.stringify({ bookingId }),
    }),
  getAvailableRoutes: () => fetchApi("/app/routes"),
  getScheduleById: (scheduleId) => fetchApi(`/app/schedules/${scheduleId}`),
  getTicketByPNR: (pnr) => fetchApi(`/app/ticket/${pnr}`),
  validatePromoCode: (payload) =>
    fetchApi("/offers/validate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getPublicOffers: () => fetchApi("/app/offers"),
};

// ─── Payment Gateway API ───
export const paymentApi = {
  /**
   * Creates a PhonePe payment session for a real booking.
   * @param {{ amount: number, bookingId: string, userId: string }} payload
   */
  createOrder: (payload) =>
    fetchApi("/payments/create-order", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  /**
   * Verifies PhonePe status server-side and confirms the booking.
   * @param {{ merchantTransactionId, bookingId, transactionId }} payload
   */
  verifyPayment: (payload) =>
    fetchApi("/payments/verify", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

};

// ─── Driver Application API ───
export const driverApi = {
  fetchManifest: (scheduleId) => fetchApi(`/driver/manifest/${scheduleId}`),
  getStatus: () => fetchApi("/driver/status"),
  scanQR: (data) =>
    fetchApi("/driver/scan-qr", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  startJourney: (journeyId) =>
    fetchApi(`/driver/journey/${journeyId}/start`, {
      method: "PUT",
    }),
  endJourney: (journeyId) =>
    fetchApi(`/driver/journey/${journeyId}/end`, {
      method: "PUT",
    }),
  crossStop: (journeyId, stopIndex) =>
    fetchApi(`/driver/journey/${journeyId}/cross-stop`, {
      method: "PUT",
      body: JSON.stringify({ stop_index: stopIndex }),
    }),
  getTodaySchedule: () => fetchApi("/driver/today-journey"),
  updateTripStatus: (statusData) =>
    fetchApi("/driver/trip-status", {
      method: "PUT",
      body: JSON.stringify(statusData),
    }),
  getPassengerList: (tripId) => fetchApi(`/driver/passengers?tripId=${tripId}`),
  markPassengerBoarded: (data) =>
    fetchApi("/driver/board-user", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
};

const rideCommand = (path, payload = {}, method = "POST") => fetchApi(path, { method, body: JSON.stringify({ ...payload, idempotencyKey: payload.idempotencyKey || globalThis.crypto?.randomUUID?.() || `admin-${Date.now()}-${Math.random().toString(36).slice(2)}` }) });
export const ridePlansApi = {
  setRouteEligibility: (id, enabled) => rideCommand(`/admin/routes/${encodeURIComponent(id)}/ride-pack-eligibility`, { enabled }, "PUT"),
  setServiceEligibility: (id, enabled) => rideCommand(`/admin/schedules/${encodeURIComponent(id)}/ride-pack-eligibility`, { enabled }, "PUT"),
  capabilities: () => fetchApi("/admin/ride-plan-capabilities"),
  lookups: (params = {}) => fetchApi(`/admin/ride-plan-lookups?${encodeQueryString(params)}`),
  products: (params = {}) => fetchApi(`/admin/ride-products?${encodeQueryString(params)}`),
  product: (id) => fetchApi(`/admin/ride-products/${encodeURIComponent(id)}`),
  saveProduct: (payload, id) => rideCommand(`/admin/ride-products${id ? `/${encodeURIComponent(id)}` : ""}`, payload, id ? "PUT" : "POST"),
  updateProductSaleExpiry: (id, payload) => rideCommand(`/admin/ride-products/${encodeURIComponent(id)}/sale-expiry`, payload, "PUT"),
  productAction: (id, action, payload = {}) => rideCommand(`/admin/ride-products/${encodeURIComponent(id)}/${action}`, payload),
  deleteProduct: (id, payload = {}) => rideCommand(`/admin/ride-products/${encodeURIComponent(id)}`, payload, "DELETE"),
  seedDrafts: (payload) => rideCommand("/admin/ride-products/seed-drafts", payload),
  prices: (productVersionId, params = {}) => fetchApi(`/admin/product-prices?${encodeQueryString({ ...params, productVersionId })}`),
  savePrice: (payload, id) => rideCommand(`/admin/product-prices${id ? `/${encodeURIComponent(id)}` : ""}`, payload, id ? "PUT" : "POST"),
  records: (collection, params = {}) => fetchApi(`/admin/${collection}?${encodeQueryString(params)}`),
  record: (collection, id, params = {}) => fetchApi(`/admin/${collection}/${encodeURIComponent(id)}?${encodeQueryString(params)}`),
  operation: (collection, id, action, payload) => rideCommand(`/admin/${collection}/${encodeURIComponent(id)}/${action}`, payload),
  policies: (params = {}) => fetchApi(`/admin/ride-policies?${encodeQueryString(params)}`),
  savePolicy: (payload, id) => rideCommand(`/admin/ride-policies${id ? `/${encodeURIComponent(id)}` : ""}`, payload, id ? "PUT" : "POST"),
  deletePolicy: (id, payload = {}) => rideCommand(`/admin/ride-policies/${encodeURIComponent(id)}`, payload, "DELETE"),
  archivePolicy: (id, payload = {}) => rideCommand(`/admin/ride-policies/${encodeURIComponent(id)}/archive`, payload),
  publishPolicy: (id, payload) => rideCommand(`/admin/ride-policies/${encodeURIComponent(id)}/publish`, payload),
  calendars: (params = {}) => fetchApi(`/admin/ride-service-calendars?${encodeQueryString(params)}`),
  saveCalendar: (payload, id) => rideCommand(`/admin/ride-service-calendars${id ? `/${encodeURIComponent(id)}` : ""}`, payload, id ? "PUT" : "POST"),
  reports: (params = {}) => fetchApi(`/admin/ride-plan-reports?${encodeQueryString(params)}`),
  financePolicies: (params = {}) => fetchApi(`/admin/ride-plan-finance-policies?${encodeQueryString(params)}`),
  financePolicyPreview: (payload) => rideCommand("/admin/ride-plan-finance-policies/preview", payload),
  saveFinancePolicy: (payload) => rideCommand("/admin/ride-plan-finance-policies", payload),
  readiness: () => fetchApi("/admin/ride-plan-reports/readiness"),
  exportReport: (params) => fetchApi(`/admin/ride-plan-reports/export?${encodeQueryString(params)}`),
  retryRefund: (id, payload) => rideCommand(`/admin/ride-plan-reports/refunds/${encodeURIComponent(id)}/retry`, payload),
  runJobs: (payload) => rideCommand("/admin/ride-plan-reports/jobs", payload),
  publicPolicy: (type, params = {}) => fetchApi(`/app/policies/${encodeURIComponent(type)}?${encodeQueryString(params)}`),
};

export default {
  authApi,
  adminApi,
  systemApi,
  searchApi,
  customerApi,
  driverApi,
  paymentApi,
  supportApi,
};
