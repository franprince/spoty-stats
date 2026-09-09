import React from 'react';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    ResponsiveContainer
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


    return (
        <div style={{ width: '100%', height: '350px' }}>
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 30, right: 5, left: 5, bottom: 0 }}>
                    <XAxis
                        dataKey="hour"
                        tickFormatter={formatHour}
                        tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 10, fontWeight: 900 }}
                        axisLine={false}
                        tickLine={false}
                        interval={3}
                        padding={{ left: 10, right: 10 }}
                    />
                    <YAxis hide domain={[0, 'auto']} padding={{ top: 20 }} />
                    <Tooltip
                        cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                        contentStyle={{
                            backgroundColor: '#121214',
                            border: 'none',
                            borderRadius: '16px',
                            fontWeight: 900,
                            boxShadow: '0 10px 30px rgba(0,0,0,0.5)'
                        }}
                        labelFormatter={(label: any) => `Time: ${formatHour(label)}`}
                        formatter={(value: any) => [Number(value).toFixed(1), 'Avg. Plays']}
                    />
                    <Bar 
                        dataKey="count" 
                        fill="#1db954" 
                        radius={[6, 6, 6, 6]}
                    />
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};
