import { useState, useEffect } from "react";
import { systemApi } from "@/lib/api";
import { Header } from "@/components/dashboard/Header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ShieldAlert, Bell, Loader2, Save, Percent, Shield, Flag } from "lucide-react";
import { BusinessContactSettingsCard } from "./components/BusinessContactSettingsCard";
import { DutyEscalationSettingsCard } from "./components/DutyEscalationSettingsCard";
import { MobileAppUpdatesCard } from "./components/MobileAppUpdatesCard";

export default function SystemSettings() {
  const [settings, setSettings] = useState({
    appName: "QuickShuttle",
    supportEmail: "",
    supportPhone: "",
    supportWhatsApp: "",
    registeredBusinessName: "",
    registeredBusinessAddress: "",
    supportHours: "",
    grievanceOfficerName: "",
    taxPercentage: 0,
    convenienceFee: 0,
    isMaintenanceMode: false,
    enableSmsNotifications: true,
    enableEmailNotifications: true,
    enableStaffAdminLogin: false,
    notificationRetentionDays: 30,
    dutyEscalationChannel: "CALL",
    allowDriverEndJourneyAnywhere: false,
    passengerSoftUpdateEnabled: true,
    latestPassengerAppVersion: "1.0.4",
    passengerAndroidStoreUrl: "https://play.google.com/store/apps/details?id=com.quickshuttle.passenger",
    passengerIosStoreUrl: "https://apps.apple.com/in/app/quickshuttle/id6800335430",
    passengerUpdateTitle: "Update available",
    passengerUpdateMessage: "A newer version of QuickShuttle is ready. Update now for the latest features and fixes.",
    driverSoftUpdateEnabled: true,
    latestDriverAppVersion: "1.0.1",
    driverAndroidStoreUrl: "https://play.google.com/store/apps/details?id=com.quickshuttle.driver",
    driverIosStoreUrl: "",
    driverUpdateTitle: "Update available",
    driverUpdateMessage: "A newer version of the QuickShuttle Driver app is ready. Please update for the latest duty and scanning improvements.",
  });
  const [loading, setLoading] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const res = await systemApi.fetchSystemSettings();
      if (res.success && res.data) {
        setSettings((current) => ({
          ...current,
          ...res.data,
          dutyEscalationChannel: res.data.dutyEscalationChannel || "CALL",
        }));
      }
    } catch (error) {
      console.error("Failed to load settings", error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitLoading(true);
    setMessage({ type: "", text: "" });
    try {
      await systemApi.updateSystemSettings(settings);
      setMessage({ type: "success", text: "Global settings updated successfully." });
    } catch (error) {
      setMessage({ type: "error", text: error.message || "Failed to update settings." });
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleBusinessSettingChange = (field, value) => {
    setSettings((current) => ({ ...current, [field]: value }));
  };

  if (loading) {
    return (
      <div className="flex flex-col">
        <Header title="System Preferences" />
        <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <Header title="System Preferences" subtitle="Global application configuration" />
      <div className="flex-1 space-y-4 sm:space-y-6 p-4 sm:p-6">

        {message.text && (
          <div className={`p-4 rounded-lg border ${message.type === 'error' ? 'bg-destructive/10 text-destructive border-destructive/20' : 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'}`}>
            {message.text}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-4 sm:gap-6 md:grid-cols-2">
            
            <BusinessContactSettingsCard
              settings={settings}
              onChange={handleBusinessSettingChange}
            />

            <MobileAppUpdatesCard
              settings={settings}
              onChange={handleBusinessSettingChange}
            />

            {/* Financial Settings */}
            <Card className="bg-card">
              <CardHeader className="p-4 sm:p-6 uppercase">
                <CardTitle className="flex items-center gap-2 text-lg font-semibold">
                  <Percent className="h-5 w-5" />
                  Financial Constraints
                </CardTitle>
                <CardDescription>Tax and service fee configuration</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-6 pt-0 sm:pt-0">
                <div className="space-y-2">
                  <Label htmlFor="tax">Tax Percentage (%)</Label>
                  <Input 
                    id="tax" 
                    type="number" 
                    value={settings.taxPercentage} 
                    disabled
                    readOnly
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fee">Convenience Fee (₹)</Label>
                  <Input 
                    id="fee" 
                    type="number" 
                    value={settings.convenienceFee} 
                    disabled
                    readOnly
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Financial constraints are locked from this panel.
                </p>
              </CardContent>
            </Card>

            <DutyEscalationSettingsCard
              value={settings.dutyEscalationChannel}
              onChange={(dutyEscalationChannel) =>
                setSettings((current) => ({ ...current, dutyEscalationChannel }))
              }
            />

            {/* System Status */}
            <Card className="bg-card border-destructive/20">
              <CardHeader className="p-4 sm:p-6">
                <CardTitle className="flex items-center gap-2 text-lg font-semibold text-destructive">
                  <ShieldAlert className="h-5 w-5" />
                  Critical Controls
                </CardTitle>
                <CardDescription>System-wide accessibility overrides</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 sm:space-y-6 p-4 sm:p-6 pt-0 sm:pt-0">
                <div className="space-y-3 sm:space-y-4">
                    <div className="flex items-center justify-between rounded-lg border p-3 sm:p-4">
                        <div className="space-y-0.5">
                            <Label className="flex items-center gap-2 text-xs sm:text-sm">
                            <Shield size={14} /> Staff Dashboard Access
                            </Label>
                        </div>
                        <Switch 
                            checked={settings.enableStaffAdminLogin} 
                            onCheckedChange={checked => setSettings({...settings, enableStaffAdminLogin: checked})} 
                        />
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-lg border p-3 sm:p-4">
                        <div className="space-y-0.5">
                            <Label htmlFor="allowDriverEndJourneyAnywhere" className="flex items-center gap-2 text-xs sm:text-sm">
                            <Flag size={14} /> Driver Can End Trip Anywhere
                            </Label>
                            <p className="text-[10px] sm:text-xs text-muted-foreground">
                              When on, drivers can tap End at any point to finish an ongoing trip. When off, End unlocks only at the final stop.
                            </p>
                        </div>
                        <Switch
                            id="allowDriverEndJourneyAnywhere"
                            checked={Boolean(settings.allowDriverEndJourneyAnywhere)}
                            onCheckedChange={checked => setSettings({...settings, allowDriverEndJourneyAnywhere: checked})}
                        />
                    </div>

                    <div className="rounded-lg border p-3 sm:p-4">
                      <div className="space-y-2">
                        <Label htmlFor="notificationRetentionDays" className="flex items-center gap-2 text-xs sm:text-sm">
                          <Bell size={14} /> Driver Notification Visibility (days)
                        </Label>
                        <Input
                          id="notificationRetentionDays"
                          type="number"
                          min={1}
                          max={365}
                          value={settings.notificationRetentionDays ?? 30}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              notificationRetentionDays: Number(e.target.value) || 1,
                            })
                          }
                        />
                        <p className="text-[10px] sm:text-xs text-muted-foreground">
                          The driver app will show notifications from the last selected number of days.
                        </p>
                      </div>
                    </div>
                </div>
              </CardContent>
            </Card>

          </div>

          <div className="flex justify-end pt-4">
            <Button size="lg" type="submit" disabled={submitLoading}>
              {submitLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Save All Preferences
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
