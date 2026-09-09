import React from 'react';
import { motion } from 'framer-motion';
import { Trophy, Award, Medal } from 'lucide-react';

interface PodiumEntry {
    track_id: string;
    track_name: string;
    artist_names: string;
    album_image: string;
    win_count: number;
    total_plays: number;
}

interface WeeklyPodiumProps {
    entries: PodiumEntry[];
}

export const WeeklyPodium: React.FC<WeeklyPodiumProps> = ({ entries }) => {
    if (entries.length === 0) return null;

    const topThree = entries.slice(0, 3);
    const others = entries.slice(3, 6);

    // Order for visual display: [Silver, Gold, Bronze]
    const displayTopThree = [];
    if (topThree[1]) displayTopThree.push({ ...topThree[1], rank: 2, color: 'text-zinc-400', bg: 'bg-zinc-400/10', border: 'border-zinc-400/20' });
    if (topThree[0]) displayTopThree.push({ ...topThree[0], rank: 1, color: 'text-yellow-400', bg: 'bg-yellow-400/10', border: 'border-yellow-400/30' });
    if (topThree[2]) displayTopThree.push({ ...topThree[2], rank: 3, color: 'text-amber-700', bg: 'bg-amber-700/10', border: 'border-amber-700/20' });

    return (
        <div className="flex flex-col gap-12 w-full">
            <div className="flex items-end justify-center gap-4 md:gap-8 min-h-[400px]">
                {displayTopThree.map((entry) => (
                    <motion.div
                        key={entry.track_id}
                        initial={{ opacity: 0, y: 50 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: entry.rank * 0.2, duration: 0.8, ease: "circOut" }}
                        className={`flex flex-col items-center gap-4 w-1/3 max-w-[200px]`}
                    >
                        <div className="relative group">
                            <motion.div
                                animate={{ scale: entry.rank === 1 ? [1, 1.05, 1] : 1 }}
                                transition={{ repeat: Infinity, duration: 4 }}
                                className="relative z-10"
                            >
                                <img 
                                    src={entry.album_image} 
                                    className={`w-24 h-24 md:w-40 md:h-40 rounded-2xl object-cover shadow-2xl border-2 ${entry.rank === 1 ? 'border-yellow-400/50' : 'border-white/10'}`} 
                                    alt={entry.track_name} 
                                />
                                <div className={`absolute -top-3 -right-3 ${entry.bg} backdrop-blur-md p-2 rounded-full border ${entry.border} shadow-lg z-20`}>
                                    {entry.rank === 1 ? <Trophy size={20} className={entry.color} /> : 
                                     entry.rank === 2 ? <Medal size={20} className={entry.color} /> : 
                                     <Award size={20} className={entry.color} />}
                                </div>
                            </motion.div>
                            <div className="absolute inset-0 bg-white/0 group-hover:bg-white/10 rounded-2xl transition-colors cursor-help" />
                        </div>

                        <div className="flex flex-col items-center text-center gap-1 w-full px-2">
                            <span className="text-sm md:text-lg font-black truncate w-full">{entry.track_name}</span>
                            <span className="text-[10px] md:text-xs font-bold text-white/40 truncate w-full uppercase tracking-widest">{entry.artist_names}</span>
                        </div>

                        <div className={`w-full ${entry.bg} ${entry.border} border-t border-x rounded-t-2xl flex flex-col items-center justify-center gap-1 py-4 md:py-8 shadow-2xl`}
                             style={{ height: entry.rank === 1 ? '160px' : entry.rank === 2 ? '120px' : '90px' }}>
                            <span className={`text-2xl md:text-3xl font-black ${entry.color}`}>{entry.win_count}</span>
                            <span className="text-[8px] md:text-[10px] font-black uppercase tracking-[0.2em] opacity-40">Weekly Wins</span>
                            <div className="flex flex-col items-center mt-2 border-t border-white/5 pt-2 w-1/2">
                                <span className="text-sm md:text-lg font-black opacity-80">{entry.total_plays}</span>
                                <span className="text-[6px] md:text-[8px] font-bold uppercase tracking-wider opacity-30">Total Plays</span>
                            </div>
                        </div>
                    </motion.div>
                ))}
            </div>

            {others.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {others.map((entry, i) => (
                        <motion.div 
                            key={entry.track_id}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 1 + i * 0.1 }}
                            className="glass-card flex items-center gap-4 p-4 rounded-2xl hover:bg-white/5 transition-colors group"
                        >
                            <span className="text-lg font-black italic opacity-20 w-6">#{i + 4}</span>
                            <img src={entry.album_image} className="w-12 h-12 rounded-lg object-cover" alt="" />
                            <div className="flex flex-col min-w-0 flex-1">
                                <span className="text-xs font-black truncate group-hover:text-[#1db954] transition-colors">{entry.track_name}</span>
                                <span className="text-[10px] font-bold text-white/40 truncate">{entry.artist_names}</span>
                            </div>
                            <div className="flex flex-col items-end min-w-[60px]">
                                <div className="flex items-center gap-1">
                                    <span className="text-sm font-black text-[#1db954]">{entry.win_count}</span>
                                    <span className="text-[8px] font-bold opacity-30 uppercase">Wins</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <span className="text-[10px] font-black opacity-60">{entry.total_plays}</span>
                                    <span className="text-[7px] font-bold opacity-20 uppercase">Plays</span>
                                </div>
                            </div>
                        </motion.div>
                    ))}
                </div>
            )}
        </div>
    );
};
