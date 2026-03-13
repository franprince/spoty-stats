import { useRef, useImperativeHandle, forwardRef } from 'react';
import { motion } from 'framer-motion';

interface SpotifyImage {
    url: string;
    height: number;
    width: number;
}

interface SpotifyArtist {
    id: string;
    name: string;
    images?: SpotifyImage[];
    followers?: { total: number };
}

interface SpotifyTrack {
    id: string;
    name: string;
    album: {
        images: SpotifyImage[];
    };
    artists: { name: string }[];
}

interface TopItemsProps {
    items: (SpotifyTrack | SpotifyArtist)[];
    type: 'tracks' | 'artists';
    onArtistClick?: (artist: SpotifyArtist) => void;
    onTrackClick?: (track: SpotifyTrack) => void;
}

export interface TopItemsHandle {
    scrollLeft: () => void;
    scrollRight: () => void;
}

export const TopItems = forwardRef<TopItemsHandle, TopItemsProps>(({ items, type, onArtistClick, onTrackClick }, ref) => {
    const scrollRef = useRef<HTMLDivElement>(null);

    useImperativeHandle(ref, () => ({
        scrollLeft: () => {
            if (scrollRef.current) {
                scrollRef.current.scrollBy({ left: -400, behavior: 'smooth' });
            }
        },
        scrollRight: () => {
            if (scrollRef.current) {
                scrollRef.current.scrollBy({ left: 400, behavior: 'smooth' });
            }
        }
    }));

    if (items.length === 0) return null;

    return (
        <div className="flex flex-col gap-2 -my-12">
            <div 
                ref={scrollRef} 
                className="flex overflow-x-auto gap-6 py-16 px-12 scroll-smooth no-scrollbar"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
                {items.map((item, index) => {
                    const isArtist = type === 'artists';
                    const artistItem = item as SpotifyArtist;
                    const trackItem = item as SpotifyTrack;
                    const imageUrl = isArtist 
                        ? artistItem.images?.[0]?.url 
                        : trackItem.album?.images?.[0]?.url;

                    return (
                        <motion.div
                            key={item.id}
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ delay: index * 0.03 }}
                            className={`flex flex-col gap-4 items-center min-w-[160px] max-w-[160px] group cursor-pointer relative group-hover:z-20`}
                            onClick={() => {
                                if (isArtist) onArtistClick?.(artistItem);
                                else onTrackClick?.(trackItem);
                            }}
                        >
                            <div className={`relative w-full aspect-square shadow-xl transition-all duration-500 group-hover:scale-105 group-hover:shadow-[0_20px_40px_rgba(29,185,84,0.4)] flex-shrink-0 ${isArtist ? 'rounded-full' : 'rounded-2xl'}`}>
                                <div className={`w-full h-full overflow-hidden ${isArtist ? 'rounded-full' : 'rounded-2xl'}`}>
                                    {imageUrl ? (
                                        <img
                                            src={imageUrl}
                                            alt={item.name}
                                            className={`w-full h-full object-cover transition-all duration-700 ${isArtist ? 'grayscale group-hover:grayscale-0' : ''}`}
                                        />
                                    ) : (
                                        <div className="w-full h-full bg-white/5 flex items-center justify-center">
                                            <span className="text-white/20 font-black text-2xl">{item.name.charAt(0)}</span>
                                        </div>
                                    )}
                                </div>
                                <div className={`absolute inset-0 ring-1 ring-inset ring-white/10 ${isArtist ? 'rounded-full' : 'rounded-2xl'} pointer-events-none`} />
                            </div>

                            <div className="flex flex-col w-full text-center gap-1">
                                <p className="font-black text-sm md:text-base truncate group-hover:text-[#1db954] transition-colors">
                                    {item.name}
                                </p>
                                {isArtist ? (
                                    artistItem.followers?.total != null && (
                                        <p className="text-[10px] font-black uppercase tracking-widest text-[#1db954] opacity-80 italic">
                                            {artistItem.followers.total.toLocaleString()} FOLLOWERS
                                        </p>
                                    )
                                ) : (
                                    <p className="text-xs font-bold text-[#a1a1aa] truncate italic">
                                        {trackItem.artists?.[0]?.name}
                                    </p>
                                )}
                            </div>
                        </motion.div>
                    );
                })}
            </div>
        </div>
    );
});

TopItems.displayName = 'TopItems';
