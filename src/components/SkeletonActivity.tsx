import React from 'react';

export const SkeletonActivityItem: React.FC = () => {
    return (
        <div className="flex items-center justify-between p-3 rounded-2xl border border-white/5 bg-white/[0.02] animate-pulse">
            <div className="flex items-center gap-4 min-w-0">
                <div className="w-12 h-12 rounded-lg bg-white/10 shrink-0" />
                <div className="flex flex-col gap-2 min-w-0">
                    <div className="h-4 w-32 md:w-48 bg-white/10 rounded" />
                    <div className="h-3 w-20 md:w-32 bg-white/5 rounded" />
                </div>
            </div>
            <div className="h-3 w-12 bg-white/5 rounded shrink-0" />
        </div>
    );
};

export const SkeletonActivity: React.FC<{ count?: number }> = ({ count = 5 }) => {
    return (
        <div className="flex flex-col gap-2 opacity-40">
            {Array.from({ length: count }).map((_, i) => (
                <SkeletonActivityItem key={i} />
            ))}
        </div>
    );
};
