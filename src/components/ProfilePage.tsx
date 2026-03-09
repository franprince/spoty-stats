import React from 'react';
import { motion } from 'framer-motion';
import { useProfile } from '../hooks/useSpotifyData';
import { Shield, Award, Mail, User, ExternalLink, ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

interface ProfilePageProps {
    token: string;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ token }) => {
    const { data: profile, isLoading } = useProfile(token);
    const navigate = useNavigate();

    if (isLoading) {
        return (
            <div className="flex-center" style={{ minHeight: '100vh' }}>
                <div style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>Loading Profile...</div>
            </div>
        );
    }

    if (!profile) return null;

    return (
        <div style={{ minHeight: '100vh', padding: '2rem 1rem', position: 'relative' }}>
            <button
                onClick={() => navigate('/')}
                className="scroll-btn absolute text-muted"
                style={{ top: '2rem', left: '2rem', width: '48px', height: '48px' }}
                title="Back to Dashboard"
            >
                <ArrowLeft size={24} />
            </button>
            <div className="app-container">
                <div className="grid-cols-auto" style={{ alignItems: 'start' }}>
                    {/* Left Column - User Info */}
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.1 }}
                        className="glass-card flex-col gap-lg"
                        style={{ padding: '3rem', textAlign: 'center', alignItems: 'center' }}
                    >
                        <div style={{ position: 'relative', width: '200px', margin: '0 auto' }}>
                            {profile.images?.[0]?.url ? (
                                <img
                                    src={profile.images[0].url}
                                    alt={profile.display_name}
                                    style={{
                                        width: '200px',
                                        height: '200px',
                                        borderRadius: '50%',
                                        objectFit: 'cover',
                                        border: '4px solid #1db954',
                                        boxShadow: '0 8px 32px rgba(29, 185, 84, 0.4)'
                                    }}
                                />
                            ) : (
                                <div
                                    className="flex-center font-black"
                                    style={{
                                        width: '200px',
                                        height: '200px',
                                        borderRadius: '50%',
                                        fontSize: '5rem',
                                        background: 'linear-gradient(135deg, #1db954 0%, #179443 100%)',
                                        color: '#000',
                                        boxShadow: '0 8px 32px rgba(29, 185, 84, 0.4)'
                                    }}
                                >
                                    {profile.display_name?.charAt(0)?.toUpperCase()}
                                </div>
                            )}
                            <div
                                className="flex-center"
                                style={{
                                    position: 'absolute',
                                    bottom: '5px',
                                    right: '5px',
                                    padding: '12px',
                                    borderRadius: '50%',
                                    background: '#1db954',
                                    color: '#000',
                                    boxShadow: '0 4px 12px rgba(29, 185, 84, 0.4)'
                                }}
                            >
                                <Shield size={24} />
                            </div>
                        </div>

                        <div className="flex-col gap-sm" style={{ alignItems: 'center' }}>
                            <h1 className="text-4xl font-black text-gradient" style={{ margin: 0 }}>
                                {profile.display_name}
                            </h1>
                            <p className="text-muted text-lg" style={{ margin: 0 }}>Spotify {profile.product} User</p>
                        </div>

                        <a
                            href={profile.external_urls?.spotify}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-primary"
                            style={{ textDecoration: 'none', marginTop: '1rem' }}
                        >
                            Open on Spotify
                            <ExternalLink size={18} />
                        </a>
                    </motion.div>

                    {/* Right Column - Account Details */}
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.2 }}
                        className="flex-col gap-md"
                    >
                        <div className="glass-card flex-col gap-md" style={{ padding: '2rem' }}>
                            <h3 className="text-xl font-bold flex-center gap-sm" style={{ justifyContent: 'flex-start', margin: 0 }}>
                                <Award className="text-[#1db954]" />
                                Account Details
                            </h3>

                            <div className="flex-col gap-md" style={{ marginTop: '1.5rem' }}>
                                <div className="flex-between" style={{ padding: '1rem 1.25rem', borderRadius: '12px', background: 'rgba(255,255,255,0.03)' }}>
                                    <div className="flex-center gap-sm text-muted">
                                        <Mail size={18} />
                                        <span>Email</span>
                                    </div>
                                    <span className="font-semibold">{profile.email}</span>
                                </div>

                                <div className="flex-between" style={{ padding: '1rem 1.25rem', borderRadius: '12px', background: 'rgba(255,255,255,0.03)' }}>
                                    <div className="flex-center gap-sm text-muted">
                                        <User size={18} />
                                        <span>Followers</span>
                                    </div>
                                    <span className="font-semibold">{profile.followers?.total.toLocaleString()}</span>
                                </div>

                                <div className="flex-between" style={{ padding: '1rem 1.25rem', borderRadius: '12px', background: 'rgba(255,255,255,0.03)' }}>
                                    <div className="flex-center gap-sm text-muted">
                                        <Shield size={18} />
                                        <span>Country</span>
                                    </div>
                                    <span className="font-semibold">{profile.country}</span>
                                </div>
                            </div>
                        </div>

                        <div className="glass-card" style={{ padding: '2rem', background: 'rgba(29, 185, 84, 0.05)', border: '1px solid rgba(29, 185, 84, 0.1)' }}>
                            <p className="text-sm text-muted leading-relaxed" style={{ margin: 0 }}>
                                You are currently signed in with your Spotify account. Your historical stats and recent activity are being synced to provide you with personalized insights.
                            </p>
                        </div>
                    </motion.div>
                </div>
            </div>
        </div>
    );
};
