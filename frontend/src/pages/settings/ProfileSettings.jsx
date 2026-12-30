import { useState, useEffect } from "react";
import { adminApi } from "@/lib/api";
import { Header } from "@/components/dashboard/Header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { User, KeyRound, Loader2, CheckCircle, AlertCircle, Eye, EyeOff } from "lucide-react";

export default function ProfileSettings() {
  const [profile, setProfile] = useState({ name: "", email: "", phone: "", department: "" });
  const [passwordForm, setPasswordForm] = useState({ oldPassword: "", newPassword: "", confirmPassword: "" });
  const [profileMsg, setProfileMsg] = useState({ type: "", text: "" });
  const [passMsg, setPassMsg] = useState({ type: "", text: "" });
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [loadingPass, setLoadingPass] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConf, setShowConf] = useState(false);

  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    try {
      const res = await adminApi.fetchAdminProfile();
      if (res.success && res.data) {
        setProfile({
          name:       res.data.name       || "",
          email:      res.data.email      || "",
          phone:      res.data.phone      || "",
          department: res.data.department || "",
        });
      }
    } catch (error) {
      console.error("Failed to load profile", error);
    }
  };

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setLoadingProfile(true);
    setProfileMsg({ type: "", text: "" });
    try {
      const res = await adminApi.updateAdminProfile({
        name:       profile.name.trim(),
        email:      profile.email.trim().toLowerCase(),
        phone:      profile.phone.trim(),
        department: profile.department.trim(),
      });
      if (!res.success) throw new Error(res.message || "Update failed.");
      setProfileMsg({ type: "success", text: "Profile updated successfully." });
      try {
        const stored = JSON.parse(localStorage.getItem("user") || "{}");
        stored.name  = profile.name.trim();
        stored.email = profile.email.trim().toLowerCase();
        localStorage.setItem("user", JSON.stringify(stored));
      } catch (_) {}
    } catch (error) {
      setProfileMsg({ type: "error", text: error.message || "Failed to update profile." });
    } finally {
      setLoadingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPassMsg({ type: "error", text: "New passwords do not match." });
      return;
    }
    setLoadingPass(true);
    setPassMsg({ type: "", text: "" });
    try {
      const res = await adminApi.changeAdminPassword({
        oldPassword: passwordForm.oldPassword,
        newPassword: passwordForm.newPassword,
      });
      if (!res.success) throw new Error(res.message || "Failed.");
      setPassMsg({ type: "success", text: "Password changed successfully." });
      setPasswordForm({ oldPassword: "", newPassword: "", confirmPassword: "" });
    } catch (error) {
      setPassMsg({ type: "error", text: error.message || "Failed to change password." });
    } finally {
      setLoadingPass(false);
    }
  };

  const Alert = ({ msg }) => {
    if (!msg.text) return null;
    const isErr = msg.type === "error";
    return (
      <div className={`flex items-center gap-2 p-4 rounded-lg border ${isErr ? "bg-destructive/10 text-destructive border-destructive/20" : "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"}`}>
        {isErr ? <AlertCircle size={20} /> : <CheckCircle size={20} />}
        {msg.text}
      </div>
    );
  };

  return (
    <div className="flex flex-col">
      <Header title="My Profile" subtitle="Manage your account profile and security" />
      <div className="flex-1 space-y-4 sm:space-y-6 p-4 sm:p-6">

        {/* Profile Information */}
        <Card className="bg-card">
          <CardHeader className="p-4 sm:p-6">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <User className="h-5 w-5" />
              Personal Details
            </CardTitle>
            <CardDescription>Update your personal information</CardDescription>
          </CardHeader>
          <CardContent className="p-4 sm:p-6 pt-0 sm:pt-0">
            <form onSubmit={handleProfileSubmit} className="space-y-4 sm:space-y-6">
              <Alert msg={profileMsg} />
              <div className="grid gap-4 sm:gap-6 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="name">Full Name</Label>
                  <Input
                    id="name"
                    value={profile.name}
                    onChange={e => setProfile({ ...profile, name: e.target.value })}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email Address</Label>
                  <Input
                    id="email"
                    type="email"
                    value={profile.email}
                    onChange={e => setProfile({ ...profile, email: e.target.value })}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone">Phone Number</Label>
                  <Input
                    id="phone"
                    type="tel"
                    maxLength={10}
                    value={profile.phone}
                    onChange={e => setProfile({ ...profile, phone: e.target.value.replace(/\D/g, "") })}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="dept">Department <span className="text-muted-foreground text-xs">(optional)</span></Label>
                  <Input
                    id="dept"
                    placeholder="e.g. Operations"
                    value={profile.department}
                    onChange={e => setProfile({ ...profile, department: e.target.value })}
                  />
                </div>
              </div>
              <Button type="submit" disabled={loadingProfile}>
                {loadingProfile && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Update Profile
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card className="bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-destructive">
              <KeyRound className="h-5 w-5" />
              Change Password
            </CardTitle>
            <CardDescription>Update your login credentials</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <Alert msg={passMsg} />
              <div className="max-w-md space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="oldPass">Current Password</Label>
                  <div className="relative">
                    <Input
                      id="oldPass"
                      type={showOld ? "text" : "password"}
                      value={passwordForm.oldPassword}
                      onChange={e => setPasswordForm({ ...passwordForm, oldPassword: e.target.value })}
                      required
                      className="pr-10"
                    />
                    <button type="button" tabIndex={-1} onClick={() => setShowOld(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                      {showOld ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="newPass">New Password</Label>
                    <div className="relative">
                      <Input
                        id="newPass"
                        type={showNew ? "text" : "password"}
                        value={passwordForm.newPassword}
                        onChange={e => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                        required
                        className="pr-10"
                      />
                      <button type="button" tabIndex={-1} onClick={() => setShowNew(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                        {showNew ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="confPass">Confirm Password</Label>
                    <div className="relative">
                      <Input
                        id="confPass"
                        type={showConf ? "text" : "password"}
                        value={passwordForm.confirmPassword}
                        onChange={e => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                        required
                        className={`pr-10 ${passwordForm.confirmPassword && passwordForm.newPassword !== passwordForm.confirmPassword ? "border-destructive" : ""}`}
                      />
                      <button type="button" tabIndex={-1} onClick={() => setShowConf(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                        {showConf ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <Button type="submit" variant="destructive" disabled={loadingPass}>
                {loadingPass && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Change Password
              </Button>
            </form>
          </CardContent>
        </Card>

      </div>
    </div>
  );
}
