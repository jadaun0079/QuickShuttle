const permissions = [
  ["ride_catalogue_read", "Read catalogue and policies"], ["ride_catalogue_edit", "Edit draft products, prices and service eligibility"],
  ["ride_catalogue_publish", "Publish / pause product sales"], ["ride_policy_publish", "Publish verified customer policies"],
  ["ride_operations", "Inspect purchases and operate reservations"], ["ride_credit_adjust", "Adjust credits and issue compensation"],
  ["ride_fee_waive", "Waive cancellation fees"], ["ride_finance_refund", "Reconcile refunds and configure finance drafts"],
  ["ride_reports_read", "Read and export finance/usage reports"], ["ride_audit_read", "Read immutable audit history"],
];
export function RidePlanPermissionFields({ value = [], onChange, disabled }) {
  return <fieldset className="space-y-2 rounded-lg border p-3"><legend className="px-1 text-sm font-semibold">Ride-plan permissions</legend>
    <p className="text-xs text-muted-foreground">Superadmins have all permissions. Grant only the operational and financial actions this staff member needs.</p>
    {permissions.map(([key, label]) => <label key={key} className="flex min-h-9 items-center gap-2 text-xs"><input type="checkbox" disabled={disabled} checked={value.includes(key)} onChange={(e) => onChange(e.target.checked ? [...value, key] : value.filter((item) => item !== key))} />{label}</label>)}
  </fieldset>;
}
