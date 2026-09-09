import React from 'react';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    ResponsiveContainer,
    Cell
} from 'recharts';

interface WeeklyData {
    week: string;
    track_id: string;
    track_name: string;
    artist_names: string;
    album_image: string;
    play_count: number;
}

interface WeeklyTopTrackChartProps {
    data: WeeklyData[];
}

export const WeeklyTopTrackChart: React.FC<WeeklyTopTrackChartProps> = ({ data }) => {
    const CustomTooltip = ({ active, payload }: any) => {
        if (active && payload && payload.length) {
            const item = payload[0].payload as WeeklyData;
            return (
                <div className="bg-[#121214] border border-white/10 p-4 rounded-2xl shadow-2xl backdrop-blur-xl flex items-center gap-4">
                    <img src={item.album_image} className="w-16 h-16 rounded-xl object-cover shadow-lg" alt="" />
                    <div className="flex flex-col gap-1">
                        <p className="text-[10px] font-black uppercase tracking-widest text-[#1db954]">{item.week}</p>
                        <p className="text-sm font-black text-white leading-tight">{item.track_name}</p>
                        <p className="text-[11px] font-bold text-white/40">{item.artist_names}</p>
                        <div className="flex items-center gap-2 mt-1">
                            <span className="bg-[#1db954] text-black text-[9px] font-black px-2 py-0.5 rounded-full">
                                {item.play_count} PLAYS
                            </span>
                        </div>
                    </div>
                </div>
            );
        }
        return null;
    };

    return (
        <div className="w-full h-full">
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 20, right: 0, left: -25, bottom: 0 }}>
                    <XAxis 
                        dataKey="week" 
                        stroke="rgba(255,255,255,0.2)" 
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                        interval="preserveStartEnd"
                        minTickGap={60}
                        tickFormatter={(val) => val.split('-W')[1] ? `W${val.split('-W')[1]}` : val}
                    />
                    <YAxis 
                        stroke="rgba(255,255,255,0.2)" 
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                    />
                    <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
                    <Bar dataKey="play_count" radius={[6, 6, 6, 6]}>
                        {data.map((_, index) => (
                            <Cell 
                                key={`cell-${index}`} 
                                fill={index % 2 === 0 ? '#1db954' : '#1ed760'} 
                                fillOpacity={0.8}
                            />
                        ))}
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};
