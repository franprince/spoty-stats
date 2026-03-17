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
        track?: string;
    }[];
}

export const DailyTimelineGraph: React.FC<DailyTimelineGraphProps> = ({ data }) => {
    const formatTime = (minutes: number) => {
        const totalMinutes = Math.round(minutes);
        const h = Math.floor(totalMinutes / 60);
        const m = totalMinutes % 60;
        const ampm = h >= 12 ? 'PM' : 'AM';
        const displayH = h % 12 || 12;
        return `${displayH}:${m.toString().padStart(2, '0')} ${ampm}`;
    };

    return (
        <div className="w-full h-[350px] min-w-0">
            <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 20, right: 5, left: -25, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" vertical={false} />
                    <XAxis
                        type="number"
                        dataKey="time"
                        domain={[0, 1440]}
                        scale="linear"
                        tickFormatter={formatTime}
                        stroke="rgba(255,255,255,0.3)"
                        fontSize={10}
                        fontWeight={900}
                        tickLine={false}
                        axisLine={false}
                        ticks={[0, 180, 360, 540, 720, 900, 1080, 1260, 1440]}
                    />
                    <YAxis
                        domain={[0, 1.2]}
                        ticks={[0, 1]}
                        tickFormatter={(val) => val === 1 ? 'PLAY' : 'STOP'}
                        stroke="rgba(255,255,255,0.3)"
                        fontSize={10}
                        fontWeight={900}
                        tickLine={false}
                        axisLine={false}
                        padding={{ top: 10 }}
                    />
                    <Tooltip
                        cursor={{ stroke: 'rgba(255,255,255,0.1)', strokeWidth: 1 }}
                        contentStyle={{
                            backgroundColor: '#121214',
                            border: 'none',
                            borderRadius: '16px',
                            fontWeight: 900,
                            boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
                            padding: '12px'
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
                        fillOpacity={0.15}
                        strokeWidth={3}
                        animationDuration={1000}
                    />
                </AreaChart>
            </ResponsiveContainer>

            <div className="mt-2 flex gap-6 text-[10px] items-center justify-center">
                <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-[#1db954] shadow-[0_0_10px_rgba(29,185,84,0.3)]"></div>
                    <span className="text-white/40 uppercase font-black tracking-[0.15em]">Active Play Session</span>
                </div>
                <div className="flex items-center gap-2 opacity-50">
                    <div className="w-2.5 h-0.5 bg-white/20"></div>
                    <span className="text-white/40 uppercase font-black tracking-[0.15em]">Stopped / Silence</span>
                </div>
            </div>
        </div>
    );
};
