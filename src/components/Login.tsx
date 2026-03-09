import React from 'react';
import { motion } from 'framer-motion';
import { Music, ArrowRight } from 'lucide-react';

interface LoginProps {
    onLogin: () => void;
}

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
    return (
        <div className="flex-col flex-center" style={{ minHeight: '100vh', padding: '1rem' }}>
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8 }}
                className="glass-card flex-col flex-center gap-lg"
                style={{ maxWidth: '28rem', width: '100%', textAlign: 'center' }}
            >
                <div className="flex-center" style={{ padding: '1rem', background: 'var(--primary-faint)', borderRadius: '9999px' }}>
                    <Music className="w-12 h-12 text-[#1db954]" style={{ width: '3rem', height: '3rem' }} />
                </div>

                <div>
                    <h1 className="text-4xl font-black mb-2" style={{ marginBottom: '0.5rem' }}>Spoty <span className="text-gradient">Stats</span></h1>
                    <p className="text-muted text-base">
                        Track your lifetime Spotify activity and discover your top ranked tracks and artists.
                    </p>
                </div>

                <button
                    onClick={onLogin}
                    className="btn-primary flex-center"
                    style={{ width: '100%' }}
                >
                    Connect with Spotify
                    <ArrowRight className="w-5 h-5" style={{ width: '1.25rem', height: '1.25rem' }} />
                </button>

                <p className="text-xs text-muted" style={{ marginTop: '1rem' }}>
                    Securely connect using Spotify's official OAuth mechanism. We never store your password.
                </p>
            </motion.div>
        </div>
    );
};
