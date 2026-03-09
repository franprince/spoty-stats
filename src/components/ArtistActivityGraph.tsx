import React from 'react';
import {
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    AreaChart,
    Area,
    Line
} from 'recharts';

interface ArtistActivityGraphProps {
    data: {
        range: string;
        rank: number;
        popularity: number;
    }[];
}

export const ArtistActivityGraph: React.FC<ArtistActivityGraphProps> = ({ data }) => {
    // Invert rank for visualization (so #1 is top)
    const maxRank = Math.max(...data.map(d => d.rank), 50);
    const chartData = data.map(d => ({
        ...d,
        displayRank: maxRank - d.rank + 1
    }));

    return (
        <div style={{ width: '100%', height: '250px', marginTop: '0.5rem', minWidth: 0 }}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                        <linearGradient id="colorPop" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#1DB954" stopOpacity={0.4} />
                            <stop offset="95%" stopColor="#1DB954" stopOpacity={0} />
                        </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis
                        dataKey="range"
                        stroke="#71717a"
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                        dy={10}
                    />
                    <YAxis hide domain={[0, 105]} />
                    <Tooltip
                        cursor={{ stroke: '#1DB954', strokeWidth: 1 }}
                        contentStyle={{
                            backgroundColor: '#18181b',
                            border: '1px solid rgba(255, 255, 255, 0.1)',
                            borderRadius: '12px',
                            backdropFilter: 'blur(10px)',
                            padding: '12px',
                            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)'
                        }}
                        itemStyle={{ color: '#1DB954', fontWeight: 'bold' }}
                    />
                    <Area
                        type="monotone"
                        dataKey="popularity"
                        stroke="#1DB954"
                        fillOpacity={1}
                        fill="url(#colorPop)"
                        strokeWidth={3}
                        name="Global Pop"
                        animationDuration={1500}
                    />
                    <Line
                        type="monotone"
                        dataKey="displayRank"
                        stroke="#ffffff"
                        strokeWidth={4}
                        dot={{ r: 6, fill: '#1DB954', stroke: '#fff', strokeWidth: 2 }}
                        activeDot={{ r: 8, stroke: '#1DB954', strokeWidth: 2, fill: '#fff' }}
                        name="Your Rank"
                        animationDuration={2000}
                    />
                </AreaChart>
            </ResponsiveContainer>
        </div>
    );
};
