import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { publicSettingsApi } from "@/lib/api";
import {
  DEFAULT_BUSINESS_SETTINGS,
  LEGAL_BUSINESS_DETAILS,
} from "@/constants/businessSettings";

const BusinessSettingsContext = createContext(DEFAULT_BUSINESS_SETTINGS);

export function BusinessSettingsProvider({ children }) {
  const [remoteSettings, setRemoteSettings] = useState(null);

  useEffect(() => {
    let active = true;
    const loadSettings = () => {
      publicSettingsApi
        .fetchBusinessSettings()
        .then((response) => {
          if (active && response?.success && response?.data) {
            setRemoteSettings(response.data);
          }
        })
        .catch(() => {
          // Compliance-safe defaults remain visible when the API is unavailable.
        });
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") loadSettings();
    };

    loadSettings();
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  const value = useMemo(
    () => ({
      ...DEFAULT_BUSINESS_SETTINGS,
      ...(remoteSettings || {}),
      registeredBusinessName: LEGAL_BUSINESS_DETAILS.registeredTradeName,
      businessConstitution: LEGAL_BUSINESS_DETAILS.constitution,
      registeredBusinessAddress: LEGAL_BUSINESS_DETAILS.registeredAddress,
    }),
    [remoteSettings],
  );

  useEffect(() => {
    const script = document.getElementById("quickshuttle-structured-data");
    if (!script?.textContent) return;

    try {
      const structuredData = JSON.parse(script.textContent);
      const graph = Array.isArray(structuredData?.["@graph"])
        ? structuredData["@graph"]
        : [];
      const website = graph.find((item) => item?.["@type"] === "WebSite");
      const app = graph.find((item) => item?.["@type"] === "SoftwareApplication");
      const business = graph.find((item) => item?.["@type"] === "LocalBusiness");

      if (website) website.name = value.appName;
      if (app) app.name = value.appName;
      if (business) {
        business.name = LEGAL_BUSINESS_DETAILS.registeredTradeName;
        business.legalName = LEGAL_BUSINESS_DETAILS.proprietorName;
        business.alternateName = value.appName;
        business.telephone = value.supportPhone;
        business.email = value.supportEmail;
        business.address = {
          "@type": "PostalAddress",
          streetAddress: LEGAL_BUSINESS_DETAILS.registeredAddress,
          addressCountry: "IN",
        };
      }
      script.textContent = JSON.stringify(structuredData);
    } catch {
      // Static verified values stay available if structured data cannot be parsed.
    }
  }, [value]);

  return (
    <BusinessSettingsContext.Provider value={value}>
      {children}
    </BusinessSettingsContext.Provider>
  );
}

export const useBusinessSettings = () => useContext(BusinessSettingsContext);
