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

interface TrackInfo {
    id: string;
    name: string;
    image: string;
}

interface TopTrackRaceChartProps {
    data: any[];
    tracks: TrackInfo[];
}

export const TopTrackRaceChart: React.FC<TopTrackRaceChartProps> = ({ data, tracks }) => {
    // Generate colors for tracks
    const getColor = (index: number) => {
        const colors = [
            '#1db954', // Spotify Green
            '#1ed760',
            '#FF4B2B', // Orange/Red
            '#6a11cb', // Purple
            '#2575fc', // Blue
            '#f59e0b', // Amber
            '#ec4899', // Pink
            '#8b5cf6', // Indigo
        ];
        return colors[index % colors.length];
    };

    const CustomTooltip = ({ active, payload, label }: any) => {
        if (active && payload && payload.length) {
            // Sort payload by value DESC
            const sorted = [...payload].sort((a, b) => b.value - a.value);
            
            return (
                <div className="bg-[#121214] border border-white/10 p-4 rounded-2xl shadow-2xl backdrop-blur-xl">
                    <p className="text-[10px] font-black uppercase tracking-widest text-[#a1a1aa] mb-3">{label}</p>
                    <div className="flex flex-col gap-3">
                        {sorted.slice(0, 5).map((entry, index) => {
                            const track = tracks.find(t => t.id === entry.dataKey);
                            return (
                                <div key={entry.dataKey} className="flex items-center gap-3">
                                    <div className="relative">
                                        <img src={track?.image} className="w-8 h-8 rounded-lg object-cover" alt="" />
                                        <div className="absolute -top-1 -left-1 bg-black/80 text-[8px] font-black px-1 rounded-sm border border-white/10">
                                            #{index + 1}
                                        </div>
                                    </div>
                                    <div className="flex flex-col min-w-0">
                                        <span className="text-[11px] font-black truncate w-32" style={{ color: entry.color }}>
                                            {track?.name}
                                        </span>
                                        <span className="text-[9px] font-bold text-white/40">
                                            {entry.value} plays
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            );
        }
        return null;
    };

    return (
        <div className="w-full h-full flex flex-col gap-4">
            <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 20, right: 30, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis 
                        dataKey="day" 
                        stroke="rgba(255,255,255,0.3)" 
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                        interval="preserveStartEnd"
                        minTickGap={50}
                    />
                    <YAxis 
                        stroke="rgba(255,255,255,0.3)" 
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    {tracks.map((track, index) => (
                        <Line
                            key={track.id}
                            type="monotone"
                            dataKey={track.id}
                            name={track.name}
                            stroke={getColor(index)}
                            strokeWidth={index === 0 ? 3 : 2}
                            dot={false}
                            activeDot={{ r: 4, strokeWidth: 0 }}
                            animationDuration={2000}
                        />
                    ))}
                </LineChart>
            </ResponsiveContainer>
        </div>
    );
};
