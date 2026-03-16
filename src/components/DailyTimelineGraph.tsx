import React from 'react';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer
} from 'recharts';

interface DailyTimelineGraphProps {
    data: {
        time: number; // minutes from midnight
        state: number; // 0 or 1
    }[];
    date: string;
    onDateChange: (date: string) => void;
}

export const DailyTimelineGraph: React.FC<DailyTimelineGraphProps> = ({ data, date, onDateChange }) => {
    const formatTime = (minutes: number) => {
        // Round to nearest minute for cleaner labels
        const totalMinutes = Math.round(minutes);
        const h = Math.floor(totalMinutes / 60);
        const m = totalMinutes % 60;
        const ampm = h >= 12 ? 'PM' : 'AM';
        const displayH = h % 12 || 12;
        return `${displayH}:${m.toString().padStart(2, '0')} ${ampm}`;
    };

    return (
        <div style={{ padding: '0', flex: '2 1 600px', minWidth: 'min(100%, 280px)' }}>
            <div className="flex-between" style={{ marginBottom: '1rem' }}>
                <div className="flex-center gap-md">
                    <div className="p-1.5 rounded-lg bg-[#1db954]/10">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1db954" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                            <line x1="16" y1="2" x2="16" y2="6" />
                            <line x1="8" y1="2" x2="8" y2="6" />
                            <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                    </div>
                    <div>
                        <h3 className="text-lg font-black leading-tight">Daily Spotify Activity Timeline</h3>
                        <p className="text-[10px] text-muted uppercase tracking-widest font-bold">Listening vs stopped</p>
                    </div>
                </div>

                <input
                    type="date"
                    value={date}
                    onChange={(e) => onDateChange(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-[#3b82f6]/50"
                />
            </div>

            <div style={{ width: '100%', height: '180px' }}>
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data} margin={{ top: 5, right: 5, left: -10, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                        <XAxis
                            type="number"
                            dataKey="time"
                            domain={[0, 1440]}
                            scale="linear"
                            tickFormatter={formatTime}
                            stroke="#71717a"
                            fontSize={9}
                            tickLine={false}
                            axisLine={false}
                            ticks={[0, 180, 360, 540, 720, 900, 1080, 1260, 1440]} // Every 3 hours
                        />
                        <YAxis 
                            domain={[0, 1.2]}
                            ticks={[0, 1]}
                            tickFormatter={(val) => val === 1 ? 'PLAY' : 'STOP'}
                            stroke="#71717a"
                            fontSize={9}
                            tickLine={false}
                            axisLine={false}
                        />
                        <Tooltip
                            contentStyle={{
                                backgroundColor: '#18181b',
                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                borderRadius: '8px',
                                padding: '8px',
                                fontSize: '11px'
                            }}
                            labelFormatter={(label) => `Time: ${formatTime(label as number)}`}
                            formatter={(_value, _name, props) => {
                                const payload = props.payload;
                                if (payload.state === 1 && payload.track) {
                                    return [payload.track, 'Now Playing'];
                                }
                                return ['Stopped / Silence', 'Status'];
                            }}
                        />
                        <Area
                            type="stepAfter"
                            dataKey="state"
                            stroke="#1db954"
                            fill="#1db954"
                            fillOpacity={0.2}
                            strokeWidth={2}
                            animationDuration={1000}
                        />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
            
            <div className="mt-4 flex gap-4 text-[10px] items-center">
                <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-sm bg-[#1db954]"></div>
                    <span className="text-muted uppercase font-bold tracking-wider">Active Play Session</span>
                </div>
                <div className="flex items-center gap-1.5 opacity-50">
                    <div className="w-2 h-0.5 bg-white/20"></div>
                    <span className="text-muted uppercase font-bold tracking-wider">Stopped / Silence</span>
                </div>
            </div>
        </div>
    );
};
