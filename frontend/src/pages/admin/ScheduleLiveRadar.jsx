import React, { useState, useEffect } from 'react';
import { 
    Radar, Activity, MapPin, Clock, CheckCircle, 
    ChevronRight, Bus, User, Navigation, AlertCircle, RefreshCw
} from 'lucide-react';
import { adminApi } from '@/lib/api'
import { toast } from 'react-hot-toast';

const ScheduleLiveRadar = () => {
    const [schedules, setSchedules] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetchOngoingSchedules();
        const interval = setInterval(fetchOngoingSchedules, 30000); // Auto refresh every 30s
        return () => clearInterval(interval);
    }, []);

    const fetchOngoingSchedules = async () => {
        try {
            const { data } = await adminApi.getAllSchedules();
            // Filter only ongoing or today's schedules for the radar
            const ongoing = data.filter(s => ['IN_TRANSIT', 'HALTED_AT_STOP', 'SCHEDULED', 'EMERGENCY'].includes(s.status));
            setSchedules(ongoing);
            setLoading(false);
        } catch (error) {
            toast.error('Failed to fetch live radar data');
            setLoading(false);
        }
    };

    const getStatusColor = (status) => {
        switch (status) {
            case 'IN_TRANSIT': return 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20';
            case 'SCHEDULED': return 'text-blue-400 bg-blue-400/10 border-blue-400/20';
            case 'HALTED_AT_STOP': return 'text-amber-400 bg-amber-400/10 border-amber-400/20';
            case 'EMERGENCY': return 'text-red-400 bg-red-400/10 border-red-400/20';
            default: return 'text-slate-400 bg-slate-400/10 border-slate-400/20';
        }
    };

    return (
        <div className="min-h-screen bg-[#0f172a] text-white p-6 pt-24">
            <div className="max-w-7xl mx-auto space-y-8">
                {/* Header */}
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white/5 backdrop-blur-xl border border-white/10 p-8 rounded-[2rem] shadow-2xl relative overflow-hidden">
                    <div className="absolute -right-12 -top-12 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl animate-pulse" />
                    
                    <div className="flex items-center gap-6 relative z-10">
                        <div className="w-16 h-16 bg-blue-500 rounded-2xl flex items-center justify-center shadow-lg shadow-blue-500/30">
                            <Radar size={32} className="animate-spin-slow" />
                        </div>
                        <div>
                            <h1 className="text-3xl font-black tracking-tight bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
                                Live Journey Radar
                            </h1>
                            <div className="flex items-center gap-2 text-emerald-400 text-sm font-medium mt-1">
                                <Activity size={14} className="animate-pulse" />
                                <span>Real-time milestone tracking active</span>
                            </div>
                        </div>
                    </div>

                    <button 
                        onClick={fetchOngoingSchedules}
                        disabled={loading}
                        className="flex items-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 border border-white/10 rounded-2xl transition-all font-bold text-sm"
                    >
                        <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
                        Sync Data
                    </button>
                </div>

                {/* Radar Grid */}
                {loading ? (
                    <div className="h-96 flex items-center justify-center">
                        <div className="text-center space-y-4">
                            <RefreshCw size={48} className="animate-spin text-blue-500 mx-auto" />
                            <p className="text-slate-400 font-medium">Scanning fleet telemetry...</p>
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-6">
                        {schedules.map((schedule) => (
                            <div key={schedule._id} className="group bg-white/5 backdrop-blur-md border border-white/10 rounded-[2.5rem] p-8 hover:bg-white/10 transition-all duration-500 hover:border-white/20 shadow-xl overflow-hidden relative">
                                {/* Status Chip */}
                                <div className={`absolute top-8 right-8 px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-[0.2em] border shadow-sm ${getStatusColor(schedule.status)}`}>
                                    {schedule.status}
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-4 gap-12">
                                    {/* Column 1: Info */}
                                    <div className="space-y-6">
                                        <div className="space-y-4">
                                            <div className="flex items-center gap-2 text-slate-400 text-sm font-bold uppercase tracking-wider">
                                                <Bus size={14} /> Fleet Details
                                            </div>
                                            <div className="space-y-1">
                                                <h3 className="text-2xl font-black">{schedule.busId?.busNumber}</h3>
                                                <p className="text-slate-400 font-medium flex items-center gap-2">
                                                    {schedule.busId?.busName} 
                                                    <span className="w-1 h-1 bg-slate-600 rounded-full" />
                                                    {schedule.busId?.busType}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="space-y-4">
                                            <div className="flex items-center gap-2 text-slate-400 text-sm font-bold uppercase tracking-wider">
                                                <User size={14} /> Assigned Pilot
                                            </div>
                                            <div className="flex items-center gap-4">
                                                <div className="w-10 h-10 bg-slate-800 rounded-xl flex items-center justify-center text-slate-400">
                                                    <User size={20} />
                                                </div>
                                                <div>
                                                    <p className="font-bold">{schedule.driverId?.name}</p>
                                                    <p className="text-xs text-slate-500">{schedule.driverId?.phone}</p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Column 2-4: Timeline Architecture */}
                                    <div className="lg:col-span-3 space-y-8">
                                        <div className="flex justify-between items-end">
                                            <div className="space-y-1">
                                                <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest">Active Route</p>
                                                <p className="text-xl font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">
                                                    {schedule.routeId?.routeName}
                                                </p>
                                            </div>
                                            <div className="flex gap-8">
                                                <div className="text-right">
                                                    <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest italic">Departure</p>
                                                    <p className="font-mono font-bold text-lg">{new Date(schedule.departureDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                                </div>
                                                <div className="text-right">
                                                    <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest italic text-emerald-400">ETA</p>
                                                    <p className="font-mono font-bold text-lg text-emerald-400">{new Date(schedule.arrivalDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Journey Timeline */}
                                        <div className="relative pt-12 pb-8 px-4">
                                            {/* Track Background */}
                                            <div className="absolute top-[3.75rem] left-8 right-8 h-1 bg-slate-800 rounded-full" />
                                            
                                            <div className="flex justify-between relative mt-2">
                                                {/* Source */}
                                                <div className="flex flex-col items-center gap-3 relative z-10 w-12 translate-y-[-1.15rem]">
                                                    <div className={`w-10 h-10 rounded-2xl flex items-center justify-center border-2 transition-all duration-500 ${['IN_TRANSIT', 'HALTED_AT_STOP', 'COMPLETED'].includes(schedule.status) ? 'bg-emerald-500 border-emerald-400 shadow-lg shadow-emerald-500/20' : 'bg-slate-900 border-slate-700'}`}>
                                                        <CheckCircle size={20} className={['IN_TRANSIT', 'HALTED_AT_STOP', 'COMPLETED'].includes(schedule.status) ? 'text-white' : 'text-slate-700'} />
                                                    </div>
                                                    <p className="text-[10px] font-black text-center whitespace-nowrap uppercase tracking-tighter text-slate-400">
                                                        {schedule.routeId?.source?.name}
                                                    </p>
                                                </div>

                                                {/* Intermediate Stops */}
                                                {schedule.routeId?.stops?.map((stop, sIdx) => {
                                                    const isCrossed = schedule.crossedStops?.some(cs => cs.stop_index === sIdx);
                                                    return (
                                                        <div key={sIdx} className="flex flex-col items-center gap-3 relative z-10 w-12 translate-y-[-1.15rem]">
                                                            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center border-2 transition-all duration-500 ${isCrossed ? 'bg-emerald-500 border-emerald-400 shadow-lg shadow-emerald-500/20' : 'bg-slate-900 border-slate-700'}`}>
                                                                {isCrossed ? (
                                                                    <CheckCircle size={20} className="text-white" />
                                                                ) : (
                                                                    <div className="w-2 h-2 bg-slate-700 rounded-full" />
                                                                )}
                                                            </div>
                                                            <div className="text-center">
                                                                <p className="text-[10px] font-black whitespace-nowrap uppercase tracking-tighter text-slate-400">
                                                                    {stop.stopName}
                                                                </p>
                                                                {isCrossed && schedule.crossedStops?.find(cs => cs.stop_index === sIdx) && (
                                                                    <p className="text-[8px] text-emerald-400 font-mono font-bold mt-0.5">
                                                                        {new Date(schedule.crossedStops.find(cs => cs.stop_index === sIdx).crossed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}

                                                {/* Destination */}
                                                <div className="flex flex-col items-center gap-3 relative z-10 w-12 translate-y-[-1.15rem]">
                                                    <div className={`w-10 h-10 rounded-2xl flex items-center justify-center border-2 transition-all duration-500 ${schedule.status === 'COMPLETED' ? 'bg-emerald-500 border-emerald-400 shadow-lg shadow-emerald-500/20' : 'bg-slate-900 border-slate-700'}`}>
                                                        <Navigation size={20} className={schedule.status === 'COMPLETED' ? 'text-white' : 'text-slate-700'} />
                                                    </div>
                                                    <p className="text-[10px] font-black text-center whitespace-nowrap uppercase tracking-tighter text-slate-400">
                                                        {schedule.routeId?.destination?.name}
                                                    </p>
                                                </div>
                                            </div>

                                            {/* Progress Overlay Track */}
                                            {['IN_TRANSIT', 'HALTED_AT_STOP'].includes(schedule.status) && (
                                                <div className="absolute top-[3.75rem] left-8 right-8 h-1 overflow-hidden pointer-events-none">
                                                    <div 
                                                        className="h-full bg-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.5)] transition-all duration-1000 ease-in-out"
                                                        style={{ width: `${((schedule.current_stop_index + 1) / (schedule.routeId?.stops?.length + 1)) * 100}%` }}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}

                        {schedules.length === 0 && (
                            <div className="bg-white/5 border border-dashed border-white/10 rounded-[3rem] p-24 text-center">
                                <Radar size={64} className="mx-auto mb-6 text-slate-600 opacity-20" />
                                <h3 className="text-2xl font-bold text-slate-400 uppercase tracking-widest italic">Radar Clean</h3>
                                <p className="text-slate-600 mt-2">No ongoing or upcoming schedules found in current window.</p>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default ScheduleLiveRadar;
