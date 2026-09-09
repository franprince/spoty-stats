import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { User, LogOut, Menu, X } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';

interface SpotifyProfile {
    display_name: string;
    product: string;
    images?: { url: string }[];
    followers?: { total: number };
}

interface UserCardProps {
    profile: SpotifyProfile | null;
    onLogout: () => void;
}

export const UserCard: React.FC<UserCardProps> = ({ profile, onLogout }) => {
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const navigate = useNavigate();
    const location = useLocation();

    const toggleMenu = () => setIsMenuOpen(!isMenuOpen);
    const closeMenu = () => setIsMenuOpen(false);

    const navLinks = [
        { id: '/dashboard', label: 'Dashboard' },
        { id: '/activity', label: 'Activity' },
        { id: '/stats', label: 'Stats' },
        { id: '/tools', label: 'Tools' },
    ];

    const isProfilePage = location.pathname === '/profile';
    const displayName = profile?.display_name || 'Spotify User';
    const profileImage = profile?.images?.[0]?.url;
    const isPremium = profile?.product === 'premium';
    const followerCount = profile?.followers?.total?.toLocaleString() || '0';

    return (
        <>
            <motion.header
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, ease: 'easeOut' }}
                className="w-full sticky top-0 z-[1000] flex items-center justify-between px-4 md:px-12 py-4 bg-[#09090b]/75 backdrop-blur-3xl border-b border-white/5 shadow-2xl h-[var(--header-height)]"
            >
                <div
                    className="flex items-center gap-4 cursor-pointer group shrink-0"
                    onClick={() => navigate('/profile')}
                >
                    {/* Avatar */}
                    <div className="relative">
                        {profileImage ? (
                            <img
                                src={profileImage}
                                alt={displayName}
                                className="w-12 h-12 rounded-full object-cover border-2 border-white/5 group-hover:border-[#1db954] transition-all duration-300"
                            />
                        ) : (
                            <div className="w-12 h-12 rounded-full bg-linear-to-br from-[#1db954] to-[#179443] text-black flex items-center justify-center text-xl font-black shadow-lg group-hover:scale-105 transition-all duration-300">
                                {displayName?.charAt(0)?.toUpperCase() || '?'}
                            </div>
                        )}
                    </div>

                    {/* User Info */}
                    <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-2">
                            <h2 className="font-black text-lg text-white group-hover:text-[#1db954] transition-colors leading-none">
                                {displayName}
                            </h2>
                            {!isProfilePage && isPremium && (
                                <span className="uppercase font-black text-[9px] tracking-widest px-1.5 py-0.5 rounded bg-[#1db954] text-black shadow-md">
                                    Premium
                                </span>
                            )}
                            {(profile as any)?.local_fallback && (
                                <span className="uppercase font-black text-[9px] tracking-widest px-1.5 py-0.5 rounded bg-[#a1a1aa] text-black shadow-md">
                                    Offline
                                </span>
                            )}
                        </div>
                        <div className="text-[#a1a1aa] font-bold flex items-center gap-1.5 text-xs">
                            <User size={12} className="opacity-70" />
                            <span>{followerCount} followers</span>
                        </div>
                    </div>
                </div>

                {/* Navigation Links (Desktop) */}
                <nav className="hidden md:flex items-center gap-8 lg:gap-12">
                    {navLinks.map((link) => (
                        <button
                            key={link.id}
                            onClick={() => navigate(link.id)}
                            className={`nav-link ${location.pathname === link.id ? 'active' : ''}`}
                        >
                            {link.label}
                        </button>
                    ))}
                </nav>

                {/* Right Side Actions */}
                <div className="flex items-center gap-4">
                    {/* Logout (Desktop) */}
                    <div className="hidden md:flex">
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                onLogout();
                            }}
                            className="btn-primary !h-10 !px-4 !text-sm flex items-center gap-2"
                        >
                            <LogOut size={16} />
                            <span>Logout</span>
                        </button>
                    </div>

                    {/* Mobile Menu Toggle */}
                    <button
                        className="md:hidden w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors"
                        onClick={toggleMenu}
                    >
                        <Menu size={24} />
                    </button>
                </div>
            </motion.header>

            {/* Mobile Menu Drawer */}
            <AnimatePresence>
                {isMenuOpen && (
                    <>
                        {/* Backdrop */}
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={closeMenu}
                            className="fixed inset-0 z-[1100] bg-black/70 backdrop-blur-xl drawer-backdrop"
                        />

                        {/* Drawer Content */}
                        <motion.div
                            initial={{ x: '100%' }}
                            animate={{ x: 0 }}
                            exit={{ x: '100%' }}
                            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                            className="fixed top-0 right-0 bottom-0 w-[85%] max-w-[320px] z-[1200] bg-linear-to-b from-[#1a1a1e] to-[#09090b] border-l border-white/10 flex flex-col shadow-2xl drawer-content"
                        >
                            <div className="flex items-center justify-between p-6 border-b border-white/5">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-full bg-[#1db954]/10 flex items-center justify-center">
                                        <User size={20} className="text-[#1db954]" />
                                    </div>
                                    <span className="font-black text-xl tracking-tighter italic">MENU</span>
                                </div>
                                <button
                                    onClick={closeMenu}
                                    className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center"
                                >
                                    <X size={20} />
                                </button>
                            </div>

                            <div className="flex flex-col gap-2 p-6 overflow-y-auto">
                                {navLinks.map((link) => (
                                    <motion.button
                                        key={link.id}
                                        whileTap={{ scale: 0.98 }}
                                        onClick={() => {
                                            navigate(link.id);
                                            closeMenu();
                                        }}
                                        className={`drawer-link ${location.pathname === link.id ? 'active' : ''}`}
                                    >
                                        <span className="font-black text-2xl uppercase tracking-widest">{link.label}</span>
                                        {location.pathname === link.id && <div className="w-2 h-2 rounded-full bg-[#1db954] shadow-[0_0_10px_#1db954]" />}
                                    </motion.button>
                                ))}

                                <div className="h-px bg-white/5 my-6" />

                                <motion.button
                                    whileTap={{ scale: 0.98 }}
                                    onClick={() => {
                                        onLogout();
                                        closeMenu();
                                    }}
                                    className="drawer-link text-red-500"
                                >
                                    <LogOut size={24} />
                                    <span className="font-black text-2xl uppercase tracking-widest">Logout</span>
                                </motion.button>
                            </div>

                            <div className="p-10 text-center mt-auto">
                                <p className="text-[#a1a1aa] text-[10px] font-black uppercase tracking-[0.4em]">
                                    Spoty Stats
                                </p>
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </>
    );
};
