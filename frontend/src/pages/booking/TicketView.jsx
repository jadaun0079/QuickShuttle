import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { 
    CheckCircle, 
    MapPin, 
    Calendar, 
    Clock, 
    Phone, 
    Bus, 
    User, 
    Download, 
    XCircle,
    ArrowLeft,
    Loader2,
    Navigation
} from 'lucide-react';
import { customerApi } from '@/lib/api'
import toast from 'react-hot-toast';

const TicketView = () => {
    const { pnr } = useParams();
    const navigate = useNavigate();
    const [booking, setBooking] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchTicket = async () => {
            try {
                const response = await customerApi.getTicketByPNR(pnr);
                if (response.success) {
                    setBooking(response.data);
                } else {
                    toast.error(response.message || 'Ticket not found');
                    navigate('/');
                }
            } catch (error) {
                toast.error('Failed to load ticket details');
                navigate('/');
            } finally {
                setLoading(false);
            }
        };

        fetchTicket();
    }, [pnr, navigate]);

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center">
                <Loader2 className="w-10 h-10 text-shuttle-dark animate-spin" />
            </div>
        );
    }

    if (!booking) return null;

    const schedule = booking.scheduleId;
    const route = schedule.routeId;
    const bus = schedule.busId;
    const driver = schedule.driverId;

    const isScanned = booking.ticketStatus === 'Expired' || booking.bookingStatus === 'Boarded';
    const isScheduleOver = schedule.status === 'COMPLETED' || schedule.status === 'CANCELLED';
    const statusLabel = isScanned ? 'Boarded' : booking.bookingStatus || 'Confirmed';
    const statusColor = isScanned ? 'text-emerald-400' : booking.bookingStatus === 'Cancelled' ? 'text-rose-400' : 'text-shuttle-light';

    return (
        <div className="min-h-screen bg-slate-50 pb-10">
            {/* Header */}
            <div className="bg-shuttle-dark p-6 pb-20 rounded-b-[40px] text-white">
                <div className="flex items-center gap-4 mb-6">
                    <button onClick={() => navigate(-1)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                        <ArrowLeft size={24} />
                    </button>
                    <h1 className="text-xl font-bold flex-1 text-center mr-10 uppercase tracking-widest">M-Ticket</h1>
                </div>
                <div className="flex flex-col items-center animate-in fade-in zoom-in duration-500">
                    <div className="bg-emerald-500 p-3 rounded-full mb-4 shadow-lg shadow-emerald-500/20">
                        <CheckCircle size={48} className="text-white" />
                    </div>
                    <h2 className="text-2xl font-black mb-1">Ticket Confirmed</h2>
                    <p className="text-shuttle-light font-bold text-sm opacity-80 uppercase tracking-widest">PNR: {booking.pnrNumber}</p>
                </div>
            </div>

            <div className="px-6 -mt-12 space-y-6">
                {/* QR Section */}
                <div className="bg-white p-8 rounded-3xl shadow-xl border border-slate-100 flex flex-col items-center animate-in slide-in-from-bottom-4 duration-500">
                    <div className="p-4 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200">
                        <QRCodeSVG 
                            value={booking.qrCodeHash} 
                            size={200}
                            level="H"
                            includeMargin={false}
                        />
                    </div>
                    <p className="mt-6 text-sm font-black text-shuttle-dark uppercase tracking-widest text-center leading-relaxed">
                        Show this QR code to the driver <br/>
                        <span className="text-slate-400">during boarding</span>
                    </p>
                </div>

                {/* Trip Details Card */}
                <div className="bg-white p-6 rounded-3xl shadow-lg border border-slate-100 space-y-4">
                    <div className="flex justify-between items-center pb-4 border-b border-slate-100">
                        <div className="text-center">
                            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-1">From</p>
                            <p className="text-lg font-black text-shuttle-dark">{route.source?.name ?? route.source}</p>
                        </div>
                        <div className="flex flex-col items-center px-4">
                            <div className="h-px w-20 bg-slate-200 relative">
                                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 bg-shuttle-light rounded-full border-2 border-white shadow-sm"></div>
                            </div>
                            <p className={`text-[9px] font-black uppercase mt-2 tracking-widest ${statusColor}`}>{statusLabel}</p>
                        </div>
                        <div className="text-center">
                            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-1">To</p>
                            <p className="text-lg font-black text-shuttle-dark">{route.destination?.name ?? route.destination}</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 bg-slate-50 rounded-lg flex items-center justify-center text-shuttle-dark">
                                <Calendar size={16} />
                            </div>
                            <div>
                                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Date</p>
                                <p className="text-xs font-black text-shuttle-dark">
                                    {new Date(schedule.departureDate).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'})}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3 text-right justify-end">
                            <div>
                                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Time</p>
                                <p className="text-xs font-black text-shuttle-dark">
                                    {new Date(schedule.departureDate).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'})}
                                </p>
                            </div>
                            <div className="w-8 h-8 bg-slate-50 rounded-lg flex items-center justify-center text-shuttle-dark">
                                <Clock size={16} />
                            </div>
                        </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 bg-slate-50 rounded-2xl">
                        <MapPin size={18} className="text-rose-500 mt-1 shrink-0" />
                        <div>
                            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Boarding Point</p>
                            <p className="text-sm font-black text-shuttle-dark">{booking.seatNumbers[0]?.boardingPoint || route.source?.name || route.source}</p>
                        </div>
                    </div>
                </div>

                {/* Driver & Bus Info */}
                <div className="bg-shuttle-dark p-6 rounded-3xl shadow-xl text-white space-y-6">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center">
                                <Bus size={24} className="text-shuttle-light" />
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-shuttle-light uppercase tracking-widest opacity-80">Bus Details</p>
                                <p className="text-base font-black">{bus.busNumber}</p>
                                <p className="text-[10px] text-white/60 font-bold uppercase tracking-wider">{bus.busType}</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center justify-between bg-white/5 p-4 rounded-2xl border border-white/10">
                        <div className="flex items-center gap-4 text-left">
                            <div className="w-10 h-10 bg-shuttle-light/20 rounded-full flex items-center justify-center">
                                <User size={20} className="text-shuttle-light" />
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-shuttle-light uppercase tracking-widest opacity-80">Your Driver</p>
                                <p className="text-sm font-black">{driver?.name || 'Assigned Driver'}</p>
                            </div>
                        </div>
                        {driver?.phone && (
                            <a 
                                href={`tel:${driver.phone}`} 
                                className="bg-shuttle-light p-3 rounded-xl text-shuttle-dark hover:scale-110 active:scale-95 transition-transform"
                                title="Call Driver"
                            >
                                <Phone size={20} />
                            </a>
                        )}
                    </div>
                </div>

                {/* Passenger List */}
                <div className="bg-white p-6 rounded-3xl shadow-lg border border-slate-100">
                    <h3 className="text-[11px] font-black uppercase text-slate-400 tracking-widest mb-4">Passengers & Seats</h3>
                    <div className="space-y-3">
                        {booking.seatNumbers.map((seat, index) => (
                            <div key={index} className="flex items-center justify-between p-3 bg-slate-50 rounded-2xl border border-slate-100">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-white rounded-xl shadow-sm border border-slate-100 flex items-center justify-center font-black text-shuttle-dark">
                                        {seat.seatNumber}
                                    </div>
                                    <div>
                                        <p className="text-sm font-black text-shuttle-dark">{seat.passengerName}</p>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                                            {seat.passengerAge} yrs • {seat.passengerGender}
                                        </p>
                                    </div>
                                </div>
                                <div className="text-emerald-500">
                                    <CheckCircle size={18} />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Actions */}
                <div className="space-y-4">
                    {isScheduleOver && (
                        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                            <CheckCircle size={16} className="shrink-0 text-slate-400" />
                            <p className="text-xs font-bold text-slate-500">
                                {isScanned ? 'You have boarded this trip.' : 'This trip has been completed. Live tracking is no longer available.'}
                            </p>
                        </div>
                    )}
                    <button 
                        onClick={() => navigate(`/track/${schedule._id}`)}
                        disabled={isScheduleOver}
                        className={`w-full flex items-center justify-center gap-3 py-4 bg-shuttle-dark text-white rounded-2xl font-black text-sm shadow-xl shadow-shuttle-dark/20 hover:scale-[1.02] active:scale-95 transition-all ${isScheduleOver ? 'opacity-40 pointer-events-none' : ''}`}
                    >
                        <Navigation size={18} className="animate-pulse" /> LIVE TRACK BUS
                    </button>
                    
                    <div className="grid grid-cols-2 gap-4">
                        <button className="flex items-center justify-center gap-2 py-4 bg-white text-shuttle-dark rounded-2xl font-black text-sm border border-slate-200 shadow-sm hover:bg-slate-50 transition-colors">
                            <Download size={18} /> PDF
                        </button>
                        <button className="flex items-center justify-center gap-2 py-4 bg-rose-50 text-rose-500 rounded-2xl font-black text-sm border border-rose-100 hover:bg-rose-100 transition-colors">
                            <XCircle size={18} /> Cancel
                        </button>
                    </div>
                </div>

                <p className="text-center text-[10px] font-bold text-slate-400 uppercase tracking-widest pb-6">
                    Wishing you a safe and pleasant journey <br/>
                    <span className="text-shuttle-light">QuickShuttle Team</span>
                </p>
            </div>
        </div>
    );
};

export default TicketView;
