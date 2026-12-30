import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { 
    Users, 
    QrCode, 
    CheckCircle, 
    Clock, 
    User, 
    Phone, 
    ArrowLeft,
    RefreshCcw,
    XCircle,
    Scan,
    Loader2,
    Calendar,
    MapPin,
    Hash
} from 'lucide-react';
import { Html5QrcodeScanner } from 'html5-qrcode';
import { driverApi } from '@/lib/api'
import socket from '@/lib/socket'
import toast from 'react-hot-toast';

const DriverDashboard = () => {
    const { scheduleId } = useParams();
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState('manifest');
    const [manifest, setManifest] = useState([]);
    const [journey, setJourney] = useState(null);
    const [loading, setLoading] = useState(true);
    const [scanning, setScanning] = useState(false);
    const [isOnline, setIsOnline] = useState(false);
    const scannerRef = useRef(null);
    const watchId = useRef(null);

    const fetchManifest = async () => {
        try {
            const response = await driverApi.fetchManifest(scheduleId);
            if (response.success) {
                setManifest(response.data);
                // Also fetch schedule details to get current status
                const scheduleResponse = await driverApi.getTodaySchedule();
                // Since getTodaySchedule returns an array, find this specific ones
                const currentJourney = Array.isArray(scheduleResponse.data) 
                    ? scheduleResponse.data.find(s => s._id === scheduleId)
                    : null;
                if (currentJourney) setJourney(currentJourney);
            }
        } catch (error) {
            toast.error('Failed to load passenger manifest');
        } finally {
            setLoading(false);
        }
    };

    const syncDriverStatus = async () => {
        try {
            const response = await driverApi.getStatus();
            if (response?.success) {
                setIsOnline(response?.data?.isOnline === true);
            }
        } catch (error) {
            console.warn('[DRIVER_WEB] failed to sync driver status:', error?.message || error);
        }
    };

    // Socket & Location Logic
    useEffect(() => {
        socket.connect();

        // Register driver and keep status in sync with backend events.
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        const currentDriverId = String(user?._id || '');

        const onDriverStatusUpdated = (payload) => {
            const incomingDriverId = String(payload?.driverId || '');
            if (incomingDriverId && incomingDriverId !== currentDriverId) return;
            setIsOnline(payload?.isOnline === true);
        };

        socket.on('driver:status_updated', onDriverStatusUpdated);

        if (user._id) {
            socket.emit('driver:join', user._id);
            socket.emit('driver:status:request', user._id);
        }

        syncDriverStatus();
        const statusInterval = window.setInterval(() => {
            syncDriverStatus();
            if (currentDriverId) {
                socket.emit('driver:status:request', currentDriverId);
            }
        }, 10000);

        fetchManifest();

        return () => {
            window.clearInterval(statusInterval);
            socket.off('driver:status_updated', onDriverStatusUpdated);
            socket.disconnect();
            if (watchId.current) navigator.geolocation.clearWatch(watchId.current);
        };
    }, [scheduleId]);

    useEffect(() => {
        if (['IN_TRANSIT', 'HALTED_AT_STOP', 'EMERGENCY'].includes(journey?.status)) {
            startLocationTracking();
        } else {
            if (watchId.current) {
                navigator.geolocation.clearWatch(watchId.current);
                watchId.current = null;
            }
        }
    }, [journey?.status]);

    const startLocationTracking = () => {
        if (!navigator.geolocation) {
            toast.error("Geolocation is not supported by your browser");
            return;
        }

        watchId.current = navigator.geolocation.watchPosition(
            (position) => {
                const { latitude, longitude } = position.coords;
                socket.emit('driver_update_location', {
                    journey_id: scheduleId,
                    lat: latitude,
                    lng: longitude
                });
            },
            (error) => console.error("Error watching position:", error),
            { enableHighAccuracy: true, distanceFilter: 10 }
        );
    };

    const handleStartJourney = async () => {
        try {
            const res = await driverApi.startJourney(scheduleId);
            if (res.success) {
                setJourney(prev => ({ ...prev, status: 'IN_TRANSIT' }));
                toast.success('Journey Started! Live tracking active.');
            }
        } catch (error) {
            toast.error('Failed to start journey');
        }
    };

    const handleEndJourney = async () => {
        if (!window.confirm('Are you sure you want to end this journey?')) return;
        try {
            const res = await driverApi.endJourney(scheduleId);
            if (res.success) {
                setJourney(prev => ({ ...prev, status: 'Completed' }));
                setIsOnline(false);
                toast.success('Journey Completed.');
            }
        } catch (error) {
            toast.error('Failed to end journey');
        }
    };

    // QR Code Scanner Setup
    useEffect(() => {
        if (activeTab === 'scanner' && !scannerRef.current) {
            const scanner = new Html5QrcodeScanner("reader", { 
                fps: 10, 
                qrbox: { width: 250, height: 250 },
                aspectRatio: 1.0
            }, false);

            scanner.render(async (decodedText) => {
                await handleScanSuccess(decodedText, scanner);
            }, (error) => {
                // Ignore scan errors
            });

            scannerRef.current = scanner;
        }

        return () => {
            if (scannerRef.current) {
                scannerRef.current.clear().catch(error => {
                    console.error("Failed to clear scanner", error);
                });
                scannerRef.current = null;
            }
        };
    }, [activeTab]);

    const handleScanSuccess = async (qrCodeHash, scanner) => {
        if (scanning) return;
        setScanning(true);
        try {
            const response = await driverApi.scanQR({ qrCodeHash, scheduleId });
            if (response.success) {
                toast.success(response.message, { duration: 3000 });
                if (window.navigator.vibrate) window.navigator.vibrate(200);
                await fetchManifest();
                setTimeout(() => {
                    setActiveTab('manifest');
                    setScanning(false);
                }, 1500);
            } else {
                toast.error(response.message || 'Invalid Ticket');
                setScanning(false);
            }
        } catch (error) {
            toast.error(error.response?.data?.message || 'Scanning failed');
            setScanning(false);
        }
    };

    const handleManualBoarding = async (qrCodeHash) => {
        try {
            const response = await driverApi.scanQR({ qrCodeHash, scheduleId });
            if (response.success) {
                toast.success('Passenger marked as Boarded');
                fetchManifest();
            }
        } catch (error) {
            toast.error('Boarding update failed');
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center">
                <Loader2 className="w-10 h-10 text-shuttle-dark animate-spin" />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
            {/* Driver Header */}
            <div className="bg-shuttle-dark p-6 text-white shrink-0">
                <div className="flex items-center gap-4 mb-6">
                    <button onClick={() => navigate(-1)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                        <ArrowLeft size={24} />
                    </button>
                    <div className="flex-1">
                        <h1 className="text-xl font-black uppercase tracking-widest leading-none">Boarding Control</h1>
                        <div className="flex items-center gap-3 mt-2">
                             <p className={`text-[9px] font-black uppercase tracking-widest flex items-center gap-1.5 px-2 py-0.5 rounded-full ${['IN_TRANSIT', 'HALTED_AT_STOP'].includes(journey?.status) ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
                                <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${['IN_TRANSIT', 'HALTED_AT_STOP'].includes(journey?.status) ? 'bg-emerald-400' : 'bg-amber-400'}`}></span> 
                                {journey?.status || 'SCHEDULED'}
                            </p>
                            <span
                                className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest border ${isOnline ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-slate-500/20 border-slate-500 text-slate-400'}`}
                            >
                                {isOnline ? 'Online' : 'Offline'}
                            </span>
                        </div>
                    </div>
                    {journey?.status === 'SCHEDULED' && (
                        <button 
                            onClick={handleStartJourney}
                            className="bg-emerald-500 hover:bg-emerald-600 text-white px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-emerald-500/20 transition-all hover:scale-105 active:scale-95"
                        >
                            Start Trip
                        </button>
                    )}
                    {['IN_TRANSIT', 'HALTED_AT_STOP', 'EMERGENCY'].includes(journey?.status) && (
                        <button 
                            onClick={handleEndJourney}
                            className="bg-rose-500 hover:bg-rose-600 text-white px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-rose-500/20 transition-all hover:scale-105 active:scale-95"
                        >
                            End Trip
                        </button>
                    )}
                    <button onClick={fetchManifest} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                        <RefreshCcw size={20} />
                    </button>
                </div>

                <div className="flex bg-white/10 p-1 rounded-2xl border border-white/10">
                    <button 
                        onClick={() => setActiveTab('manifest')}
                        className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${
                            activeTab === 'manifest' ? 'bg-white text-shuttle-dark shadow-lg' : 'text-white/60 hover:text-white'
                        }`}
                    >
                        <Users size={16} /> Manifest
                    </button>
                    <button 
                        onClick={() => setActiveTab('scanner')}
                        className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${
                            activeTab === 'scanner' ? 'bg-white text-shuttle-dark shadow-lg' : 'text-white/60 hover:text-white'
                        }`}
                    >
                        <QrCode size={16} /> Scanner
                    </button>
                </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-y-auto px-6 pt-6 pb-10">
                {activeTab === 'manifest' ? (
                    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
                        {/* Summary Stats */}
                        <div className="grid grid-cols-2 gap-4">
                            <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm flex items-center gap-4">
                                <div className="w-10 h-10 bg-emerald-50 text-emerald-500 rounded-2xl flex items-center justify-center">
                                    <CheckCircle size={20} />
                                </div>
                                <div>
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Boarded</p>
                                    <p className="text-lg font-black text-shuttle-dark">
                                        {manifest.filter(b => b.boardingStatus === 'Boarded').length}
                                    </p>
                                </div>
                            </div>
                            <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm flex items-center gap-4">
                                <div className="w-10 h-10 bg-amber-50 text-amber-500 rounded-2xl flex items-center justify-center">
                                    <Clock size={20} />
                                </div>
                                <div>
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Pending</p>
                                    <p className="text-lg font-black text-shuttle-dark">
                                        {manifest.filter(b => b.boardingStatus === 'Pending').length}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Passenger List */}
                        <div className="space-y-4">
                            <h3 className="text-[11px] font-black uppercase text-slate-400 tracking-widest px-1 flex justify-between">
                                Passenger List ({manifest.length})
                                <span>Sort: Seat Order</span>
                            </h3>
                            
                            {manifest.length === 0 ? (
                                <div className="text-center py-20">
                                    <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4 opacity-50">
                                        <Users size={32} className="text-slate-400" />
                                    </div>
                                    <p className="text-slate-400 font-bold uppercase tracking-widest text-xs">No passengers booked yet</p>
                                </div>
                            ) : (
                                manifest.map((booking, idx) => (
                                    <div key={idx} className={`bg-white p-5 rounded-3xl border border-slate-100 shadow-lg transition-all ${
                                        booking.boardingStatus === 'Boarded' ? 'opacity-60 grayscale-[0.5]' : 'scale-100'
                                    }`}>
                                        <div className="flex justify-between items-start mb-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-12 h-12 bg-shuttle-dark/5 text-shuttle-dark border border-shuttle-dark/10 rounded-2xl flex items-center justify-center font-black text-lg">
                                                    {booking.seats}
                                                </div>
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <p className="text-base font-black text-shuttle-dark">{booking.passengers[0]?.name}</p>
                                                        {booking.boardingStatus === 'Boarded' && (
                                                            <CheckCircle size={14} className="text-emerald-500" />
                                                        )}
                                                    </div>
                                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                                                        <Phone size={10} /> +91 {booking.phone}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-tighter ${
                                                booking.boardingStatus === 'Boarded' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                                            }`}>
                                                {booking.boardingStatus}
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between pt-4 border-t border-slate-50 gap-4">
                                            <div className="flex -space-x-2">
                                                {booking.passengers.map((p, i) => (
                                                    <div key={i} className="w-8 h-8 rounded-full bg-slate-100 border-2 border-white flex items-center justify-center text-[10px] font-black text-slate-400 uppercase">
                                                        {p.name.charAt(0)}
                                                    </div>
                                                ))}
                                            </div>
                                            
                                            {booking.boardingStatus === 'Pending' && (
                                                <button 
                                                    onClick={() => handleManualBoarding(booking.qrCodeHash)}
                                                    className="flex-1 bg-shuttle-dark text-white py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest hover:scale-105 active:scale-95 transition-transform"
                                                >
                                                    Manual Board
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center h-full space-y-10 animate-in zoom-in-95 duration-300">
                        <div className="w-full max-w-sm aspect-square bg-black rounded-[40px] overflow-hidden shadow-2xl relative border-4 border-shuttle-dark">
                            {/* Scanning Overlay */}
                            <div className="absolute inset-0 z-10 pointer-events-none border-[30px] border-black/40"></div>
                            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 border-2 border-emerald-400 rounded-3xl z-20 animate-pulse flex items-center justify-center group">
                                <div className="absolute top-0 w-full h-1 bg-emerald-400 shadow-[0_0_15px_rgba(52,211,153,0.8)] animate-[scan_2s_italic_infinite]"></div>
                                <Scan size={32} className="text-emerald-400 opacity-30" />
                            </div>
                            
                            <div id="reader" className="w-full h-full object-cover"></div>
                        </div>

                        <div className="text-center space-y-4">
                            <div className="inline-flex items-center gap-2 px-4 py-2 bg-shuttle-light/10 text-shuttle-dark rounded-full">
                                <QrCode size={18} />
                                <span className="text-xs font-black uppercase tracking-widest">Align QR inside frame</span>
                            </div>
                            <p className="text-slate-400 text-[10px] font-bold uppercase tracking-widest leading-relaxed max-w-xs">
                                Holding the phone steady will help <br/> confirm boarding faster
                            </p>
                        </div>

                        {scanning && (
                            <div className="fixed inset-0 bg-shuttle-dark/80 backdrop-blur-md flex flex-col items-center justify-center z-[100] text-center p-10 animate-in fade-in duration-300">
                                <div className="bg-white p-8 rounded-[40px] shadow-2xl space-y-6 max-w-xs w-full">
                                    <div className="w-20 h-20 bg-emerald-50 rounded-full flex items-center justify-center mx-auto text-emerald-500 animate-bounce">
                                        <CheckCircle size={48} />
                                    </div>
                                    <div className="space-y-2">
                                        <h4 className="text-xl font-black text-shuttle-dark">Verifying Ticket...</h4>
                                        <p className="text-slate-400 text-xs font-bold uppercase tracking-widest">Please Wait</p>
                                    </div>
                                    <Loader2 className="w-8 h-8 text-shuttle-dark animate-spin mx-auto opacity-30" />
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Bottom Info Bar */}
            <div className="bg-white p-4 border-t border-slate-100 flex items-center justify-between text-[9px] font-black uppercase tracking-widest text-slate-400">
                <div className="flex items-center gap-2">
                    <MapPin size={10} /> 
                    {manifest[0]?.pnr?.split('-')[0] || 'QS'}-TRIP-{scheduleId?.slice(-4)}
                </div>
                <div className="flex items-center gap-2">
                    <Hash size={10} /> {manifest.length} Bookings
                </div>
            </div>
            
            <style sx>{`
                @keyframes scan {
                    0%, 100% { top: 0% }
                    50% { top: 100% }
                }
            `}</style>
        </div>
    );
};

export default DriverDashboard;
