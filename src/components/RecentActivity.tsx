import React from 'react';
import { motion } from 'framer-motion';

interface SpotifyImage {
    url: string;
}

interface ActivityItem {
    played_at: string;
    track: {
        id: string;
        name: string;
        album: {
            images: SpotifyImage[];
        };
        artists: { name: string }[];
    };
}

interface RecentActivityProps {
    items: ActivityItem[];
}

export const RecentActivity: React.FC<RecentActivityProps> = ({ items }) => {
    // Group items by date string into an array to preserve stable order
    const groupedItems = items.reduce((acc, item) => {
        const dateObj = new Date(item.played_at);
        const dateStr = dateObj.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

        const existingGroup = acc.find(g => g.dateLabel === dateStr);
        if (existingGroup) {
            existingGroup.dateItems.push(item);
        } else {
            acc.push({ dateLabel: dateStr, dateItems: [item] });
        }
        return acc;
    }, [] as { dateLabel: string, dateItems: ActivityItem[] }[]);

    // Helper functions for time ago formatting
    const getTimeAgo = (dateStr: string) => {
        const date = new Date(dateStr);
        const now = new Date();
        const diffMs = now.getTime() - date.getTime();

        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMins / 60);
        const diffDays = Math.floor(diffHours / 24);

        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        if (diffDays === 1) return `Yesterday`;
        return `${diffDays} days ago`;
    };

    return (
        <div className="flex flex-col gap-12">
            {groupedItems.map(({ dateLabel, dateItems }, groupIndex) => (
                <div key={dateLabel} className="flex flex-col gap-4">
                    {/* Date Section Header */}
                    <div className="sticky top-[80px] z-10 py-2 bg-[#09090b]/80 backdrop-blur-md border-b border-white/5">
                        <span className="text-xs font-black uppercase tracking-[0.3em] text-[#a1a1aa] italic">{dateLabel}</span>
                    </div>

                    {/* Minimalist Flat List */}
                    <div className="flex flex-col gap-2">
                        {dateItems.map((item, itemIndex) => (
                            <motion.div
                                key={`${item.track.id}-${item.played_at}`}
                                initial={{ opacity: 0, x: -10 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: (groupIndex * 0.05) + (itemIndex * 0.01) }}
                                className="group flex items-center justify-between p-3 rounded-2xl hover:bg-white/5 border border-transparent hover:border-white/5 transition-all duration-300 cursor-default"
                            >
                                <div className="flex items-center gap-4 min-w-0">
                                    <div className="relative shrink-0">
                                        <img
                                            src={item.track.album?.images?.[0]?.url}
                                            alt={item.track.name}
                                            className="w-12 h-12 rounded-lg object-cover shadow-lg"
                                        />
                                        <div className="absolute inset-0 ring-1 ring-inset ring-white/10 rounded-lg" />
                                    </div>
                                    <div className="flex flex-col min-w-0">
                                        <p className="font-black text-sm md:text-base truncate group-hover:text-[#1db954] transition-colors leading-tight">
                                            {item.track.name}
                                        </p>
                                        <p className="text-xs font-bold text-[#a1a1aa] truncate italic leading-tight mt-1">
                                            {item.track.artists.map(a => a.name).join(', ')}
                                        </p>
                                    </div>
                                </div>
                                <span className="shrink-0 text-[10px] font-black uppercase tracking-widest text-[#a1a1aa] opacity-40 group-hover:opacity-100 transition-opacity italic">
                                    {getTimeAgo(item.played_at)}
                                </span>
                            </motion.div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
};
