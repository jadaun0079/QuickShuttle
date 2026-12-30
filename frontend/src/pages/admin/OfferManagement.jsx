import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Header } from "@/components/dashboard/Header"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"
import { adminApi } from "@/lib/api"
import { Pencil, Plus, Search, Trash2, X } from "lucide-react"
import { toast } from "react-hot-toast"

const INITIAL_FORM = {
  offerName: "",
  promoCode: "",
  discountType: "PERCENTAGE",
  discountValue: "",
  maxDiscountAmount: "",
  minJourneyValue: "0",
  targetAudience: "ALL",
  applicableUsers: [],
  validRoutes: [],
  maxTotalUses: "",
  usageLimitPerUser: "1",
  validFrom: "",
  validTo: "",
  isActive: true,
}

const AUDIENCE_OPTIONS = [
  { value: "ALL", label: "All Passengers" },
  { value: "NEW_USERS", label: "New Users (0 bookings)" },
  { value: "REGULAR_USERS", label: "Regular Users (2+ in 30d)" },
  { value: "DORMANT_USERS", label: "Dormant Users (inactive 30d)" },
  { value: "SPECIFIC", label: "Specific Passengers" },
]

const formatDateTime = (value) => {
  if (!value) return "-"
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return "-"
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
}

const toDateTimeInput = (value) => {
  if (!value) return ""
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return ""

  const pad = (num) => String(num).padStart(2, "0")
  const year = dt.getFullYear()
  const month = pad(dt.getMonth() + 1)
  const day = pad(dt.getDate())
  const hours = pad(dt.getHours())
  const minutes = pad(dt.getMinutes())

  return `${year}-${month}-${day}T${hours}:${minutes}`
}

const createPayload = (form) => {
  const payload = {
    offerName: form.offerName.trim(),
    promoCode: form.promoCode.trim().toUpperCase(),
    discountType: form.discountType,
    discountValue: Number(form.discountValue),
    minJourneyValue: Number(form.minJourneyValue || 0),
    targetAudience: form.targetAudience,
    applicableUsers:
      form.targetAudience === "SPECIFIC" ? form.applicableUsers : [],
    validRoutes: Array.isArray(form.validRoutes) ? form.validRoutes.filter(Boolean) : [],
    usageLimitPerUser: Number(form.usageLimitPerUser || 1),
    validFrom: new Date(form.validFrom).toISOString(),
    validTo: new Date(form.validTo).toISOString(),
    isActive: Boolean(form.isActive),
  }

  payload.maxDiscountAmount =
    form.maxDiscountAmount === "" || form.maxDiscountAmount === null
      ? null
      : Number(form.maxDiscountAmount)

  payload.maxTotalUses =
    form.maxTotalUses === "" || form.maxTotalUses === null
      ? null
      : Number(form.maxTotalUses)

  return payload
}

const getFlatDiscountError = (form) => {
  if (form.discountType !== "FLAT") return ""
  const discountValue = Number(form.discountValue)
  const minJourneyValue = Number(form.minJourneyValue)

  if (!Number.isFinite(discountValue) || discountValue <= 0) return ""
  if (!Number.isFinite(minJourneyValue) || minJourneyValue <= discountValue) {
    return "For FLAT offers, minimum journey value must be greater than discount value."
  }

  return ""
}

export default function OfferManagement() {
  const [offers, setOffers] = useState([])
  const [passengers, setPassengers] = useState([])
  const [routes, setRoutes] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingOffer, setEditingOffer] = useState(null)
  const [form, setForm] = useState(INITIAL_FORM)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const clearFlashMessages = () => {}

  const fetchOffers = useCallback(async () => {
    try {
      setLoading(true)
      clearFlashMessages()

      const data = await adminApi.getAllOffers()
      if (!data?.success) throw new Error(data?.message || "Failed to fetch offers")

      setOffers(Array.isArray(data.data) ? data.data : [])
    } catch (error) {
      toast.error(error.message || "Unable to fetch offers right now")
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchPassengers = useCallback(async () => {
    try {
      const data = await adminApi.getOfferPassengers()
      if (!data?.success) throw new Error(data?.message || "Failed to fetch passengers")

      setPassengers(Array.isArray(data.data) ? data.data : [])
    } catch (error) {
      toast.error(error.message || "Unable to fetch passengers")
    }
  }, [])

  const fetchRoutes = useCallback(async () => {
    try {
      const data = await adminApi.getAllRoutes()
      if (!data?.success) throw new Error(data?.message || "Failed to fetch routes")

      setRoutes(Array.isArray(data.data) ? data.data : [])
    } catch (error) {
      toast.error(error.message || "Unable to fetch routes")
    }
  }, [])

  useEffect(() => {
    fetchOffers()
    fetchPassengers()
    fetchRoutes()
  }, [fetchOffers, fetchPassengers, fetchRoutes])

  useEffect(() => {
    setCurrentPage(1)
  }, [pageSize])

  useEffect(() => {
    const pages = Math.max(1, Math.ceil(offers.length / pageSize))
    setCurrentPage((p) => Math.min(Math.max(1, p), pages))
  }, [offers.length, pageSize])

  const openCreateModal = () => {
    clearFlashMessages()
    setEditingOffer(null)
    setForm({ ...INITIAL_FORM, validFrom: toDateTimeInput(new Date()) })
    setIsModalOpen(true)
  }

  const openEditModal = (offer) => {
    clearFlashMessages()
    setEditingOffer(offer)

    setForm({
      offerName: offer.offerName || "",
      promoCode: offer.promoCode || "",
      discountType: offer.discountType || "PERCENTAGE",
      discountValue: String(offer.discountValue ?? ""),
      maxDiscountAmount:
        offer.maxDiscountAmount === null || offer.maxDiscountAmount === undefined
          ? ""
          : String(offer.maxDiscountAmount),
      minJourneyValue: String(offer.minJourneyValue ?? 0),
      targetAudience: offer.targetAudience || "ALL",
      applicableUsers: Array.isArray(offer.applicableUsers)
        ? offer.applicableUsers.map((user) => String(user._id || user))
        : [],
      validRoutes: Array.isArray(offer.validRoutes)
        ? offer.validRoutes.map((r) => String(r._id || r))
        : [],
      maxTotalUses:
        offer.maxTotalUses === null || offer.maxTotalUses === undefined
          ? ""
          : String(offer.maxTotalUses),
      usageLimitPerUser: String(offer.usageLimitPerUser ?? 1),
      validFrom: toDateTimeInput(offer.validFrom),
      validTo: toDateTimeInput(offer.validTo),
      isActive: Boolean(offer.isActive),
    })

    setIsModalOpen(true)
  }

  const closeModal = () => {
    setIsModalOpen(false)
    setEditingOffer(null)
    setForm(INITIAL_FORM)
  }

  const [routeSearch, setRouteSearch] = useState("")
  const [routeDropOpen, setRouteDropOpen] = useState(false)
  const routeDropRef = useRef(null)

  const [passengerSearch, setPassengerSearch] = useState("")
  const [passengerDropOpen, setPassengerDropOpen] = useState(false)
  const passengerDropRef = useRef(null)

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (routeDropRef.current && !routeDropRef.current.contains(e.target)) setRouteDropOpen(false)
      if (passengerDropRef.current && !passengerDropRef.current.contains(e.target)) setPassengerDropOpen(false)
    }
    document.addEventListener("mousedown", handleClickOutside, true)
    return () => document.removeEventListener("mousedown", handleClickOutside, true)
  }, [])

  const addRoute = (id) => {
    setForm((prev) => ({
      ...prev,
      validRoutes: prev.validRoutes.includes(id) ? prev.validRoutes : [...prev.validRoutes, id],
    }))
    setRouteSearch("")
    setRouteDropOpen(false)
  }

  const removeRoute = (id) => {
    setForm((prev) => ({
      ...prev,
      validRoutes: prev.validRoutes.filter((r) => r !== id),
    }))
  }

  const clearAllRoutes = () => {
    setForm((prev) => ({ ...prev, validRoutes: [] }))
  }

  const addPassenger = (id) => {
    setForm((prev) => ({
      ...prev,
      applicableUsers: prev.applicableUsers.includes(id) ? prev.applicableUsers : [...prev.applicableUsers, id],
    }))
    setPassengerSearch("")
    setPassengerDropOpen(false)
  }

  const removePassenger = (id) => {
    setForm((prev) => ({
      ...prev,
      applicableUsers: prev.applicableUsers.filter((u) => u !== id),
    }))
  }

  const filteredRoutes = useMemo(() => {
    const q = routeSearch.trim().toLowerCase()
    const selectedSet = new Set(form.validRoutes)
    return routes.filter((r) => {
      if (selectedSet.has(String(r._id))) return false
      if (!q) return true
      const name = (r.routeName || `${r.source?.name} ${r.destination?.name}`).toLowerCase()
      return name.includes(q)
    })
  }, [routes, routeSearch, form.validRoutes])

  const filteredPassengers = useMemo(() => {
    const q = passengerSearch.trim().toLowerCase()
    const selectedSet = new Set(form.applicableUsers)
    return passengers.filter((u) => {
      if (selectedSet.has(String(u._id))) return false
      if (!q) return true
      const label = `${u.name} ${u.phone} ${u.email || ""}`.toLowerCase()
      return label.includes(q)
    })
  }, [passengers, passengerSearch, form.applicableUsers])

  const selectedRouteObjects = useMemo(() => {
    const selectedSet = new Set(form.validRoutes)
    return routes.filter((r) => selectedSet.has(String(r._id)))
  }, [form.validRoutes, routes])

  const selectedPassengerObjects = useMemo(() => {
    const selectedSet = new Set(form.applicableUsers)
    return passengers.filter((u) => selectedSet.has(String(u._id)))
  }, [form.applicableUsers, passengers])

  const flatDiscountError = useMemo(() => getFlatDiscountError(form), [form])

  const handleFormSubmit = async (event) => {
    event.preventDefault()
    clearFlashMessages()

    if (!form.offerName.trim()) {
      toast.error("Offer name is required")
      return
    }

    if (!form.promoCode.trim()) {
      toast.error("Promo code is required")
      return
    }

    if (!form.validFrom || !form.validTo) {
      toast.error("Both validity dates are required")
      return
    }

    if (form.targetAudience === "SPECIFIC" && form.applicableUsers.length === 0) {
      toast.error("Select at least one passenger for SPECIFIC audience")
      return
    }

    if (!form.discountValue || Number(form.discountValue) <= 0) {
      toast.error("Discount value must be greater than 0")
      return
    }

    if (flatDiscountError) {
      toast.error(flatDiscountError)
      return
    }

    try {
      setSaving(true)

      const payload = createPayload(form)
      const isEdit = Boolean(editingOffer?._id)

      const data = isEdit
        ? await adminApi.updateOffer(editingOffer._id, payload)
        : await adminApi.createOffer(payload)

      if (!data?.success) throw new Error(data?.message || "Failed to save offer")

      const successMessage =
        data?.message || (isEdit ? "Offer updated successfully" : "Offer created successfully")
      const notificationSummary = data?.notificationSummary

      if (!isEdit && notificationSummary) {
        const sent = Number(notificationSummary.pushSent || 0)
        const disabled = Number(notificationSummary.pushDisabled || 0)
        const missing = Number(notificationSummary.missingToken || 0)
        const failed = Number(notificationSummary.pushFailed || 0)

        if (sent > 0) {
          toast.success(`${successMessage} ${sent} phone notification${sent === 1 ? "" : "s"} sent.`)
        } else {
          const reason = disabled > 0
            ? `${disabled} passenger${disabled === 1 ? " has" : "s have"} offer alerts disabled.`
            : missing > 0
              ? `${missing} passenger device${missing === 1 ? " is" : "s are"} not registered for push.`
              : failed > 0
                ? `${failed} push delivery attempt${failed === 1 ? "" : "s"} failed.`
                : "No passenger was eligible for a phone notification."
          toast(`${successMessage} ${reason}`, { icon: "⚠️", duration: 7000 })
        }
      } else {
        toast.success(successMessage)
      }
      closeModal()
      await fetchOffers()
    } catch (error) {
      toast.error(error.message || "Failed to save offer")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (offerId) => {
    clearFlashMessages()
    const shouldDelete = window.confirm("Delete this offer permanently?")
    if (!shouldDelete) return

    try {
      const data = await adminApi.deleteOffer(offerId)
      if (!data?.success) throw new Error(data?.message || "Failed to delete offer")

      toast.success(data?.message || "Offer deleted successfully")
      await fetchOffers()
    } catch (error) {
      toast.error(error.message || "Failed to delete offer")
    }
  }

  const handleToggleStatus = async (offerId) => {
    clearFlashMessages()

    try {
      const data = await adminApi.toggleOfferStatus(offerId)
      if (!data?.success) throw new Error(data?.message || "Failed to update offer status")

      toast.success(data.message || "Offer status updated")
      await fetchOffers()
    } catch (error) {
      toast.error(error.message || "Failed to update offer status")
    }
  }

  const totalPages = Math.max(1, Math.ceil(offers.length / pageSize))
  const safeCurrentPage = Math.min(currentPage, totalPages)
  const paginatedOffers = useMemo(
    () =>
      offers.slice(
        (safeCurrentPage - 1) * pageSize,
        safeCurrentPage * pageSize,
      ),
    [offers, safeCurrentPage, pageSize],
  )

  return (
    <div className="flex flex-col">
      <Header
        title="Discount & Offers"
        subtitle="Create combos, promo campaigns and smart discounts"
      />

      <div className="space-y-5 p-4 md:p-6">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Discount & Offers</h2>
            <p className="text-sm text-slate-500">
              Manage promo code campaigns for all passengers or selected passengers.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#003152] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#002743]"
          >
            <Plus className="h-4 w-4" />
            Add New Offer
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Promo Code
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Type
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Value
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Validity
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Target
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Status
                </th>
                <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Actions
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-sm text-slate-500"
                  >
                    Loading offers...
                  </td>
                </tr>
              ) : offers.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-sm text-slate-500"
                  >
                    No offers created yet.
                  </td>
                </tr>
              ) : (
                paginatedOffers.map((offer) => (
                  <tr key={offer._id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold text-slate-900">{offer.promoCode}</p>
                      <p className="text-xs text-slate-500">{offer.offerName}</p>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-700">
                      {offer.discountType}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-700">
                      {offer.discountType === "PERCENTAGE"
                        ? `${offer.discountValue}%`
                        : `₹${offer.discountValue}`}
                      {offer.discountType === "PERCENTAGE" &&
                      Number.isFinite(offer.maxDiscountAmount) ? (
                        <p className="text-xs text-slate-500">
                          Max ₹{offer.maxDiscountAmount}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-700">
                      <p>{formatDateTime(offer.validFrom)}</p>
                      <p className="text-xs text-slate-500">to {formatDateTime(offer.validTo)}</p>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-700">
                      <p>{AUDIENCE_OPTIONS.find((a) => a.value === offer.targetAudience)?.label || offer.targetAudience}</p>
                      {offer.targetAudience === "SPECIFIC" && (
                        <p className="text-xs text-slate-500">{offer.applicableUsers?.length || 0} users</p>
                      )}
                      {Array.isArray(offer.validRoutes) && offer.validRoutes.length > 0 && (
                        <p className="mt-0.5 text-xs text-blue-600">{offer.validRoutes.length} route(s)</p>
                      )}
                      {offer.maxTotalUses != null && (
                        <p className="mt-0.5 text-xs text-slate-500">Cap: {offer.currentTotalUses || 0}/{offer.maxTotalUses}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(offer._id)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
                          offer.isActive ? "bg-emerald-500" : "bg-slate-300"
                        }`}
                        aria-label="Toggle offer status"
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            offer.isActive ? "translate-x-5" : "translate-x-1"
                          }`}
                        />
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(offer)}
                          className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
                          aria-label="Edit offer"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(offer._id)}
                          className="rounded-md border border-red-200 p-2 text-red-600 hover:bg-red-50"
                          aria-label="Delete offer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>

          <DataTablePagination
            totalItems={offers.length}
            currentPage={safeCurrentPage}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            itemLabel="offers"
            loading={loading}
            hidden={loading || offers.length === 0}
            className="border-t border-slate-100 px-4 py-3 sm:px-6"
          />
        </div>
      </div>

      {isModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-white shadow-2xl">
            <div className="border-b border-slate-200 px-5 py-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingOffer ? "Edit Offer" : "Add New Offer"}
              </h3>
              <p className="text-sm text-slate-500">
                Configure discount type, targeting and validity window.
              </p>
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-5 p-5">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Offer Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.offerName}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, offerName: event.target.value }))
                    }
                    placeholder="Diwali Dhamaka"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#003152] focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Promo Code <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.promoCode}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        promoCode: event.target.value.replace(/\s/g, "").toUpperCase(),
                      }))
                    }
                    placeholder="DIWALI50"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[#003152] focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Discount Type <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={form.discountType}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, discountType: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#003152] focus:outline-none"
                  >
                    <option value="PERCENTAGE">PERCENTAGE</option>
                    <option value="FLAT">FLAT</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Discount Value <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.discountValue}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, discountValue: event.target.value }))
                    }
                    placeholder={form.discountType === "PERCENTAGE" ? "10" : "100"}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                      flatDiscountError
                        ? "border-red-400 focus:border-red-500"
                        : "border-slate-300 focus:border-[#003152]"
                    }`}
                    required
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Max Discount Amount
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.maxDiscountAmount}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        maxDiscountAmount: event.target.value,
                      }))
                    }
                    placeholder="Optional"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#003152] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Minimum Journey Value
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.minJourneyValue}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        minJourneyValue: event.target.value,
                      }))
                    }
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                      flatDiscountError
                        ? "border-red-400 focus:border-red-500"
                        : "border-slate-300 focus:border-[#003152]"
                    }`}
                  />
                  {flatDiscountError ? (
                    <p className="mt-1 text-xs font-medium text-red-600">
                      {flatDiscountError}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Usage Limit Per User
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={form.usageLimitPerUser}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        usageLimitPerUser: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#003152] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Valid From <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={form.validFrom}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, validFrom: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#003152] focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Valid To <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={form.validTo}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, validTo: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#003152] focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Target Audience
                  </label>
                  <select
                    value={form.targetAudience}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        targetAudience: event.target.value,
                        applicableUsers: event.target.value === "SPECIFIC" ? prev.applicableUsers : [],
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#003152] focus:outline-none"
                  >
                    {AUDIENCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {form.targetAudience === "SPECIFIC" ? (
                  <div ref={passengerDropRef}>
                    <label className="mb-1.5 block text-sm font-medium text-slate-700">
                      Select Passengers <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <div className="flex items-center rounded-lg border border-slate-300 bg-white px-3 py-2">
                        <Search size={14} className="mr-2 shrink-0 text-slate-400" />
                        <input
                          type="text"
                          value={passengerSearch}
                          onChange={(e) => { setPassengerSearch(e.target.value); setPassengerDropOpen(true) }}
                          onFocus={() => setPassengerDropOpen(true)}
                          placeholder="Search passengers by name or phone…"
                          className="w-full text-sm outline-none placeholder:text-slate-400"
                        />
                      </div>
                      {passengerDropOpen && filteredPassengers.length > 0 && (
                        <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                          {filteredPassengers.map((u) => (
                            <button
                              key={u._id}
                              type="button"
                              onClick={() => addPassenger(String(u._id))}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                            >
                              <span className="font-medium">{u.name}</span>
                              <span className="text-xs text-slate-400">{u.phone}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {selectedPassengerObjects.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {selectedPassengerObjects.map((u) => (
                          <span
                            key={u._id}
                            className="inline-flex items-center gap-1 rounded-full bg-[#003152]/10 py-1 pl-2.5 pr-1.5 text-xs font-medium text-[#003152]"
                          >
                            {u.name} ({u.phone})
                            <button
                              type="button"
                              onClick={() => removePassenger(String(u._id))}
                              className="rounded-full p-0.5 hover:bg-[#003152]/20"
                              aria-label={`Remove ${u.name}`}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}

                <div ref={routeDropRef}>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="block text-sm font-medium text-slate-700">
                      Valid Routes
                    </label>
                    {form.validRoutes.length > 0 && (
                      <button
                        type="button"
                        onClick={clearAllRoutes}
                        className="text-xs font-medium text-emerald-600 hover:text-emerald-800"
                      >
                        All Routes
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <div className="flex items-center rounded-lg border border-slate-300 bg-white px-3 py-2">
                      <Search size={14} className="mr-2 shrink-0 text-slate-400" />
                      <input
                        type="text"
                        value={routeSearch}
                        onChange={(e) => { setRouteSearch(e.target.value); setRouteDropOpen(true) }}
                        onFocus={() => setRouteDropOpen(true)}
                        placeholder="Search routes…"
                        className="w-full text-sm outline-none placeholder:text-slate-400"
                      />
                    </div>
                    {routeDropOpen && filteredRoutes.length > 0 && (
                      <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                        {filteredRoutes.map((r) => (
                          <button
                            key={r._id}
                            type="button"
                            onClick={() => addRoute(String(r._id))}
                            className="w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                          >
                            {r.routeName || `${r.source?.name} → ${r.destination?.name}`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {selectedRouteObjects.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedRouteObjects.map((r) => (
                        <span
                          key={r._id}
                          className="inline-flex items-center gap-1 rounded-full bg-blue-100 py-1 pl-2.5 pr-1.5 text-xs font-medium text-blue-800"
                        >
                          {r.routeName || `${r.source?.name} → ${r.destination?.name}`}
                          <button
                            type="button"
                            onClick={() => removeRoute(String(r._id))}
                            className="rounded-full p-0.5 hover:bg-blue-200"
                            aria-label="Remove route"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="mt-2 inline-block rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">
                      Valid on all routes
                    </span>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Maximum Total Uses (Global Cap)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={form.maxTotalUses}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        maxTotalUses: event.target.value,
                      }))
                    }
                    placeholder="Leave empty for unlimited"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#003152] focus:outline-none"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Total number of times this offer can be redeemed across all users.
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, isActive: event.target.checked }))
                  }
                />
                Keep offer active after save
              </label>

              <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#003152] px-4 py-2 text-sm font-semibold text-white hover:bg-[#002743] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {saving
                    ? "Saving..."
                    : editingOffer
                    ? "Update Offer"
                    : "Create Offer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  )
}
