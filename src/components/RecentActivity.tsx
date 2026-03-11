import React from 'react';
import { motion } from 'framer-motion';

interface RecentActivityProps {
    items: any[];
}

export const RecentActivity: React.FC<RecentActivityProps> = ({ items }) => {
    // Group items by date string natively
    const groupedItems = items.reduce((acc, item) => {
        const dateObj = new Date(item.played_at);
        const dateStr = dateObj.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

        if (!acc[dateStr]) acc[dateStr] = [];
        acc[dateStr].push(item);
        return acc;
    }, {} as Record<string, typeof items>);

    // Helper functions for time ago formatting
    const getTimeAgo = (dateStr: string) => {
        const date = new Date(dateStr);
        const now = new Date();
        const diffMs = now.getTime() - date.getTime();

        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMins / 60);
        const diffDays = Math.floor(diffHours / 24);

        if (diffMins < 60) return `${diffMins} mins ago`;
        if (diffHours < 24) return `${diffHours} hours ago`;
        if (diffDays === 1) return `1 day ago`;
        return `${diffDays} days ago`;
    };

    return (
        <div className="flex-col gap-xl">
            {Object.entries(groupedItems).map(([dateLabel, dateItems], groupIndex) => (
                <div key={dateLabel} className="flex-col gap-sm">
                    {/* Date Section Header */}
                    <div id={`date-${dateLabel.replace(/\s+/g, '-')}`} className="flex-between sticky-date-header">
                        <span className="text-sm font-bold text-muted">{dateLabel}</span>
                    </div>

                    {/* Minimalist Flat List */}
                    <div className="flex-col gap-xs">
                        {(dateItems as typeof items).map((item, itemIndex) => (
                            <motion.div
                                key={`${item.track.id}-${item.played_at}`}
                                initial={{ opacity: 0, x: -5 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: (groupIndex * 0.1) + (itemIndex * 0.02) }}
                                className="flex-between group interactive hover:bg-white/5 transition-colors border border-transparent hover:border-white/5"
                                style={{ padding: '0.85rem 0.75rem', borderRadius: '12px' }}
                            >
                                <div className="flex-center gap-md">
                                    <img
                                        src={item.track.album?.images?.[0]?.url}
                                        alt={item.track.name}
                                        style={{ width: '48px', height: '48px', borderRadius: '4px', objectFit: 'cover' }}
                                    />
                                    <div className="flex-col">
                                        <p className="font-bold text-sm truncate transition-colors hover:text-[#1db954]">
                                            {item.track.name}
                                        </p>
                                        <p className="text-xs text-muted truncate mt-0.5">
                                            {item.track.artists.map((a: any) => a.name).join(', ')}
                                        </p>
                                    </div>
                                </div>
                                <span className="text-xs font-semibold text-muted opacity-60 group-hover:opacity-100 transition-opacity">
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
