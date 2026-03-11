import React from 'react';
import {
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer
} from 'recharts';

interface ActivityStopsGraphProps {
    data: {
        hour: number;
        count: number;
    }[];
}

export const ActivityStopsGraph: React.FC<ActivityStopsGraphProps> = ({ data }) => {
    const formatHour = (hour: number) => {
        const ampm = hour >= 12 ? 'PM' : 'AM';
        const h = hour % 12 || 12;
        return `${h}${ampm}`;
    };

    return (
        <div className="glass-card" style={{ padding: '1.5rem', flex: 1, minWidth: '300px' }}>
            <div className="flex-center gap-md" style={{ justifyContent: 'flex-start', marginBottom: '1rem' }}>
                <div className="p-1.5 rounded-lg bg-[#f97316]/10">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10 9l-6 6 6 6" />
                        <rect x="14" y="4" width="4" height="16" rx="1" />
                    </svg>
                </div>
                <div>
                    <h3 className="text-lg font-black leading-tight">Session Ends</h3>
                    <p className="text-[10px] text-muted uppercase tracking-widest font-bold">Stops (&gt;7m gap) by hour</p>
                </div>
            </div>

            <div style={{ width: '100%', height: '200px' }}>
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                        <XAxis
                            dataKey="hour"
                            tickFormatter={formatHour}
                            stroke="#71717a"
                            fontSize={9}
                            tickLine={false}
                            axisLine={false}
                            interval={3}
                        />
                        <YAxis 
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
                            labelFormatter={(label) => `Time: ${formatHour(label)}`}
                            itemStyle={{ color: '#f97316', fontWeight: 'bold' }}
                        />
                        <Line
                            type="monotone"
                            dataKey="count"
                            name="Stops"
                            stroke="#f97316"
                            strokeWidth={3}
                            dot={{ r: 3, fill: '#f97316', strokeOpacity: 0 }}
                            activeDot={{ r: 5, fill: '#f97316' }}
                            animationDuration={1500}
                        />
                    </LineChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};
