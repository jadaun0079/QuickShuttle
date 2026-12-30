function searchPoint(query, prefix) {
  const groups = query[`${prefix}GroupIds`];
  if (groups !== undefined && groups !== '') {
    let ids;
    try { ids = JSON.parse(groups); } catch { throw new Error('Choose a valid pickup and drop stop.'); }
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 ||
      ids.some((id) => typeof id !== 'string' || !id.trim() || id.length > 128)) {
      throw new Error('Choose a valid pickup and drop stop.');
    }
    return { groupIds: new Set(ids.map((id) => id.trim())) };
  }
  const lat = query[`${prefix}Lat`], lng = query[`${prefix}Lng`];
  if (lat === undefined && lng === undefined) return null;
  if (lat == null || lng == null || lat === '' || lng === '' ||
    !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng)) || Math.abs(Number(lat)) > 90 || Math.abs(Number(lng)) > 180) {
    throw new Error('Choose a valid pickup and drop stop.');
  }
  return { lat: Number(lat), lng: Number(lng) };
}
const matchesSearchPoint = (point, selected) => selected.groupIds
  ? selected.groupIds.has(String(point?.stopGroupId || point?.stopKey || '').trim())
  : point?.lat != null && point?.lng != null && Number(point.lat) === selected.lat && Number(point.lng) === selected.lng;
module.exports = { searchPoint, matchesSearchPoint };
