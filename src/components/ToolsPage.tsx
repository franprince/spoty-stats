import React from 'react';
import { motion } from 'framer-motion';
import { Wrench, Info } from 'lucide-react';
import DiscographyMaker from './tools/DiscographyMaker';

interface ToolsPageProps {
    token: string;
}

export const ToolsPage: React.FC<ToolsPageProps> = ({ token }) => {
    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="app-container"
            style={{ paddingBottom: '5rem' }}
        >
            {/* Header section */}
            <div className="flex flex-col gap-md">
                <div className="flex-between">
                    <div className="flex-center gap-md" style={{ justifyContent: 'flex-start' }}>
                        <div className="p-3 rounded-2xl bg-[#1db954]/10">
                            <Wrench className="text-[#1db954] w-7 h-7" />
                        </div>
                        <h2 className="text-4xl font-black text-gradient">Power Tools</h2>
                    </div>
                </div>

                <div className="p-4 bg-white/5 border border-white/10 rounded-2xl flex gap-md items-start max-w-2xl">
                    <p className="text-sm text-muted leading-relaxed">
                        A collection of advanced tools to help you manage your Spotify catalog more effectively.
                        More tools are coming soon!
                    </p>
                </div>
            </div>

            {/* Content Section */}
            <div className="flex flex-col items-center">
                <DiscographyMaker token={token} />
            </div>
        </motion.div>
    );
};
