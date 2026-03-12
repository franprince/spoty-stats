import React from 'react';
import { motion } from 'framer-motion';
import { Wrench } from 'lucide-react';
import DiscographyMaker from './tools/DiscographyMaker';

interface ToolsPageProps {
    token: string;
}

export const ToolsPage: React.FC<ToolsPageProps> = ({ token }) => {
    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="app-container px-4 md:px-12 py-12 flex flex-col gap-12 min-h-[calc(100vh-var(--header-height))]"
        >
            {/* Header section */}
            <div className="flex flex-col gap-6">
                <div className="flex items-center gap-4">
                    <div className="p-3 rounded-2xl bg-[#1db954]/10">
                        <Wrench className="text-[#1db954] w-8 h-8" />
                    </div>
                    <h2 className="text-4xl md:text-5xl font-black tracking-tighter uppercase italic bg-linear-to-r from-white to-white/40 bg-clip-text text-transparent">Power Tools</h2>
                </div>

                <div className="p-6 bg-white/5 border border-white/10 rounded-3xl max-w-2xl">
                    <p className="text-sm md:text-base text-[#a1a1aa] font-bold leading-relaxed italic">
                        "A collection of advanced tools to help you manage your Spotify catalog more effectively.
                        More tools are coming soon!"
                    </p>
                </div>
            </div>

            {/* Content Section */}
            <div className="flex flex-col items-center w-full">
                <DiscographyMaker token={token} />
            </div>
        </motion.div>
    );
};
