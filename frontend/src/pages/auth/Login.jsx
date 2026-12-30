import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { authApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Bus, Loader2, Eye, EyeOff, Shield, ArrowLeft } from "lucide-react";

export default function Login() {
  const [view, setView] = useState("login"); // login, forgot-phone, forgot-otp, forgot-reset
  const [formData, setFormData] = useState({
    phone: "",
    password: "",
    otp: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("session") === "expired") {
      setError("Your session has expired. Please sign in again.");
    }
  }, [searchParams]);

  const resetMessages = () => {
    setError("");
    setSuccess("");
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    // Validate phone is exactly 10 digits.
    if (!/^\d{10}$/.test(formData.phone)) {
      return setError("Please enter a valid 10-digit phone number.");
    }
    resetMessages();
    setLoading(true);
    try {
      const response = await authApi.login({
        phone: formData.phone,
        password: formData.password,
      });
      if (response.success) {
        localStorage.setItem("token", response.data.token);
        localStorage.setItem("user", JSON.stringify(response.data.user));
        window.location.href = "/dashboard";
      }
    } catch (err) {
      setError(err.message || "Invalid credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleSendOTP = async (e) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const response = await authApi.adminForgotPasswordSendOtp(formData.phone);
      if (response.success) {
        setSuccess(response.message || "OTP sent successfully to your phone");
        setView("forgot-otp");
      }
    } catch (err) {
      setError(err.message || "Failed to send OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const response = await authApi.adminForgotPasswordVerifyOtp(
        formData.phone,
        formData.otp,
      );
      if (response.success) {
        setSuccess(response.message || "OTP verified successfully");
        setView("forgot-reset");
      }
    } catch (err) {
      setError(err.message || "Invalid or expired OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    resetMessages();
    if (formData.newPassword !== formData.confirmPassword) {
      return setError("Passwords do not match");
    }
    if (formData.newPassword.length < 6) {
      return setError("Password must be at least 6 characters");
    }
    setLoading(true);
    try {
      const response = await authApi.adminForgotPasswordReset(
        formData.phone,
        formData.otp,
        formData.newPassword,
      );
      if (response.success) {
        setSuccess(
          response.message ||
            "Password reset successful! Please login with your new password.",
        );
        setTimeout(() => {
          setView("login");
          setFormData({
            ...formData,
            password: "",
            newPassword: "",
            confirmPassword: "",
            otp: "",
          });
        }, 2000);
      }
    } catch (err) {
      setError(err.message || "Failed to reset password");
    } finally {
      setLoading(false);
    }
  };

  const renderView = () => {
    switch (view) {
      case "forgot-phone":
        return (
          <form onSubmit={handleSendOTP} className="space-y-4">
            <div className="space-y-2">
              <Label
                htmlFor="forgot-phone"
                className="text-[#003152] font-semibold ml-1"
              >
                Phone Number
              </Label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center pl-3">
                  <span className="flex items-center gap-1.5 border-r border-slate-200 pr-3 text-sm font-semibold text-slate-700">
                    🇮🇳 +91
                  </span>
                </div>
                <Input
                  id="forgot-phone"
                  type="tel"
                  inputMode="numeric"
                  placeholder="10-digit mobile number"
                  required
                  maxLength={10}
                  className="h-12 rounded-xl border-slate-200 pl-[76px]"
                  value={formData.phone}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      phone: e.target.value.replace(/\D/g, "").slice(0, 10),
                    })
                  }
                />
              </div>
              <p className="text-xs text-slate-500 ml-1">
                Enter 10-digit mobile number
              </p>
            </div>
            <Button
              type="submit"
              className="w-full h-12 bg-[#003152] text-[#addff1] font-bold rounded-xl"
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="animate-spin h-5 w-5" />
              ) : (
                "Send OTP"
              )}
            </Button>
            <div className="text-center mt-4">
              <Button
                type="button"
                variant="link"
                onClick={() => {
                  setView("login");
                  resetMessages();
                }}
                className="text-[#003152] font-bold"
              >
                Back to Login
              </Button>
            </div>
          </form>
        );

      case "forgot-otp":
        return (
          <form onSubmit={handleVerifyOTP} className="space-y-4">
            <div className="space-y-2">
              <Label
                htmlFor="forgot-otp"
                className="text-[#003152] font-semibold ml-1"
              >
                Enter 6-Digit OTP
              </Label>
              <Input
                id="forgot-otp"
                placeholder="      • • • • • •"
                required
                className="h-12 text-center text-xl tracking-[0.5em] rounded-xl border-slate-200"
                value={formData.otp}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    otp: e.target.value.replace(/\D/g, ""),
                  })
                }
                maxLength={6}
              />
              <p className="text-xs text-center text-slate-500">
                OTP sent to {formData.phone}
              </p>
            </div>
            <Button
              type="submit"
              className="w-full h-12 bg-[#003152] text-[#addff1] font-bold rounded-xl"
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="animate-spin h-5 w-5" />
              ) : (
                "Verify OTP"
              )}
            </Button>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setView("forgot-phone")}
                className="flex-1 h-12 rounded-xl"
              >
                Change Phone
              </Button>
              <Button
                type="button"
                variant="link"
                onClick={handleSendOTP}
                className="text-[#003152] font-bold"
                disabled={loading}
              >
                Resend OTP
              </Button>
            </div>
          </form>
        );

      case "forgot-reset":
        return (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="space-y-2">
              <Label
                htmlFor="new-pass"
                className="text-[#003152] font-semibold ml-1"
              >
                New Password
              </Label>
              <Input
                id="new-pass"
                type="password"
                placeholder="••••••••"
                required
                className="h-12 rounded-xl border-slate-200"
                value={formData.newPassword}
                onChange={(e) =>
                  setFormData({ ...formData, newPassword: e.target.value })
                }
              />
              <p className="text-xs text-slate-500 ml-1">
                Minimum 6 characters
              </p>
            </div>
            <div className="space-y-2">
              <Label
                htmlFor="conf-pass"
                className="text-[#003152] font-semibold ml-1"
              >
                Confirm New Password
              </Label>
              <Input
                id="conf-pass"
                type="password"
                placeholder="••••••••"
                required
                className="h-12 rounded-xl border-slate-200"
                value={formData.confirmPassword}
                onChange={(e) =>
                  setFormData({ ...formData, confirmPassword: e.target.value })
                }
              />
            </div>
            <Button
              type="submit"
              className="w-full h-12 bg-[#003152] text-[#addff1] font-bold rounded-xl"
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="animate-spin h-5 w-5" />
              ) : (
                "Reset Password"
              )}
            </Button>
          </form>
        );

      default:
        return (
          <form onSubmit={handleLogin} className="space-y-5">
            <div className="space-y-2">
              <Label
                htmlFor="phone"
                className="text-[#003152] font-semibold ml-1"
              >
                Phone Number
              </Label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center pl-3">
                  <span className="flex items-center gap-1.5 border-r border-slate-200 pr-3 text-sm font-semibold text-slate-700">
                    🇮🇳 +91
                  </span>
                </div>
                <Input
                  id="phone"
                  type="tel"
                  inputMode="numeric"
                  placeholder="10-digit mobile number"
                  required
                  maxLength={10}
                  className="h-12 rounded-xl border-slate-200 pl-[76px] focus:ring-[#003152] focus:border-[#003152] transition-all"
                  value={formData.phone}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      phone: e.target.value.replace(/\D/g, "").slice(0, 10),
                    })
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label
                htmlFor="password"
                className="text-[#003152] font-semibold ml-1"
              >
                Password
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  required
                  className="h-12 rounded-xl border-slate-200 pr-12 focus:ring-[#003152] focus:border-[#003152] transition-all"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData({ ...formData, password: e.target.value })
                  }
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 transition-colors"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="flex justify-end">
                <Button
                  variant="link"
                  onClick={() => {
                    setView("forgot-phone");
                    resetMessages();
                  }}
                  className="px-0 h-auto text-xs font-medium text-[#003152]/70 hover:text-[#003152]"
                  type="button"
                >
                  Forgot password?
                </Button>
              </div>
            </div>
            <Button
              type="submit"
              className="w-full h-12 bg-[#003152] text-[#addff1] hover:bg-[#003152]/90 text-base font-bold rounded-xl shadow-lg shadow-[#003152]/10 transition-all active:scale-[0.98]"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  Logging in...
                </>
              ) : (
                "Login to Dashboard"
              )}
            </Button>
            <div className="mt-8 text-center text-sm text-slate-500">
              Need technical support?{" "}
              <Button
                type="button"
                variant="link"
                className="p-0 h-auto font-bold text-[#003152]"
                onClick={(event) => {
                  event.preventDefault();
                  navigate("/contact");
                }}
              >
                Contact Admin
              </Button>
            </div>
          </form>
        );
    }
  };

  const getTitle = () => {
    switch (view) {
      case "forgot-phone":
        return "Forgot Password";
      case "forgot-otp":
        return "Verify OTP";
      case "forgot-reset":
        return "Reset Password";
      default:
        return "Welcome Back";
    }
  };

  const getDescription = () => {
    switch (view) {
      case "forgot-phone":
        return "Enter your phone number to receive a reset OTP";
      case "forgot-otp":
        return "Enter the code sent to your phone";
      case "forgot-reset":
        return "Choose a strong new password";
      default:
        return "Enter your credentials to access the admin dashboard";
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] relative overflow-hidden px-4">
      {/* Decorative Background Elements */}
      <div className="absolute -top-24 -left-24 w-96 h-96 bg-[#addff1]/20 rounded-full blur-3xl animate-pulse" />
      <div className="absolute -bottom-24 -right-24 w-96 h-96 bg-[#003152]/5 rounded-full blur-3xl animate-pulse" />

      <Card className="w-full max-w-md shadow-2xl border-white/20 backdrop-blur-sm bg-white/80 relative z-10 transition-all duration-300">
        <CardHeader className="space-y-1 text-center pb-8">
          <div className="absolute top-4 left-4">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigate("/")}
              className="h-9 w-9 rounded-full hover:bg-slate-100 transition-colors"
              aria-label="Back to home"
            >
              <ArrowLeft className="h-5 w-5 text-[#003152]" />
            </Button>
          </div>
          <div className="flex justify-center mb-6">
            <img
              src="/logo.png"
              alt="QuickShuttle Logo"
              className="h-20 w-auto object-contain transition-transform hover:scale-105"
            />
          </div>

          <CardTitle className="text-3xl font-bold tracking-tight text-[#003152]">
            {getTitle()}
          </CardTitle>
          <CardDescription className="text-base font-medium text-slate-500">
            {getDescription()}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="min-h-[300px]">
            {error && (
              <div className="rounded-xl bg-destructive/10 p-4 mb-4 text-sm text-destructive border border-destructive/20 animate-in fade-in slide-in-from-top-1">
                {error}
              </div>
            )}
            {success && (
              <div className="rounded-xl bg-emerald-500/10 p-4 mb-4 text-sm text-emerald-600 border border-emerald-500/20 animate-in fade-in slide-in-from-top-1">
                {success}
              </div>
            )}
            {renderView()}
          </div>
        </CardContent>
        <div className="flex items-center justify-center gap-1.5 pb-5 text-xs text-slate-400">
          <Shield className="h-3 w-3" />
          <span>Rate limited by backend security middleware · Secured</span>
        </div>
      </Card>
    </div>
  );
}
