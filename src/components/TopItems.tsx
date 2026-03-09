import React from 'react';
import { motion } from 'framer-motion';

interface TopItemsProps {
    items: any[];
    type: 'tracks' | 'artists';
    onArtistClick?: (artist: any) => void;
}

export const TopItems: React.FC<TopItemsProps> = ({ items, type, onArtistClick }) => {
    return (
        <div className="horizontal-scroll">
            {items.map((item, index) => (
                <motion.div
                    key={item.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: index * 0.05 }}
                    className={`flex-col gap-sm ${type === 'artists' ? 'interactive' : ''}`}
                    onClick={() => type === 'artists' && onArtistClick?.(item)}
                    style={{ minWidth: '140px', maxWidth: '140px', alignItems: 'center' }}
                >
                    <div style={{ position: 'relative' }}>
                        <img
                            src={type === 'tracks' ? item.album?.images?.[0]?.url : item.images?.[0]?.url}
                            alt={item.name}
                            className={`item-img ${type === 'artists' ? 'img-circle' : 'img-square'}`}
                        />
                    </div>

                    <div className="flex-col w-full text-center">
                        <p className="font-bold text-sm truncate transition-colors hover:text-[#1db954]" style={{ width: '100%' }}>
                            {item.name}
                        </p>
                        {type === 'tracks' && (
                            <p className="text-xs text-muted truncate mt-1" style={{ width: '100%' }}>
                                {item.artists?.[0]?.name}
                            </p>
                        )}
                        {type === 'artists' && (
                            <p className="text-xs text-[#1db954] font-medium truncate mt-1" style={{ width: '100%' }}>
                                {item.followers?.total?.toLocaleString() || 0} followers
                            </p>
                        )}
                    </div>
                </motion.div>
            ))}
        </div>
    );
};
