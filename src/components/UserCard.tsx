import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { User, LogOut, Menu, X } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';

interface UserCardProps {
    profile: any;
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
        { id: '/tools', label: 'Tools' },
    ];

    if (!profile) return null;

    const isProfilePage = location.pathname === '/profile';

    return (
        <motion.header
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="w-full relative z-50 flex-between user-card-header"
            style={{
                position: 'sticky',
                top: 0,
                background: 'rgba(9, 9, 11, 0.75)',
                backdropFilter: 'blur(24px)',
                WebkitBackdropFilter: 'blur(24px)',
                borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                boxShadow: '0 4px 30px rgba(0, 0, 0, 0.2)',
            }}
        >
            <div
                className="flex-center cursor-pointer group"
                onClick={() => navigate('/profile')}
                style={{ gap: '1rem', justifyContent: 'flex-start' }}
            >
                {/* Avatar */}
                <div className="relative">
                    {profile.images?.[0]?.url ? (
                        <img
                            src={profile.images[0].url}
                            alt={profile.display_name}
                            style={{
                                width: '48px',
                                height: '48px',
                                borderRadius: '50%',
                                objectFit: 'cover',
                                border: '2px solid rgba(255,255,255,0.05)',
                                transition: 'all 0.3s ease',
                            }}
                            className="group-hover:border-[#1db954]"
                        />
                    ) : (
                        <div
                            style={{
                                width: '48px',
                                height: '48px',
                                borderRadius: '50%',
                                background: 'linear-gradient(135deg, #1db954 0%, #179443 100%)',
                                color: '#000',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '1.2rem',
                                fontWeight: '800',
                                border: '2px solid transparent',
                                transition: 'all 0.3s ease',
                                boxShadow: '0 4px 12px rgba(29, 185, 84, 0.2)',
                            }}
                            className="group-hover:scale-105"
                        >
                            {profile.display_name?.charAt(0)?.toUpperCase() || '?'}
                        </div>
                    )}
                </div>

                {/* User Info */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <h2
                            className="font-bold m-0"
                            style={{
                                fontSize: '1.125rem',
                                color: '#fff',
                                transition: 'color 0.2s'
                            }}
                        >
                            {profile.display_name}
                        </h2>
                        {!isProfilePage && profile.product === 'premium' && (
                            <span
                                className="uppercase font-bold"
                                style={{
                                    fontSize: '9px',
                                    letterSpacing: '0.05em',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    background: '#1db954',
                                    color: '#000'
                                }}
                            >
                                Premium
                            </span>
                        )}
                    </div>
                    <div
                        className="text-muted font-medium"
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                    >
                        <User size={14} style={{ opacity: 0.7 }} />
                        <span>{profile.followers?.total?.toLocaleString() || 0} followers</span>
                    </div>
                </div>
            </div>

            {/* Navigation Links (Desktop) */}
            <nav className="flex-center gap-md hide-on-mobile">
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

            {/* Mobile Menu Toggle */}
            <button 
                className="show-on-mobile scroll-btn" 
                onClick={toggleMenu}
                style={{ width: '40px', height: '40px', border: 'none', background: 'rgba(255,255,255,0.05)' }}
            >
                <Menu size={24} />
            </button>

            {/* Mobile Menu Overlay */}
            <AnimatePresence>
                {isMenuOpen && (
                    <motion.div
                        initial={{ opacity: 0, x: '100%' }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: '100%' }}
                        transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                        className="mobile-menu-overlay"
                    >
                        <div className="flex-between w-full" style={{ padding: '1rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                            <div className="flex-center gap-sm">
                                <User size={20} className="text-[#1db954]" />
                                <span className="font-bold">Navigation</span>
                            </div>
                            <button onClick={closeMenu} className="scroll-btn" style={{ border: 'none', background: 'transparent' }}>
                                <X size={24} />
                            </button>
                        </div>
                        
                        <div className="flex-col gap-lg px-6 py-10" style={{ flex: 1, justifyContent: 'center' }}>
                            {navLinks.map((link) => (
                                <motion.button
                                    key={link.id}
                                    whileTap={{ scale: 0.95 }}
                                    onClick={() => {
                                        navigate(link.id);
                                        closeMenu();
                                    }}
                                    className={`nav-link text-3xl ${location.pathname === link.id ? 'active' : ''}`}
                                    style={{ textAlign: 'left', width: 'fit-content' }}
                                >
                                    {link.label}
                                </motion.button>
                            ))}
                            
                            <motion.button
                                whileTap={{ scale: 0.95 }}
                                onClick={() => {
                                    onLogout();
                                    closeMenu();
                                }}
                                className="nav-link text-3xl flex-center gap-md"
                                style={{ textAlign: 'left', width: 'fit-content', color: '#ff4444' }}
                            >
                                <LogOut size={32} />
                                Logout
                            </motion.button>
                        </div>

                        <div className="p-10 mt-auto text-center">
                            <p className="text-muted text-xs uppercase tracking-widest font-black">Spoty Stats Premium</p>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Actions */}
            <div className="flex-center hide-on-mobile">
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        onLogout();
                    }}
                    className="pill-tab flex-center group"
                    style={{
                        padding: '0.45rem 1.25rem',
                        gap: '8px',
                        fontSize: '0.875rem',
                        transition: 'all 0.2s ease'
                    }}
                >
                    <LogOut size={16} className="group-hover:text-red-400" style={{ transition: 'color 0.2s' }} />
                    <span className="group-hover:text-white" style={{ transition: 'color 0.2s' }}>Logout</span>
                </button>
            </div>
        </motion.header>
    );
};
