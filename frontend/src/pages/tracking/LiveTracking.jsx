import React, { useMemo, useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { 
    MapPin, 
    Navigation, 
    Clock, 
    Bus, 
    ArrowLeft, 
    RefreshCcw, 
    Phone,
    ShieldCheck,
    AlertCircle,
    ChevronRight,
    User,
    CheckCircle
} from 'lucide-react';
import { customerApi } from '@/lib/api'
import socket from '@/lib/socket'
import { calculateDistanceAndEta } from '@/utils/geoCalculator'
import toast from 'react-hot-toast';

const LiveTracking = () => {
    const { journeyId } = useParams();
    const navigate = useNavigate();
    const [journey, setJourney] = useState(null);
    const [busLocation, setBusLocation] = useState(null);
    const [socketConnected, setSocketConnected] = useState(false);
    const [routeMeta, setRouteMeta] = useState({ stops: [], polylineData: '' });
    const [markerTopPercent, setMarkerTopPercent] = useState(50);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const fetchJourneyDetails = async () => {
        try {
            const response = await customerApi.trackJourney(journeyId);
            if (response.success) {
                setJourney(response.data);
                setBusLocation(response.data.current_location);
            }
        } catch (err) {
            setError('Failed to fetch tracking data');
            toast.error('Unable to connect to live tracking');
        } finally {
            setLoading(false);
        }
    };

    const fetchTripRouteData = async () => {
        try {
            const response = await customerApi.getTripRouteData(journeyId);
            if (response.success && response.data) {
                setRouteMeta({
                    stops: response.data.stops || [],
                    polylineData: response.data.polylineData || '',
                });
            }
        } catch {
            // fallback to /track response data
        }
    };

    useEffect(() => {
        fetchJourneyDetails();
        fetchTripRouteData();
    }, [journeyId]);

    const stopsForProgress = useMemo(() => {
        return Array.isArray(routeMeta.stops) && routeMeta.stops.length
            ? routeMeta.stops
            : Array.isArray(journey?.stops)
                ? journey.stops
                : [];
    }, [routeMeta.stops, journey?.stops]);

    const resolveMarkerTopPercent = (location, stops, currentIdx = 0) => {
        const totalStops = Array.isArray(stops) ? stops.length : 0;
        if (!totalStops) return 50;

        const lat = Number(location?.lat);
        const lng = Number(location?.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            const fallback = Math.max(0, Math.min(totalStops - 1, Number(currentIdx) || 0));
            return ((fallback + 0.5) * 100) / (totalStops + 1);
        }

        let bestIdx = 0;
        let bestDist = Number.POSITIVE_INFINITY;
        stops.forEach((stop, idx) => {
            const sLat = Number(stop?.lat);
            const sLng = Number(stop?.lng);
            if (!Number.isFinite(sLat) || !Number.isFinite(sLng)) return;
            const d = Math.hypot(lat - sLat, lng - sLng);
            if (d < bestDist) {
                bestDist = d;
                bestIdx = idx;
            }
        });

        return ((bestIdx + 0.5) * 100) / (totalStops + 1);
    };

    useEffect(() => {
        const nextTop = resolveMarkerTopPercent(
            busLocation,
            stopsForProgress,
            journey?.current_stop_index,
        );
        setMarkerTopPercent(nextTop);
    }, [busLocation, stopsForProgress, journey?.current_stop_index]);

    useEffect(() => {
        if (!journeyId) return;

        const onConnect = () => {
            setSocketConnected(true);
            socket.emit('join_trip_room', { tripId: journeyId });
            // keep backward compatibility
            socket.emit('join_journey_room', journeyId);
        };
        const onDisconnect = () => {
            setSocketConnected(false);
        };
        const onLiveMoved = (data) => {
            if (data?.lat == null || data?.lng == null) return;
            setBusLocation({
                lat: Number(data.lat),
                lng: Number(data.lng),
                speed: data.speed,
                heading: data.heading,
            });
        };

        socket.on('connect', onConnect);
        socket.on('disconnect', onDisconnect);
        socket.on('connect_error', () => {
            setSocketConnected(false);
            toast.error('Live socket disconnected. Reconnecting...');
        });
        socket.on('bus_location_moved', onLiveMoved);
        socket.on('bus_location_updated', onLiveMoved);

        if (!socket.connected) {
            socket.connect();
        } else {
            onConnect();
        }

        return () => {
            socket.emit('leave_trip_room', { tripId: journeyId });
            socket.emit('leave_journey_room', journeyId);
            socket.off('connect', onConnect);
            socket.off('disconnect', onDisconnect);
            socket.off('bus_location_moved', onLiveMoved);
            socket.off('bus_location_updated', onLiveMoved);
        };
    }, [journeyId]);

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-10 text-center">
                <div className="w-16 h-16 border-4 border-shuttle-dark border-t-transparent rounded-full animate-spin mb-4"></div>
                <p className="text-shuttle-dark font-black uppercase tracking-widest text-xs animate-pulse">Initializing Live Radar...</p>
            </div>
        );
    }

    if (error || !journey) {
        return (
            <div className="min-h-screen bg-white flex flex-col items-center justify-center p-10 text-center">
                <AlertCircle size={64} className="text-rose-500 mb-6" />
                <h2 className="text-2xl font-black text-shuttle-dark mb-2 uppercase">Tracking Unavailable</h2>
                <p className="text-slate-400 text-sm mb-8 max-w-xs font-medium">We couldn't connect to this bus. It might be offline or the journey hasn't started yet.</p>
                <button 
                    onClick={() => navigate(-1)}
                    className="bg-shuttle-dark text-white px-8 py-3 rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl active:scale-95 transition-transform"
                >
                    Go Back
                </button>
            </div>
        );
    }

    const { driver, bus, stops: trackStops, status, current_stop_index } = journey;
    const stops = routeMeta.stops.length ? routeMeta.stops : trackStops || [];
    const nextStop = stops[Math.min((current_stop_index ?? 0) + 1, Math.max(stops.length - 1, 0))];
    const liveSpeed = Number(busLocation?.speed) > 0 ? Number(busLocation.speed) : 40;
    const etaLive = (busLocation?.lat != null && busLocation?.lng != null && nextStop?.lat != null && nextStop?.lng != null)
        ? calculateDistanceAndEta({
            fromLat: busLocation.lat,
            fromLng: busLocation.lng,
            toLat: nextStop.lat,
            toLng: nextStop.lng,
            speedKmph: liveSpeed,
        })
        : null;

    return (
        <div className="min-h-screen bg-white flex flex-col font-sans selection:bg-shuttle-light">
            {/* Header */}
            <div className="fixed top-0 inset-x-0 z-50 bg-white/80 backdrop-blur-md border-b border-slate-100 px-6 py-4 flex items-center gap-4">
                <button onClick={() => navigate(-1)} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                    <ArrowLeft size={24} className="text-shuttle-dark" />
                </button>
                <div className="flex-1">
                    <h1 className="text-lg font-black text-shuttle-dark uppercase tracking-tight leading-none">Live Tracking</h1>
                    <div className="flex items-center gap-2 mt-1">
                        <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${['IN_TRANSIT', 'HALTED_AT_STOP'].includes(status) ? 'bg-emerald-500' : 'bg-amber-500'}`}></span>
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                            {socketConnected ? (['IN_TRANSIT', 'HALTED_AT_STOP'].includes(status) ? 'Bus is enroute' : 'Waiting to start') : 'Live socket reconnecting'}
                        </p>
                    </div>
                </div>
                <button onClick={fetchJourneyDetails} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                    <RefreshCcw size={20} className="text-slate-400" />
                </button>
            </div>

            {/* Map Placeholder / Visualizer */}
            <div className="flex-1 mt-[72px] relative overflow-hidden bg-slate-50">
                {/* SVG Route Visualization */}
                <div className="absolute inset-0 flex items-center justify-center p-12 overflow-hidden">
                    <div className="w-full max-w-md aspect-3/4 relative">
                         {/* Abstract Route Line */}
                         <div className="absolute inset-x-1/2 top-0 bottom-0 w-1 bg-slate-200 rounded-full">
                            <div 
                                className="absolute top-0 w-full bg-shuttle-dark transition-all duration-1000 ease-out" 
                                style={{ height: `${(current_stop_index + 1) * (100 / (stops.length + 1))}%` }}
                            ></div>
                         </div>

                         {/* Starting Point */}
                         <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 bg-white border-4 border-slate-300 rounded-full shadow-sm"></div>

                         {/* Stops */}
                         {stops.map((stop, idx) => (
                             <div 
                                key={idx}
                                className="absolute left-1/2 -translate-x-1/2 flex items-center group"
                                style={{ top: `${(idx + 1) * (100 / (stops.length + 1))}%` }}
                             >
                                <div className={`w-4 h-4 rounded-full border-4 transition-colors z-10 ${idx < current_stop_index ? 'bg-shuttle-dark border-shuttle-dark' : 'bg-white border-slate-300'}`}></div>
                                <div className="absolute left-6 whitespace-nowrap opacity-40 group-hover:opacity-100 transition-opacity">
                                    <p className="text-[10px] font-black uppercase text-shuttle-dark tracking-tighter">{stop.stopName}</p>
                                </div>
                             </div>
                         ))}

                         {/* Destination */}
                         <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 w-6 h-6 bg-emerald-500 text-white rounded-full shadow-lg flex items-center justify-center">
                             <MapPin size={12} />
                         </div>

                         {/* Bus Marker (Live Position) */}
                         <div
                            className="absolute left-1/2 -translate-x-1/2 w-12 h-12 bg-shuttle-dark text-white rounded-3xl shadow-2xl flex flex-col items-center justify-center border-4 border-white transition-all duration-1000 ease-in-out z-20"
                            style={{ top: `${markerTopPercent}%` }}
                         >
                            <Bus size={20} className="animate-bounce" />
                            <div className="absolute -bottom-8 bg-black/80 backdrop-blur-sm text-[8px] font-black uppercase tracking-widest px-2 py-1 rounded-full whitespace-nowrap">
                                Moving Now
                            </div>
                         </div>
                    </div>
                </div>

                {/* Tracking Controls Overlay */}
                <div className="absolute bottom-10 inset-x-6 space-y-4">
                    {/* Bus & Driver Card */}
                    <div className="bg-white/95 backdrop-blur-lg p-5 rounded-[40px] shadow-2xl border border-white/20">
                        <div className="flex items-center justify-between mb-6">
                            <div className="flex items-center gap-4">
                                <div className="w-14 h-14 bg-shuttle-dark rounded-[24px] flex items-center justify-center text-white shadow-lg shadow-shuttle-dark/20">
                                    <Bus size={28} />
                                </div>
                                <div>
                                    <h3 className="text-lg font-black text-shuttle-dark leading-none uppercase">{bus?.busNumber}</h3>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Bus ID: {bus?._id ? String(bus._id).slice(-6) : '--'}</p>
                                </div>
                            </div>
                            <div className="text-right">
                                <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-100 text-emerald-700 rounded-full text-[9px] font-black uppercase tracking-widest">
                                    <Clock size={12} /> {etaLive ? `${etaLive.etaMinutes} MINS ETA` : 'ETA --'}
                                </div>
                                {etaLive && (
                                    <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                                        {etaLive.distanceLeftKm} KM LEFT
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-4 p-4 bg-slate-50 rounded-3xl border border-slate-100">
                            <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-shuttle-dark border border-slate-200">
                                <User size={24} />
                            </div>
                            <div className="flex-1">
                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">Assigned Driver</p>
                                <h4 className="text-sm font-black text-shuttle-dark uppercase">{driver?.name || 'Driver Name'}</h4>
                            </div>
                            <a 
                                href={`tel:${driver?.phone}`}
                                className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-emerald-500 shadow-sm border border-slate-200 active:scale-90 transition-transform"
                            >
                                <Phone size={20} />
                            </a>
                        </div>
                    </div>

                    {/* Quick Info Bar */}
                    <div className="flex gap-4">
                        <div className="flex-1 bg-emerald-600 p-4 rounded-[32px] text-white flex items-center justify-center gap-3 shadow-xl shadow-emerald-600/20">
                            <ShieldCheck size={20} />
                            <span className="text-[10px] font-black uppercase tracking-widest">Verified Journey</span>
                        </div>
                        <button className="w-16 h-16 bg-white p-4 rounded-[32px] flex items-center justify-center shadow-xl border border-slate-100 active:scale-95 transition-transform">
                            <Navigation size={24} className="text-shuttle-dark" />
                        </button>
                    </div>
                </div>
            </div>
            
            {/* Stops Detail Section */}
            <div className="bg-white px-6 pt-10 pb-20 border-t border-slate-100 rounded-t-[50px] -mt-10 z-10 shadow-[0_-20px_50px_rgba(0,0,0,0.05)]">
                <div className="w-12 h-1.5 bg-slate-100 rounded-full mx-auto mb-10"></div>
                
                <h3 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-8 px-2 flex justify-between items-center">
                    Journey Milestones
                    <span className="text-[10px] text-shuttle-dark">{stops.length} STOPS</span>
                </h3>

                <div className="space-y-6">
                    {stops.map((stop, idx) => (
                        <div key={idx} className="flex items-start gap-6 group">
                            <div className="flex flex-col items-center">
                                <div className={`w-6 h-6 rounded-full flex items-center justify-center border-2 transition-all duration-500 ${
                                    idx <= current_stop_index ? 'bg-shuttle-dark border-shuttle-dark text-white' : 'bg-white border-slate-200 text-slate-300'
                                }`}>
                                    {idx < current_stop_index ? <CheckCircle size={12} /> : <span className="text-[8px] font-black">{idx + 1}</span>}
                                </div>
                                {idx !== stops.length - 1 && (
                                    <div className="w-0.5 h-12 bg-slate-100 group-last:hidden"></div>
                                )}
                            </div>
                            <div className="flex-1 pb-2">
                                <div className="flex justify-between items-start">
                                    <div>
                                        <h4 className={`text-sm font-black uppercase transition-colors ${idx <= current_stop_index ? 'text-shuttle-dark' : 'text-slate-400'}`}>
                                            {stop.stopName}
                                        </h4>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Scheduled Stop</p>
                                    </div>
                                    {idx === current_stop_index && ['IN_TRANSIT', 'HALTED_AT_STOP', 'EMERGENCY'].includes(status) && (
                                        <div className="px-2 py-1 bg-emerald-50 text-emerald-600 rounded-lg text-[8px] font-black uppercase animate-pulse">
                                            Current Stop
                                        </div>
                                    )}
                                </div>
                            </div>
                            <ChevronRight size={16} className="text-slate-200" />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default LiveTracking;
