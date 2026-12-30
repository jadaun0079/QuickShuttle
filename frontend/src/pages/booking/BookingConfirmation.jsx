import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Bus, ArrowLeft, Loader2, CheckCircle2, AlertCircle, User, Calendar, MapPin, CreditCard, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import Navbar from "@/components/homepage/Navbar";
import Footer from "@/components/homepage/Footer";
import { customerApi } from "@/lib/api";

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export default function BookingConfirmation() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const scheduleId = searchParams.get("scheduleId");
    const seatsParam = searchParams.get("seats");
    const totalAmount = searchParams.get("total");
    
    const selectedSeats = seatsParam ? seatsParam.split(",") : [];

    const [schedule, setSchedule] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [passengers, setPassengers] = useState(
        selectedSeats.map(seat => ({ seatNumber: seat, name: "", age: "", gender: "Male" }))
    );
    const [bookingLoading, setBookingLoading] = useState(false);
    const [bookingSuccess, setBookingSuccess] = useState(null);
    const [promoCode, setPromoCode] = useState("");
    const [promoApplying, setPromoApplying] = useState(false);
    const [promoError, setPromoError] = useState("");
    const [promoMessage, setPromoMessage] = useState("");
    const [appliedPromo, setAppliedPromo] = useState(null);
    const paymentRunRef = useRef(false);

    const baseTotalAmount = useMemo(() => {
        const parsed = Number(totalAmount);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }, [totalAmount]);

    const payableAmount = useMemo(() => {
        const next = Number(appliedPromo?.finalAmount);
        if (Number.isFinite(next) && next >= 0) return next;
        return baseTotalAmount;
    }, [appliedPromo, baseTotalAmount]);

    const discountAmount = useMemo(() => {
        const next = Number(appliedPromo?.discountAmount);
        if (Number.isFinite(next) && next > 0) return next;
        return 0;
    }, [appliedPromo]);

    useEffect(() => {
        const fetchSchedule = async () => {
            try {
                const response = await customerApi.getBusLayout(scheduleId);
                if (response.success) {
                    setSchedule(response.data);
                } else {
                    setError(response.message || "Failed to fetch trip details.");
                }
            } catch (err) {
                setError(err.message || "An error occurred.");
            } finally {
                setLoading(false);
            }
        };

        if (scheduleId) {
            fetchSchedule();
        }
    }, [scheduleId]);

    const handlePassengerChange = (index, field, value) => {
        const updated = [...passengers];
        updated[index][field] = value;
        setPassengers(updated);
    };

    const handleApplyPromo = async () => {
        setPromoError("");
        setPromoMessage("");

        const code = String(promoCode || "").trim().toUpperCase();
        if (!code) {
            setPromoError("Please enter a promo code.");
            return;
        }

        if (baseTotalAmount <= 0) {
            setPromoError("Invalid booking amount for promo validation.");
            return;
        }

        try {
            setPromoApplying(true);

            let userId = "";
            try {
                userId = JSON.parse(localStorage.getItem("user") || "{}")?._id || "";
            } catch {
                userId = "";
            }

            const response = await customerApi.validatePromoCode({
                userId,
                promoCode: code,
                bookingAmount: baseTotalAmount,
            });

            if (!response?.success) {
                throw new Error(response?.message || "Unable to validate promo code.");
            }

            setAppliedPromo(response.data || null);
            setPromoCode(response?.data?.promoCode || code);
            setPromoMessage(response?.message || "Promo code applied successfully.");
        } catch (err) {
            setAppliedPromo(null);
            setPromoError(err.message || "Promo code validation failed.");
        } finally {
            setPromoApplying(false);
        }
    };

    const handleRemovePromo = () => {
        setAppliedPromo(null);
        setPromoError("");
        setPromoMessage("Promo code removed.");
    };

    const handlePayment = async () => {
        if (paymentRunRef.current) return;
        // Simple validation
        const isIncomplete = passengers.some(p => !p.name || !p.age);
        if (isIncomplete) {
            alert("Please fill in all passenger details.");
            return;
        }

        paymentRunRef.current = true;
        setBookingLoading(true);
        try {
            // 1. Create the booking and PhonePe hosted checkout session.
            const response = await customerApi.bookTicket({
                scheduleId,
                seatNumbers: passengers,
                totalAmount: baseTotalAmount,
                promoCode: appliedPromo?.promoCode,
            });

            if (!response.success) {
                throw new Error(response.message || "Booking creation failed.");
            }

            const { booking, phonePePayment, transactionId } = response.data;
            if (!phonePePayment?.paymentUrl || !phonePePayment?.merchantTransactionId) {
                throw new Error("PhonePe checkout is unavailable. Please try again.");
            }

            const popup = window.open(phonePePayment.paymentUrl, "_blank");
            if (!popup) throw new Error("Please allow pop-ups to open PhonePe checkout.");
            popup.opener = null;

            let lastError;
            for (let attempt = 0; attempt < 90; attempt += 1) {
                await wait(2000);
                try {
                    const verifyRes = await customerApi.verifyPayment({
                        merchantTransactionId: phonePePayment.merchantTransactionId,
                        bookingId: booking._id,
                        transactionId,
                    });
                    if (verifyRes.success) {
                        popup.close();
                        setBookingSuccess(verifyRes.data);
                        return;
                    }
                } catch (verificationError) {
                    lastError = verificationError;
                    if (!/pending/i.test(String(verificationError?.message || ""))) {
                        throw verificationError;
                    }
                }
            }
            throw lastError || new Error("PhonePe payment is still pending.");

        } catch (err) {
            setError(err.message || "Booking failed.");
        } finally {
            paymentRunRef.current = false;
            setBookingLoading(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50">
                <Loader2 className="animate-spin text-shuttle-dark" size={48} />
            </div>
        );
    }

    if (bookingSuccess) {
        return (
            <div className="min-h-screen bg-slate-50">
                <Navbar />
                <main className="container mx-auto px-6 pb-20 pt-36 sm:pt-40 md:pt-44">
                    <div className="max-w-2xl mx-auto bg-white rounded-[3rem] shadow-2xl border border-slate-100 p-12 text-center space-y-8 animate-in zoom-in-95 duration-500">
                        <div className="w-24 h-24 bg-emerald-50 text-emerald-500 rounded-full flex items-center justify-center mx-auto">
                            <CheckCircle2 size={48} />
                        </div>
                        <div className="space-y-4">
                            <h2 className="text-3xl font-black text-shuttle-dark">Booking Confirmed!</h2>
                            <p className="text-slate-400 font-medium">Your tickets have been booked successfully. A confirmation email and SMS with PNR details has been sent.</p>
                        </div>
                        
                        <div className="bg-slate-50 rounded-3xl p-8 border border-slate-100 flex flex-col md:flex-row justify-between items-center gap-6">
                            <div className="text-left">
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">PNR Number</p>
                                <p className="text-2xl font-black text-shuttle-dark tracking-wider">{bookingSuccess.pnrNumber}</p>
                            </div>
                            <div className="text-right">
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Total Paid</p>
                                <p className="text-2xl font-black text-emerald-600 font-mono">₹{payableAmount.toFixed(2)}</p>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-4 pt-4">
                            <Button 
                                onClick={() => navigate("/dashboard/bookings")}
                                className="qs-btn-primary flex-1 h-14! rounded-2xl! shadow-xl shadow-shuttle-dark/20 text-sm font-black uppercase tracking-widest"
                            >
                                View My Bookings
                            </Button>
                            <Button 
                                variant="outline"
                                onClick={() => navigate("/")}
                                className="flex-1 h-14 rounded-2xl border-2 border-slate-100 text-sm font-bold text-slate-600 hover:bg-slate-50"
                            >
                                Back to Home
                            </Button>
                        </div>
                    </div>
                </main>
                <Footer />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 font-sans">
            <Navbar />
            
            <main className="pb-20 pt-36 sm:pt-40 md:pt-44">
                <div className="bg-shuttle-dark text-white py-12 shadow-xl mb-12">
                    <div className="container mx-auto px-6">
                        <div className="max-w-5xl mx-auto flex flex-col md:flex-row items-center justify-between gap-8">
                            <div className="flex items-center gap-6">
                                <Button 
                                    variant="ghost" 
                                    className="text-white hover:bg-white/10 rounded-full h-12 w-12 p-0"
                                    onClick={() => navigate(-1)}
                                >
                                    <ArrowLeft size={24} />
                                </Button>
                                <div>
                                    <h1 className="text-2xl md:text-3xl font-black">Passenger Details</h1>
                                    <p className="text-shuttle-light/60 font-bold uppercase tracking-widest text-[10px] mt-1">Complete your booking in 2 minutes</p>
                                </div>
                            </div>
                            
                            <div className="flex items-center gap-4 bg-white/5 border border-white/10 px-6 py-4 rounded-3xl backdrop-blur-sm">
                                <div className="flex flex-col text-right">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-shuttle-light/60">Payable Amount</p>
                                    <p className="text-2xl font-black text-shuttle-light font-mono">₹{payableAmount.toFixed(2)}</p>
                                </div>
                                <div className="w-px h-10 bg-white/10 mx-2" />
                                <div className="flex flex-col">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-shuttle-light/60">Seats</p>
                                    <p className="text-2xl font-black">{selectedSeats.length}</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="container mx-auto px-6">
                    <div className="max-w-5xl mx-auto grid lg:grid-cols-3 gap-12">
                        {/* Summary & Details */}
                        <div className="lg:col-span-2 space-y-8">
                            {error && (
                                <div className="bg-rose-50 border border-rose-100 text-rose-500 p-6 rounded-3xl flex items-center gap-4 animate-in fade-in slide-in-from-top-2 duration-300">
                                    <AlertCircle size={24} />
                                    <p className="text-sm font-bold uppercase tracking-tight">{error}</p>
                                </div>
                            )}

                            {/* Trip Summary Card */}
                            <div className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 overflow-hidden">
                                <div className="bg-slate-50/50 px-8 py-6 border-b border-slate-100 flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 bg-shuttle-dark text-white rounded-xl flex items-center justify-center">
                                            <Bus size={20} />
                                        </div>
                                        <div>
                                            <h3 className="font-black text-shuttle-dark">{schedule?.bus?.busName}</h3>
                                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{schedule?.bus?.busType}</p>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Trip Date</p>
                                        <p className="font-bold text-shuttle-dark">{new Date(schedule?.departure).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                                    </div>
                                </div>
                                
                                <div className="p-8 space-y-8">
                                    <div className="flex items-center justify-between relative px-4">
                                        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-50 h-px bg-slate-100 border-t border-dashed border-slate-300" />
                                        
                                        <div className="space-y-1 z-10 bg-white">
                                            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">
                                                <MapPin size={12} className="text-shuttle-light" />
                                                Departure
                                            </div>
                                            <p className="text-2xl font-black text-shuttle-dark">{new Date(schedule?.departure).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                            <p className="text-xs font-bold text-slate-500">{schedule?.route?.source?.name ?? schedule?.route?.source}</p>
                                        </div>

                                        <div className="space-y-1 text-right z-10 bg-white">
                                            <div className="flex items-center justify-end gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">
                                                Arrival
                                                <MapPin size={12} className="text-shuttle-light" />
                                            </div>
                                            <p className="text-2xl font-black text-shuttle-dark">{new Date(schedule?.arrival).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                            <p className="text-xs font-bold text-slate-500">{schedule?.route?.destination?.name ?? schedule?.route?.destination}</p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Passenger Forms */}
                            <div className="space-y-6">
                                <h3 className="text-xl font-black text-shuttle-dark flex items-center gap-3">
                                    <User className="text-shuttle-light" size={24} />
                                    Member Details
                                </h3>
                                
                                {passengers.map((passenger, idx) => (
                                    <div key={idx} className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 p-8 space-y-6 animate-in slide-in-from-bottom-4 duration-500" style={{ animationDelay: `${idx * 100}ms` }}>
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-3">
                                                <span className="w-8 h-8 rounded-lg bg-slate-100 text-shuttle-dark flex items-center justify-center font-black text-xs">0{idx + 1}</span>
                                                <h4 className="font-black text-shuttle-dark uppercase tracking-widest text-xs">Seat {passenger.seatNumber}</h4>
                                            </div>
                                            <span className="text-[10px] font-black bg-emerald-50 text-emerald-500 px-3 py-1 rounded-full uppercase tracking-widest border border-emerald-100">Live Seat</span>
                                        </div>

                                        <div className="grid md:grid-cols-3 gap-6">
                                            <div className="space-y-2 md:col-span-1.5">
                                                <Label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Passenger Full Name</Label>
                                                <Input 
                                                    placeholder="Enter name"
                                                    value={passenger.name}
                                                    onChange={(e) => handlePassengerChange(idx, "name", e.target.value)}
                                                    className="h-14 rounded-2xl border-slate-100 focus:border-shuttle-light focus:ring-shuttle-light/10 font-bold"
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <Label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Age</Label>
                                                <Input 
                                                    type="number"
                                                    placeholder="Age"
                                                    value={passenger.age}
                                                    onChange={(e) => handlePassengerChange(idx, "age", e.target.value)}
                                                    className="h-14 rounded-2xl border-slate-100 focus:border-shuttle-light focus:ring-shuttle-light/10 font-bold"
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <Label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Gender</Label>
                                                <Select 
                                                    value={passenger.gender}
                                                    onValueChange={(val) => handlePassengerChange(idx, "gender", val)}
                                                >
                                                    <SelectTrigger className="h-14 rounded-2xl border-slate-100 font-bold">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent className="rounded-xl border-slate-100">
                                                        <SelectItem value="Male">Male</SelectItem>
                                                        <SelectItem value="Female">Female</SelectItem>
                                                        <SelectItem value="Other">Other</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Booking Sidebar */}
                        <div className="space-y-8">
                            <div className="bg-shuttle-dark rounded-[2.5rem] shadow-2xl p-8 text-white space-y-8 sticky top-32">
                                <div className="space-y-4">
                                    <h3 className="text-xl font-black">Fare Summary</h3>
                                    <div className="space-y-3 opacity-90">
                                        <div className="flex justify-between text-sm font-bold">
                                            <span className="text-shuttle-light/60">Journey Fare</span>
                                            <span>₹{baseTotalAmount.toFixed(2)}</span>
                                        </div>
                                        {discountAmount > 0 ? (
                                            <div className="flex justify-between text-sm font-bold text-emerald-300">
                                                <span>Promo Discount ({appliedPromo?.promoCode})</span>
                                                <span>-₹{discountAmount.toFixed(2)}</span>
                                            </div>
                                        ) : null}
                                        <div className="h-px bg-white/10 my-2" />
                                        <div className="flex justify-between items-baseline">
                                            <span className="text-xs font-black uppercase tracking-widest">Total Payable</span>
                                            <span className="text-3xl font-black text-shuttle-light font-mono">₹{payableAmount.toFixed(2)}</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-shuttle-light/70">Apply Promo Code</p>
                                    <div className="flex gap-2">
                                        <Input
                                            value={promoCode}
                                            onChange={(e) => {
                                                setPromoCode(e.target.value.toUpperCase());
                                                setPromoError("");
                                                setPromoMessage("");
                                            }}
                                            placeholder="DIWALI50"
                                            className="h-11 rounded-xl border-white/20 bg-white text-shuttle-dark placeholder:text-slate-400"
                                        />
                                        <Button
                                            type="button"
                                            onClick={handleApplyPromo}
                                            disabled={promoApplying}
                                            className="h-11 rounded-xl bg-shuttle-light px-4 font-black text-shuttle-dark hover:bg-shuttle-light/90 disabled:opacity-70"
                                        >
                                            {promoApplying ? <Loader2 className="animate-spin" size={16} /> : "Apply"}
                                        </Button>
                                    </div>

                                    {appliedPromo ? (
                                        <div className="flex items-center justify-between rounded-xl border border-emerald-300/30 bg-emerald-400/10 px-3 py-2">
                                            <div>
                                                <p className="text-xs font-black text-emerald-300">{appliedPromo.promoCode} Applied</p>
                                                <p className="text-[10px] font-bold text-emerald-200/80">Saved ₹{discountAmount.toFixed(2)}</p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={handleRemovePromo}
                                                className="text-[10px] font-black uppercase tracking-widest text-emerald-200 hover:text-white"
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    ) : null}

                                    {promoError ? (
                                        <p className="text-[10px] font-bold text-rose-300">{promoError}</p>
                                    ) : null}

                                    {promoMessage && !promoError ? (
                                        <p className="text-[10px] font-bold text-emerald-200">{promoMessage}</p>
                                    ) : null}
                                </div>

                                <div className="space-y-4 pt-4 border-t border-white/10">
                                    <div className="flex items-center gap-3 text-emerald-400 bg-emerald-400/10 p-4 rounded-2xl">
                                        <ShieldCheck size={20} />
                                        <p className="text-[10px] font-black uppercase tracking-widest leading-none">Secure SSL Encrypted Payment</p>
                                    </div>
                                    
                                    <Button 
                                        onClick={handlePayment}
                                        disabled={bookingLoading || promoApplying}
                                        className="w-full h-16 bg-shuttle-light hover:bg-shuttle-light/90 text-shuttle-dark rounded-2xl font-black uppercase tracking-widest text-sm shadow-xl shadow-shuttle-light/10 transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50"
                                    >
                                        {bookingLoading ? (
                                            <Loader2 className="animate-spin" size={24} />
                                        ) : (
                                            <div className="flex items-center gap-3">
                                                <CreditCard size={20} />
                                                Pay Now
                                            </div>
                                        )}
                                    </Button>
                                    
                                    <p className="text-[9px] text-center text-white/40 font-bold uppercase tracking-tighter">
                                        By clicking Pay Now, you agree to our Terms & Cancellation Policy
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </main>

            <Footer />
        </div>
    );
}
