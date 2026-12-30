const { randomUUID } = require("crypto");
const {
  extractRequestId,
  getRequiredMsg91Config,
  requestMsg91,
  toMsg91Mobile,
} = require("./msg91Client");

const CALL_POLL_INTERVAL_MS = 1000;
const CALL_ROUTING_TIMEOUT_MS = 15000;
const DELIVERED_CALL_STATUSES = new Set([
  "answered",
  "completed",
  "delivered",
  "in-progress",
  "ringing",
]);
const FAILED_CALL_STATUSES = new Set([
  "busy",
  "canceled",
  "cancelled",
  "failed",
  "no-answer",
  "rejected",
]);

const wait = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

const parseNotification = (notification) => {
  const rawMessage = String(
    notification?.failureReason ||
      notification?.messageText ||
      notification?.message ||
      notification?.error ||
      "",
  );
  const params = new URLSearchParams(rawMessage);
  return {
    errorCode:
      String(
        notification?.errorCode ||
          notification?.code ||
          params.get("ErrorCode") ||
          "",
      ) || null,
    errorMessage:
      params.get("Msg") ||
      params.get("Message") ||
      rawMessage ||
      null,
  };
};

const collectObjects = (value, output = [], depth = 0) => {
  if (!value || typeof value !== "object" || depth > 6) return output;
  output.push(value);
  for (const nested of Object.values(value)) {
    if (nested && typeof nested === "object") {
      collectObjects(nested, output, depth + 1);
    }
  }
  return output;
};

const findCallRecord = (payload, callReference) => {
  const reference = String(callReference || "").replace(/^crqid:/, "");
  const records = collectObjects(payload).filter((item) => {
    const status = item?.status || item?.call_status || item?.callStatus || item?.eventName;
    return status && (
      item?.uuid ||
      item?.UUID ||
      item?.CRQID ||
      item?.crqid ||
      item?.destination ||
      item?.failureReason
    );
  });

  return records.find((item) =>
    [item.uuid, item.UUID, item.CRQID, item.crqid]
      .filter(Boolean)
      .some((value) => String(value) === reference),
  ) || records[0] || null;
};

const getAdminVoiceCallStatus = async (callSid) => {
  if (!callSid) {
    return {
      success: false,
      pending: false,
      sid: null,
      status: "not-configured",
      errorMessage: "MSG91 call reference is missing.",
    };
  }

  try {
    getRequiredMsg91Config(["MSG91_AUTH_KEY"]);
    const usesCrqid = String(callSid).startsWith("crqid:");
    const response = await requestMsg91({
      method: "get",
      url: usesCrqid
        ? "/voice/call-logs/"
        : `/voice/call-logs/${encodeURIComponent(callSid)}`,
    });
    const call = findCallRecord(response, callSid);

    if (!call) {
      return {
        success: false,
        pending: true,
        sid: callSid,
        status: "queued",
        errorCode: null,
        errorMessage: null,
      };
    }

    const status = String(
      call.status || call.call_status || call.callStatus || call.eventName || "unknown",
    ).toLowerCase();
    const success = DELIVERED_CALL_STATUSES.has(status);
    const failed = FAILED_CALL_STATUSES.has(status);
    const failure = failed ? parseNotification(call) : {};

    return {
      success,
      pending: !success && !failed,
      sid: extractRequestId(call) || callSid,
      status,
      errorCode: failure.errorCode || null,
      errorMessage: failure.errorMessage || null,
    };
  } catch (error) {
    const isConfigurationError = [
      "MSG91_AUTH",
      "MSG91_CALLER_ID",
      "MSG91_CONFIG",
      "MSG91_FLOW",
      "MSG91_TEMPLATE",
    ].includes(String(error?.code || ""));
    return {
      success: false,
      pending: !isConfigurationError,
      sid: callSid,
      status: isConfigurationError ? "not-configured" : "unknown",
      errorCode: error.code ? String(error.code) : null,
      errorMessage: error.message,
    };
  }
};

const waitForCallRouting = async (callSid) => {
  const deadline = Date.now() + CALL_ROUTING_TIMEOUT_MS;
  let result = await getAdminVoiceCallStatus(callSid);

  while (result.pending && Date.now() < deadline) {
    await wait(CALL_POLL_INTERVAL_MS);
    result = await getAdminVoiceCallStatus(callSid);
  }

  return result;
};

const makeAdminVoiceCall = async (
  adminPhone,
  driverName,
  busNumber,
  reason,
  routeName = "Unknown Route",
) => {
  try {
    const config = getRequiredMsg91Config([
      "MSG91_AUTH_KEY",
      "MSG91_VOICE_FLOW_ID",
      "MSG91_VOICE_CALLER_ID",
    ]);
    const crqid = `qs_${randomUUID().replace(/-/g, "")}`;
    const body = {
      template: config.MSG91_VOICE_FLOW_ID,
      caller_id: config.MSG91_VOICE_CALLER_ID,
      client_number: toMsg91Mobile(adminPhone),
      CRQID: crqid,
      variables: {
        DRIVER_NAME: { type: "text", value: String(driverName || "Driver") },
        BUS_NUMBER: { type: "text", value: String(busNumber || "Unknown") },
        ROUTE_NAME: { type: "text", value: String(routeName || "Unknown Route") },
        REASON: { type: "text", value: String(reason || "requires attention") },
      },
    };
    const callbackUrl = String(process.env.MSG91_VOICE_CALLBACK_URL || "").trim();
    if (callbackUrl) body.callback_url = callbackUrl;

    const response = await requestMsg91({
      method: "post",
      url: "/voice/call/",
      data: body,
    });
    const callSid = extractRequestId(response) || `crqid:${crqid}`;
    console.log(`[MSG91] Voice call queued sid=${callSid} to=${adminPhone}`);

    const result = await waitForCallRouting(callSid);
    if (result.success) {
      console.log(
        `[MSG91] Voice call routed sid=${result.sid} status=${result.status} driver=${driverName}`,
      );
    } else if (result.pending) {
      console.warn(
        `[MSG91] Voice call still pending sid=${result.sid} status=${result.status}`,
      );
    } else {
      console.error(
        `[MSG91] Voice call failed sid=${result.sid} status=${result.status}` +
          `${result.errorCode ? ` error=${result.errorCode}` : ""}` +
          `${result.errorMessage ? ` message=${result.errorMessage}` : ""}`,
      );
    }

    return result;
  } catch (error) {
    const notConfigured = error?.code === "MSG91_CONFIG";
    console.error(`[MSG91] Failed to create voice call: ${error.message}`);
    return {
      success: false,
      pending: false,
      sid: null,
      status: notConfigured ? "not-configured" : "provider-error",
      errorCode: error.code ? String(error.code) : null,
      errorMessage: error.message,
    };
  }
};

const makeAdminWhatsAppAlert = async (adminPhone, details = {}) => {
  try {
    const config = getRequiredMsg91Config([
      "MSG91_AUTH_KEY",
      "MSG91_WHATSAPP_INTEGRATED_NUMBER",
      "MSG91_WHATSAPP_TEMPLATE_NAME",
      "MSG91_WHATSAPP_TEMPLATE_NAMESPACE",
    ]);
    const crqid = `qs_${randomUUID().replace(/-/g, "")}`;
    const values = [
      details.driverName || "Driver",
      details.driverPhone || "Not available",
      details.busName || "Unknown",
      details.busNumber || "Unknown",
      details.busTiming || "Unknown",
      details.routeName || "Unknown Route",
      details.reason || "requires attention",
    ];
    const components = Object.fromEntries(
      values.map((value, index) => [
        `body_${index + 1}`,
        { type: "text", value: String(value) },
      ]),
    );

    const response = await requestMsg91({
      method: "post",
      url: "/whatsapp/whatsapp-outbound-message/bulk/",
      data: {
        integrated_number: toMsg91Mobile(
          config.MSG91_WHATSAPP_INTEGRATED_NUMBER,
        ),
        content_type: "template",
        CRQID: crqid,
        payload: {
          messaging_product: "whatsapp",
          type: "template",
          template: {
            name: config.MSG91_WHATSAPP_TEMPLATE_NAME,
            language: {
              code: String(
                process.env.MSG91_WHATSAPP_TEMPLATE_LANGUAGE || "en",
              ).trim(),
              policy: "deterministic",
            },
            namespace: config.MSG91_WHATSAPP_TEMPLATE_NAMESPACE,
            to_and_components: [
              {
                to: [toMsg91Mobile(adminPhone)],
                components,
              },
            ],
          },
        },
      },
    });
    const sid = extractRequestId(response) || `crqid:${crqid}`;
    console.log(`[MSG91] WhatsApp duty escalation queued sid=${sid} to=${adminPhone}`);
    return {
      success: true,
      pending: false,
      sid,
      status: "queued",
      errorCode: null,
      errorMessage: null,
    };
  } catch (error) {
    const notConfigured = error?.code === "MSG91_CONFIG";
    console.error(`[MSG91] Failed to send WhatsApp duty escalation: ${error.message}`);
    return {
      success: false,
      pending: false,
      sid: null,
      status: notConfigured ? "not-configured" : "provider-error",
      errorCode: error.code ? String(error.code) : null,
      errorMessage: error.message,
    };
  }
};

module.exports = {
  FAILED_CALL_STATUSES,
  getAdminVoiceCallStatus,
  makeAdminVoiceCall,
  makeAdminWhatsAppAlert,
  parseNotification,
};
