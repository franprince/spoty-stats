import React from 'react';
import { motion } from 'framer-motion';
import { User, LogOut } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';

interface UserCardProps {
    profile: any;
    onLogout: () => void;
}

export const UserCard: React.FC<UserCardProps> = ({ profile, onLogout }) => {
    const navigate = useNavigate();
    const location = useLocation();

    if (!profile) return null;

    const isProfilePage = location.pathname === '/profile';

    return (
        <motion.header
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="w-full relative z-50 flex-between"
            style={{
                position: 'sticky',
                top: 0,
                background: 'rgba(9, 9, 11, 0.75)',
                backdropFilter: 'blur(24px)',
                WebkitBackdropFilter: 'blur(24px)',
                borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                padding: '1rem 3rem',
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

            {/* Navigation Links */}
            <nav className="flex-center gap-md">
                <button
                    onClick={() => navigate('/dashboard')}
                    className={`nav-link ${location.pathname === '/dashboard' ? 'active' : ''}`}
                >
                    Dashboard
                </button>
                <button
                    onClick={() => navigate('/activity')}
                    className={`nav-link ${location.pathname === '/activity' ? 'active' : ''}`}
                >
                    Activity
                </button>
                <button
                    onClick={() => navigate('/tools')}
                    className={`nav-link ${location.pathname === '/tools' ? 'active' : ''}`}
                >
                    Tools
                </button>
            </nav>

            {/* Actions */}
            <div className="flex-center">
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
