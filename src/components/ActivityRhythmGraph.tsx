import React from 'react';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Cell
} from 'recharts';

interface ActivityRhythmGraphProps {
    data: {
        hour: number;
        count: number;
    }[];
}

export const ActivityRhythmGraph: React.FC<ActivityRhythmGraphProps> = ({ data }) => {
    const formatHour = (hour: number) => {
        const ampm = hour >= 12 ? 'PM' : 'AM';
        const h = hour % 12 || 12;
        return `${h}${ampm}`;
    };

    const maxCount = Math.max(...data.map(d => d.count), 1);

    return (
        <div className="glass-card" style={{ padding: '1.25rem', flex: 1, minWidth: 'min(100%, 280px)' }}>
            <div className="flex-center gap-md" style={{ justifyContent: 'flex-start', marginBottom: '1rem' }}>
                <div className="p-1.5 rounded-lg bg-[#1db954]/10">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1db954" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 20v-6M6 20V10M18 20V4" />
                    </svg>
                </div>
                <div>
                    <h3 className="text-lg font-black leading-tight">Listening Rhythm</h3>
                    <p className="text-[10px] text-muted uppercase tracking-widest font-bold">Activity by hour</p>
                </div>
            </div>

            <div style={{ width: '100%', height: '200px' }}>
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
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
                            cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                            contentStyle={{
                                backgroundColor: '#18181b',
                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                borderRadius: '8px',
                                padding: '8px',
                                fontSize: '11px'
                            }}
                            labelFormatter={(label) => `Time: ${formatHour(label)}`}
                            itemStyle={{ color: '#1DB954', fontWeight: 'bold' }}
                        />
                        <Bar 
                            dataKey="count" 
                            name="Plays"
                            radius={[3, 3, 0, 0]}
                        >
                            {data.map((entry, index) => (
                                <Cell 
                                    key={`cell-${index}`} 
                                    fill={entry.count === 0 ? 'rgba(255,255,255,0.05)' : '#1DB954'}
                                    fillOpacity={0.5 + (entry.count / maxCount) * 0.5}
                                />
                            ))}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};
