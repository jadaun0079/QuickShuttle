import { useState, useMemo } from "react"
import { Monitor as Seater, Bed as Sleeper, Check, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"

const COLS = 5 
const AISLE_COL = 2

export default function SeatSelection({ 
    seatLayout = [], 
    bookedSeats = [], 
    baseFare = 0,
    onConfirmSelection
}) {
    const [selectedSeats, setSelectedSeats] = useState([])

    // Helper to organize seats into a grid for rendering
    const decks = useMemo(() => {
        const organize = (deckName) => {
            const deckSeats = seatLayout.filter(s => s.deck === deckName)
            if (deckSeats.length === 0) return []

            const rows = []
            // Group by row based on seat numbering or position
            // Since our flat layout doesn't store row/col, we'll infer it or use a simpler grid
            // For now, let's just group them into rows of 5 (with aisle)
            let currentRow = []
            deckSeats.forEach((seat, index) => {
                const col = index % 4
                if (col === 0 && currentRow.length > 0) {
                    rows.push(currentRow)
                    currentRow = []
                }
                
                // Add aisle logic
                if (currentRow.length === AISLE_COL) {
                    currentRow.push({ type: 'Aisle' })
                }
                currentRow.push(seat)
            })
            if (currentRow.length > 0) {
                // Pad last row if needed
                while (currentRow.length < COLS) {
                    if (currentRow.length === AISLE_COL) currentRow.push({ type: 'Aisle' })
                    else currentRow.push({ type: 'No-Seat' })
                }
                rows.push(currentRow)
            }
            return rows
        }

        return {
            lower: organize("Lower"),
            upper: organize("Upper")
        }
    }, [seatLayout])

    const toggleSeat = (seat) => {
        if (bookedSeats.includes(seat.seatNumber)) return
        
        setSelectedSeats(prev => {
            if (prev.find(s => s.seatNumber === seat.seatNumber)) {
                return prev.filter(s => s.seatNumber !== seat.seatNumber)
            }
            if (prev.length >= 6) {
                alert("You can select up to 6 seats at a time.")
                return prev
            }
            return [...prev, seat]
        })
    }

    const totalFare = selectedSeats.reduce((acc, seat) => {
        return acc + (baseFare * (seat.priceMultiplier || 1))
    }, 0)

    const renderSeat = (seat, idx) => {
        if (seat.type === 'Aisle') return <div key={`aisle-${idx}`} className="w-10 h-10" />
        if (seat.type === 'No-Seat') return <div key={`none-${idx}`} className="w-10 h-10" />

        const isBooked = bookedSeats.includes(seat.seatNumber)
        const isSelected = selectedSeats.find(s => s.seatNumber === seat.seatNumber)

        return (
            <button
                key={seat.seatNumber}
                disabled={isBooked}
                onClick={() => toggleSeat(seat)}
                className={cn(
                    "relative w-10 h-10 md:w-12 md:h-12 rounded-xl border-2 flex items-center justify-center transition-all active:scale-90 group",
                    isBooked ? "bg-slate-100 border-slate-200 text-slate-300 cursor-not-allowed" :
                    isSelected ? "bg-shuttle-dark border-shuttle-dark text-white shadow-lg shadow-shuttle-dark/30" :
                    "bg-white border-slate-200 text-slate-400 hover:border-shuttle-light hover:text-shuttle-light"
                )}
                title={`${seat.seatNumber} - ${seat.type}`}
            >
                {seat.type === 'Sleeper' ? <Sleeper size={18} /> : <Seater size={18} />}
                <span className={cn(
                    "absolute -top-3 left-1/2 -translate-x-1/2 text-[8px] font-black uppercase px-1 rounded-sm",
                    isSelected ? "bg-shuttle-dark text-white" : "bg-slate-100 text-slate-400"
                )}>
                    {seat.seatNumber}
                </span>
                {isSelected && (
                    <div className="absolute -right-1 -top-1 bg-emerald-500 rounded-full p-0.5 border border-white">
                        <Check size={8} strokeWidth={4} />
                    </div>
                )}
            </button>
        )
    }

    return (
        <div className="bg-white p-6 md:p-8 border-t border-slate-100 animate-in slide-in-from-top-4 duration-500">
            <div className="grid lg:grid-cols-2 gap-12">
                {/* Visual Map */}
                <div className="space-y-6">
                    <div className="flex items-center justify-between mb-2">
                        <h4 className="text-sm font-black text-shuttle-dark uppercase tracking-widest flex items-center gap-2">
                            Select Your Seats
                            <div className="w-1.5 h-1.5 rounded-full bg-shuttle-light animate-pulse" />
                        </h4>
                        
                        <div className="flex gap-4">
                            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase">
                                <div className="w-3 h-3 rounded-sm border border-slate-200" />
                                Available
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase">
                                <div className="w-3 h-3 rounded-sm bg-slate-100 border border-slate-100" />
                                Booked
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase">
                                <div className="w-3 h-3 rounded-sm bg-shuttle-dark" />
                                Selected
                            </div>
                        </div>
                    </div>

                    {decks.upper.length > 0 ? (
                        <Tabs defaultValue="lower" className="w-full">
                            <TabsList className="grid w-full grid-cols-2 h-12 p-1 bg-slate-50 rounded-xl mb-6">
                                <TabsTrigger value="lower" className="rounded-lg font-bold text-xs uppercase tracking-wider">Lower Deck</TabsTrigger>
                                <TabsTrigger value="upper" className="rounded-lg font-bold text-xs uppercase tracking-wider">Upper Deck</TabsTrigger>
                            </TabsList>
                            <TabsContent value="lower" className="bg-slate-50/50 rounded-3xl p-8 border border-slate-100">
                                <div className="space-y-4 max-w-[280px] mx-auto">
                                    <div className="text-center text-[10px] font-black text-slate-300 uppercase tracking-widest mb-6 border-b border-slate-200 pb-2">Front</div>
                                    {decks.lower.map((row, rIdx) => (
                                        <div key={rIdx} className="flex justify-between gap-4">
                                            {row.map((seat, cIdx) => renderSeat(seat, cIdx))}
                                        </div>
                                    ))}
                                    <div className="text-center text-[10px] font-black text-slate-300 uppercase tracking-widest mt-6 border-t border-slate-200 pt-2">Rear</div>
                                </div>
                            </TabsContent>
                            <TabsContent value="upper" className="bg-slate-50/50 rounded-3xl p-8 border border-slate-100">
                                <div className="space-y-4 max-w-[280px] mx-auto">
                                    <div className="text-center text-[10px] font-black text-slate-300 uppercase tracking-widest mb-6 border-b border-slate-200 pb-2">Front</div>
                                    {decks.upper.map((row, rIdx) => (
                                        <div key={rIdx} className="flex justify-between gap-4">
                                            {row.map((seat, cIdx) => renderSeat(seat, cIdx))}
                                        </div>
                                    ))}
                                    <div className="text-center text-[10px] font-black text-slate-300 uppercase tracking-widest mt-6 border-t border-slate-200 pt-2">Rear</div>
                                </div>
                            </TabsContent>
                        </Tabs>
                    ) : (
                        <div className="bg-slate-50/50 rounded-3xl p-8 border border-slate-100">
                             <div className="space-y-4 max-w-[280px] mx-auto">
                                <div className="text-center text-[10px] font-black text-slate-300 uppercase tracking-widest mb-6 border-b border-slate-200 pb-2">Front</div>
                                {decks.lower.map((row, rIdx) => (
                                    <div key={rIdx} className="flex justify-between gap-4">
                                        {row.map((seat, cIdx) => renderSeat(seat, cIdx))}
                                    </div>
                                ))}
                                <div className="text-center text-[10px] font-black text-slate-300 uppercase tracking-widest mt-6 border-t border-slate-200 pt-2">Rear</div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Selection Summary */}
                <div className="flex flex-col justify-between">
                    <div className="space-y-8">
                        <div>
                            <h4 className="text-sm font-black text-shuttle-dark uppercase tracking-widest mb-4">Fare Details</h4>
                            <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-sm space-y-4">
                                <div className="flex justify-between items-center text-sm">
                                    <span className="text-slate-400 font-bold">Base Fare</span>
                                    <span className="text-shuttle-dark font-black">₹{baseFare}</span>
                                </div>
                                <div className="h-[1px] bg-slate-50" />
                                {selectedSeats.length > 0 ? (
                                    <div className="space-y-3">
                                        {selectedSeats.map(seat => (
                                            <div key={seat.seatNumber} className="flex justify-between items-center animate-in slide-in-from-left-2 transition-all">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[10px] font-black bg-slate-100 px-2 py-0.5 rounded text-shuttle-dark">{seat.seatNumber}</span>
                                                    <span className="text-xs font-bold text-slate-500 uppercase">{seat.type}</span>
                                                </div>
                                                <span className="text-xs font-black text-shuttle-dark">₹{baseFare * (seat.priceMultiplier || 1)}</span>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400 italic font-medium">No seats selected yet</p>
                                )}
                            </div>
                        </div>

                        <div className="bg-shuttle-dark/5 p-6 rounded-2xl flex items-start gap-4">
                            <Info size={18} className="text-shuttle-light flex-shrink-0 mt-0.5" />
                            <p className="text-[10px] font-bold text-slate-500 leading-relaxed uppercase">
                                Note: You can select up to 6 seats. Final fare includes all taxes. Seat availability is updated in real-time.
                            </p>
                        </div>
                    </div>

                    <div className="pt-8 border-t border-slate-100 mt-8 space-y-6">
                        <div className="flex items-end justify-between">
                            <div>
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Total Amount</p>
                                <p className="text-4xl font-black text-shuttle-dark">₹{totalFare}</p>
                            </div>
                            <div className="text-right">
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Seats Selected</p>
                                <p className="text-xl font-black text-shuttle-light">{selectedSeats.length}</p>
                            </div>
                        </div>

                        <Button 
                            disabled={selectedSeats.length === 0}
                            onClick={() => onConfirmSelection(selectedSeats, totalFare)}
                            className="qs-btn-primary w-full !h-16 !rounded-2xl shadow-xl shadow-shuttle-dark/20 flex items-center justify-center gap-3 group/btn"
                        >
                            <span className="text-sm font-black uppercase tracking-[0.1em]">Proceed to Book</span>
                            <Check size={20} className="group-hover/btn:scale-110 transition-transform" />
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    )
}
