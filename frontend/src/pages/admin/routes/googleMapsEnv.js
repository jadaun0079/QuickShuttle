/** Maps JavaScript API key (interactive map, geometry decode). */
export function getMapsJavaScriptKey() {
  return (
    import.meta.env.VITE_GOOGLE_MAPS_JS_API_KEY?.trim() ||
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ||
    import.meta.env.VITE_GOOGLE_MAPS_PLACES_API_KEY?.trim() ||
    ""
  )
}

/**
 * Options for useJsApiLoader — must match everywhere in the app.
 * A second call with different id/libraries/options throws: "Loader must not be called again with different options".
 */
export const GOOGLE_MAPS_JS_LOADER_SHARED = Object.freeze({
  id: "quickshuttle-google-maps-shared",
  libraries: ["places", "geometry"],
  version: "weekly",
  preventGoogleFontsLoading: true,
})
