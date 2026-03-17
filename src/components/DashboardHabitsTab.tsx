import React from 'react';
import { BarChart, Bar, XAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { 
    FastForward, Sun, Moon, Sunset, CloudRain, Flame, Focus, Users, 
    Music, Clock, Zap, Repeat, Disc, Activity, EyeOff, Snowflake, Leaf, Umbrella 
} from 'lucide-react';

const formatDuration = (ms: number) => {
    const hours = Math.floor(ms / 3600000);
    const minutes = Math.floor((ms % 3600000) / 60000);
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
};

const formatDayName = (dayOfWeek: number) => {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[dayOfWeek] || 'Unknown';
};

const formatHour = (hour: number) => {
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const num = hour % 12 || 12;
    return `${num} ${ampm}`;
};

export const DashboardHabitsTab: React.FC<{ stats: any, lastCalculated: string }> = ({ stats, lastCalculated }) => {
    if (!stats) return <div className="text-white opacity-50 p-10 text-center">Loading advanced stats...</div>;

    return (
        <div className="flex flex-col gap-16 min-h-screen">
            {/* Header with Refresh */}
            <div className="flex flex-col md:flex-row justify-between items-end gap-6 bg-white/5 p-8 rounded-3xl border border-white/10">
                <div className="flex flex-col gap-2">
                    <h2 className="text-4xl font-black uppercase tracking-tighter italic flex items-center gap-4">
                        <Focus className="text-[#1db954]" size={36} /> Behavioral Analytics
                    </h2>
                    <p className="text-[#a1a1aa] font-bold">10 new dimensions of your listening habits.</p>
                </div>
                <div className="flex flex-col items-end gap-3">
                    <span className="text-xs font-black uppercase tracking-widest text-[#a1a1aa]">
                        Last Update: {new Date(lastCalculated).toLocaleString()}
                    </span>
                </div>
            </div>

            {/* Quick Metrics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {/* 1. Skip Ratio */}
                <div className="glass-card flex flex-col justify-between p-8 group transition-all duration-500 hover:ring-2 hover:ring-[#1db954]/50">
                    <div className="flex justify-between items-start mb-4">
                        <div className="p-4 rounded-2xl bg-white/10 text-white group-hover:bg-[#1db954] group-hover:text-black transition-all">
                            <FastForward size={24} />
                        </div>
                        <span className="text-3xl font-black bg-clip-text text-transparent bg-linear-to-r from-red-500 to-orange-500">
                            {((stats.skip_ratio?.ratio || 0) * 100).toFixed(1)}%
                        </span>
                    </div>
                    <span className="text-sm font-black uppercase tracking-widest text-[#a1a1aa]">Skip Ratio</span>
                    <p className="text-xs font-bold text-white/50 mt-2 italic">Played &lt; 30s. Total: {stats.skip_ratio?.skips}</p>
                </div>

                {/* 2. Current Streak */}
                <div className="glass-card flex flex-col justify-between p-8 group transition-all duration-500 hover:ring-2 hover:ring-[#1db954]/50">
                    <div className="flex justify-between items-start mb-4">
                        <div className="p-4 rounded-2xl bg-white/10 text-white group-hover:bg-[#f59e0b] group-hover:text-black transition-all">
                            <Flame size={24} />
                        </div>
                        <span className="text-3xl font-black text-[#f59e0b]">
                            {stats.streaks?.current} Days
                        </span>
                    </div>
                    <span className="text-sm font-black uppercase tracking-widest text-[#a1a1aa]">Current Streak</span>
                    <p className="text-xs font-bold text-white/50 mt-2 italic">Longest record: {stats.streaks?.longest} days</p>
                </div>

                {/* 3. Album Purist vs Playlist Surfer */}
                <div className="glass-card flex flex-col justify-between p-8 group transition-all duration-500 hover:ring-2 hover:ring-[#1db954]/50">
                    <div className="flex justify-between items-start mb-4">
                        <div className="p-4 rounded-2xl bg-white/10 text-white group-hover:bg-pink-500 group-hover:text-black transition-all">
                            <Disc size={24} />
                        </div>
                        <span className="text-3xl font-black text-pink-500">
                            {((stats.album_purist?.purist_ratio || 0) * 100).toFixed(0)}%
                        </span>
                    </div>
                    <span className="text-sm font-black uppercase tracking-widest text-[#a1a1aa]">Album Purist</span>
                    <p className="text-xs font-bold text-white/50 mt-2 italic">Sequential album plays.</p>
                </div>

                {/* 4. Obscurity Score */}
                <div className="glass-card flex flex-col justify-between p-8 group transition-all duration-500 hover:ring-2 hover:ring-[#1db954]/50">
                    <div className="flex justify-between items-start mb-4">
                        <div className="p-4 rounded-2xl bg-white/10 text-white group-hover:bg-teal-500 group-hover:text-black transition-all">
                            <EyeOff size={24} />
                        </div>
                        <span className="text-3xl font-black text-teal-400">
                            {((stats.obscurity?.obscurity_ratio || 0) * 100).toFixed(1)}%
                        </span>
                    </div>
                    <span className="text-sm font-black uppercase tracking-widest text-[#a1a1aa]">Obscurity Score</span>
                    <p className="text-xs font-bold text-white/50 mt-2 italic">Underground tracks.</p>
                </div>

                {/* 5. Loyalty vs Exploration */}
                <div className="glass-card flex flex-col justify-between p-8 group transition-all duration-500 hover:ring-2 hover:ring-[#1db954]/50 col-span-1 sm:col-span-2">
                    <div className="flex justify-between items-center mb-4">
                        <div className="p-4 rounded-2xl bg-white/10 text-white group-hover:bg-blue-500 group-hover:text-black transition-all">
                            <Users size={24} />
                        </div>
                        <span className="text-sm font-black uppercase tracking-widest text-[#a1a1aa]">Loyalty vs Exploration Time</span>
                    </div>
                    <div className="flex items-center gap-4 w-full mt-2">
                        <div className="flex flex-col flex-1 pl-2">
                            <span className="text-xl font-black text-blue-400">{((stats.loyalty?.top_5_percentage || 0) * 100).toFixed(1)}%</span>
                            <span className="text-[10px] font-black uppercase text-white/40">Top 5 Artists</span>
                        </div>
                        <div className="h-4 flex-[2] bg-white/10 rounded-full overflow-hidden flex">
                            <div className="h-full bg-blue-500" style={{ width: `${(stats.loyalty?.top_5_percentage || 0) * 100}%` }} />
                            <div className="h-full bg-purple-500 flex-1" />
                        </div>
                        <div className="flex flex-col flex-1 items-end pr-2">
                            <span className="text-xl font-black text-purple-400">{((1 - (stats.loyalty?.top_5_percentage || 0)) * 100).toFixed(1)}%</span>
                            <span className="text-[10px] font-black uppercase text-white/40">Everyone Else</span>
                        </div>
                    </div>
                </div>

                {/* 6. Binge Sessions */}
                <div className="glass-card flex flex-col justify-between p-8 group transition-all duration-500 hover:ring-2 hover:ring-[#1db954]/50 col-span-1 sm:col-span-2">
                    <div className="flex justify-between items-center mb-4">
                        <div className="p-4 rounded-2xl bg-white/10 text-white group-hover:bg-purple-500 group-hover:text-black transition-all">
                            <Zap size={24} />
                        </div>
                        <span className="text-sm font-black uppercase tracking-widest text-[#a1a1aa]">Longest Binge Session</span>
                    </div>
                    <div className="flex items-center justify-center gap-10 mt-2">
                        <div className="flex flex-col items-center">
                            <span className="text-4xl font-black text-purple-400">
                                {formatDuration(stats.binge_sessions?.total_duration_ms || 0)}
                            </span>
                            <span className="text-[10px] font-black uppercase tracking-widest text-[#a1a1aa] mt-1">Non-stop listening</span>
                        </div>
                        <div className="h-12 w-px bg-white/10" />
                        <div className="flex flex-col items-center">
                            <span className="text-4xl font-black text-white">{stats.binge_sessions?.tracks_played || 0}</span>
                            <span className="text-[10px] font-black uppercase tracking-widest text-[#a1a1aa] mt-1">Tracks</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* 3. Time of Day Vibe & 8. Weekend Persona */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Time of Day */}
                <div className="glass-card p-8 flex flex-col gap-6">
                    <div className="flex flex-col gap-1">
                        <h3 className="text-xl font-black uppercase tracking-widest">Time-of-Day Vibe</h3>
                        <p className="text-[#a1a1aa] font-bold italic text-sm">Top artist per timezone</p>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        {[
                            { label: 'Morning', icon: <Sun size={20} className="text-yellow-400" />, data: stats.time_of_day_vibe?.Morning },
                            { label: 'Afternoon', icon: <CloudRain size={20} className="text-orange-400" />, data: stats.time_of_day_vibe?.Afternoon },
                            { label: 'Evening', icon: <Sunset size={20} className="text-red-400" />, data: stats.time_of_day_vibe?.Evening },
                            { label: 'Night', icon: <Moon size={20} className="text-blue-400" />, data: stats.time_of_day_vibe?.Night },
                        ].map(v => (
                            <div key={v.label} className="bg-white/5 p-4 rounded-2xl border border-white/5 hover:bg-white/10 transition-colors">
                                <div className="flex items-center gap-2 mb-2">
                                    {v.icon} <span className="text-xs font-black uppercase tracking-widest opacity-60">{v.label}</span>
                                </div>
                                <div className="text-lg font-black truncate">{v.data?.artist || '-'}</div>
                                <div className="text-[10px] text-[#1db954] font-black">{v.data?.count || 0} plays</div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Seasonal Soundtracks */}
                <div className="glass-card p-8 flex flex-col gap-6">
                    <div className="flex flex-col gap-1">
                        <h3 className="text-xl font-black uppercase tracking-widest flex items-center gap-2">
                            Seasonal Soundtracks <CloudRain className="text-blue-400" size={20}/>
                        </h3>
                        <p className="text-[#a1a1aa] font-bold italic text-sm">Artists defining your year</p>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        {[
                            { label: 'Winter', icon: <Snowflake size={20} className="text-blue-300" />, data: stats.seasonal?.Winter },
                            { label: 'Spring', icon: <Leaf size={20} className="text-green-400" />, data: stats.seasonal?.Spring },
                            { label: 'Summer', icon: <Sun size={20} className="text-yellow-400" />, data: stats.seasonal?.Summer },
                            { label: 'Autumn', icon: <Umbrella size={20} className="text-orange-500" />, data: stats.seasonal?.Autumn },
                        ].map(v => (
                            <div key={v.label} className="bg-white/5 p-4 rounded-2xl border border-white/5 hover:bg-white/10 transition-colors">
                                <div className="flex items-center gap-2 mb-2">
                                    {v.icon} <span className="text-xs font-black uppercase tracking-widest opacity-60">{v.label}</span>
                                </div>
                                <div className="text-lg font-black truncate">{v.data?.artist || '-'}</div>
                                <div className="text-[10px] text-[#1db954] font-black">{v.data?.count || 0} plays</div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Peak Activity & Genre Hopping */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Peak Activity */}
                <div className="glass-card p-8 flex flex-col justify-between group hover:ring-2 hover:ring-[#1db954]/50 transition-all">
                    <div className="flex flex-col gap-1 mb-6">
                        <h3 className="text-xl font-black uppercase tracking-widest flex items-center gap-2">
                            Peak Activity <Clock className="text-[#1db954]" size={20}/>
                        </h3>
                        <p className="text-[#a1a1aa] font-bold italic text-sm">When you historically listen the most</p>
                    </div>
                    <div className="flex flex-col items-center justify-center p-6 bg-white/5 rounded-3xl border border-white/5 h-full">
                        <span className="text-5xl font-black text-transparent bg-clip-text bg-linear-to-r from-[#1db954] to-teal-400">
                            {formatDayName(stats.peak_activity?.day_of_week || 0)}
                        </span>
                        <span className="text-3xl font-black text-white mt-2">
                            at {formatHour(stats.peak_activity?.hour_of_day || 0)}
                        </span>
                        <span className="text-sm text-[#a1a1aa] font-bold mt-4 italic">
                            Highest volume with {stats.peak_activity?.play_count || 0} recorded plays
                        </span>
                    </div>
                </div>

                {/* Genre Hopping */}
                <div className="glass-card p-8 flex flex-col justify-between group hover:ring-2 hover:ring-[#1db954]/50 transition-all">
                    <div className="flex flex-col gap-1 mb-6">
                        <h3 className="text-xl font-black uppercase tracking-widest flex items-center gap-2">
                            Genre Hopping <Activity className="text-red-400" size={20}/>
                        </h3>
                        <p className="text-[#a1a1aa] font-bold italic text-sm">Distinct genres cycled per hour</p>
                    </div>
                    <div className="flex flex-col items-center justify-center p-6 bg-white/5 rounded-3xl border border-white/5 h-full relative overflow-hidden">
                        <div className="absolute opacity-10 blur-xl inset-0 bg-linear-to-tr from-red-500 to-purple-500 rounded-3xl" />
                        <span className="text-7xl font-black text-white relative z-10">
                            {(stats.genre_hopping || 0).toFixed(1)}
                        </span>
                        <span className="text-[12px] uppercase font-black tracking-widest text-red-200 mt-4 relative z-10">
                            Genres / Hour
                        </span>
                    </div>
                </div>
            </div>

            {/* 6. New Discoveries */}
            <div className="glass-card p-8 flex flex-col gap-8">
                <div className="flex flex-col gap-1">
                    <h3 className="text-xl font-black uppercase tracking-widest">New Discoveries Over Time</h3>
                    <p className="text-[#a1a1aa] font-bold italic text-sm">Number of brand new artists played per month</p>
                </div>
                <div className="h-[300px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={stats.new_discoveries || []}>
                            <XAxis dataKey="month" tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 12, fontWeight: 900 }} axisLine={false} tickLine={false} />
                            <Tooltip
                                contentStyle={{ background: '#121214', border: 'none', borderRadius: '16px', fontWeight: 900 }}
                                cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                            />
                            <Bar dataKey="discoveries" fill="#1db954" radius={[4, 4, 4, 4]} />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>

            {/* Bottom Row - 3 Columns */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-stretch">
                
                {/* Forgotten Favorites */}
                <div className="glass-card p-8 flex flex-col gap-6 h-full">
                    <div className="flex flex-col gap-1">
                        <h3 className="text-xl font-black uppercase tracking-widest text-orange-400 border-b border-orange-400/20 pb-2">
                            Forgotten Favorites
                        </h3>
                        <p className="text-[#a1a1aa] font-bold italic text-sm">100+ plays, untouched for a year+</p>
                    </div>
                    <div className="flex flex-col gap-4">
                        {(stats.forgotten_favorites || []).slice(0, 6).map((t: any, i: number) => (
                            <div key={i} className="flex flex-col gap-2 bg-white/5 p-4 rounded-2xl hover:bg-white/10 transition border border-white/5">
                                <div className="flex items-center gap-4">
                                    {t.album_image ? <img src={t.album_image} className="w-12 h-12 rounded-xl object-cover shadow-lg" alt="" /> : <div className="w-12 h-12 bg-white/10 rounded-xl shadow-inner" />}
                                    <div className="flex flex-col flex-1 overflow-hidden">
                                        <span className="font-black text-md truncate">{t.track_name}</span>
                                        <span className="text-xs text-[#a1a1aa] truncate uppercase tracking-widest">{t.artist_names}</span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 mt-1 opacity-60">
                                    <Clock size={12} />
                                    <span className="text-xs font-bold text-[#1db954]">{t.play_count} Past Plays</span>
                                </div>
                            </div>
                        ))}
                        {(!stats.forgotten_favorites || stats.forgotten_favorites.length === 0) && (
                            <div className="p-8 text-center text-white/40 italic font-bold">No forgotten tracks found!</div>
                        )}
                    </div>
                </div>

                {/* Repeat Offender */}
                <div className="glass-card p-8 flex flex-col gap-6 h-full">
                    <div className="flex flex-col gap-1">
                        <h3 className="text-xl font-black uppercase tracking-widest text-[#f59e0b] flex items-center gap-2 border-b border-[#f59e0b]/20 pb-2">
                           Repeat Offenders <Repeat size={20}/>
                        </h3>
                        <p className="text-[#a1a1aa] font-bold italic text-sm">Tracks obsessively played in a 24h period</p>
                    </div>
                    <div className="flex flex-col gap-4">
                        {(stats.repeat_offender || []).slice(0, 8).map((t: any, i: number) => (
                            <div key={i} className="flex items-center gap-4 bg-white/5 p-3 rounded-2xl hover:bg-white/10 transition">
                                {t.album_image ? <img src={t.album_image} className="w-12 h-12 rounded-xl object-cover" alt="" /> : <div className="w-12 h-12 bg-white/10 rounded-xl" />}
                                <div className="flex flex-col flex-1 overflow-hidden">
                                    <span className="font-black text-md truncate">{t.track_name}</span>
                                    <span className="text-xs text-[#a1a1aa] truncate uppercase tracking-widest">{t.artist_names}</span>
                                </div>
                                <div className="text-right flex flex-col items-end pr-2">
                                    <span className="text-[#f59e0b] font-black">{t.daily_plays}</span>
                                    <span className="text-[9px] uppercase opacity-40">Plays/Day</span>
                                </div>
                            </div>
                        ))}
                        {(!stats.repeat_offender || stats.repeat_offender.length === 0) && (
                            <div className="p-8 text-center text-white/40 italic font-bold">No obsessions found!</div>
                        )}
                    </div>
                </div>

                {/* One Hit Wonders */}
                <div className="glass-card p-8 flex flex-col gap-6 h-full">
                    <div className="flex flex-col gap-1">
                        <h3 className="text-xl font-black uppercase tracking-widest text-[#00D1FF]">One-Hit Wonders</h3>
                        <p className="text-[#a1a1aa] font-bold italic text-sm">Artists where you ONLY loop one specific song</p>
                    </div>
                    <div className="flex flex-col gap-4">
                        {(stats.one_hit_wonders || []).slice(0, 8).map((a: any, i: number) => (
                            <div key={i} className="flex items-center gap-4 bg-white/5 p-3 rounded-2xl hover:bg-white/10 transition">
                                <div className="w-12 h-12 bg-[#00D1FF]/20 rounded-xl flex items-center justify-center text-[#00D1FF]">
                                    <Music size={20} />
                                </div>
                                <div className="flex flex-col flex-1 overflow-hidden">
                                    <span className="font-black text-md truncate">{a.artist_names}</span>
                                    <span className="text-xs text-[#a1a1aa] truncate italic">Song: {a.track_name}</span>
                                </div>
                                <div className="text-right flex flex-col items-end pr-2">
                                    <span className="text-[#1db954] font-black">{a.play_count}</span>
                                    <span className="text-[9px] uppercase opacity-40">Plays</span>
                                </div>
                            </div>
                        ))}
                         {(!stats.one_hit_wonders || stats.one_hit_wonders.length === 0) && (
                            <div className="p-8 text-center text-white/40 italic font-bold">No one-hit wonders found!</div>
                        )}
                    </div>
                </div>
            </div>

        </div>
    );
};
