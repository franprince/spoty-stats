const fs = require('fs');
const path = require('path');

const filePath = path.join('/home/fran/spoty-stats/src/components/StatsPage.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// 1. Add Imports
content = content.replace(
    `import { useSettings, useTopTrackRace, useWeeklyTopTrack, useWeeklyPodium, useActivityStats, useDailyTimeline } from '../hooks/useHistoricalStats';`,
    `import { useSettings, useTopTrackRace, useWeeklyTopTrack, useWeeklyPodium, useActivityStats, useDailyTimeline, useDashboardStats, useRefreshDashboardStats } from '../hooks/useHistoricalStats';\nimport { DashboardHabitsTab } from './DashboardHabitsTab';`
);

// 2. Add State hooks
content = content.replace(
    `const [view, setView] = useState<'story' | 'deep-dive'>('deep-dive');`,
    `const [view, setView] = useState<'story' | 'deep-dive'>('deep-dive');\n    const [activeTab, setActiveTab] = useState<'overview' | 'trends' | 'habits'>('overview');`
);

content = content.replace(
    `const { data: timelineData } = useDailyTimeline(token, timelineDate);`,
    `const { data: timelineData } = useDailyTimeline(token, timelineDate);\n    const { data: dashboardData, isLoading: dashboardLoading } = useDashboardStats(token, tzOffset);\n    const { mutate: refreshDashboard, isPending: isRefreshingDashboard } = useRefreshDashboardStats(token, tzOffset);`
);


// 3. Extract Blocks to reorder
const split1 = content.split('{/* Essential Metrics Grid */}');
const beforeMetrics = split1[0];

// The end of deep dive content is marked by `</motion.div>` before `</AnimatePresence>`. 
// We can find `{/* Top Performers Row */}`
const split2 = split1[1].split('{/* Analytics Section */}');
const overviewPart1 = '{/* Essential Metrics Grid */}' + split2[0]; // Essential metrics & Podium

const split3 = split2[1].split('{/* ADVANCED ANALYTICS: Genres and Diversity */}');
const trendsPart1 = '{/* Analytics Section */}' + split3[0]; // trends chart, rhythms, race, weekly tops, daily timeline

const split4 = split3[1].split('{/* Top Performers Row */}');
const trendsPart2 = '{/* ADVANCED ANALYTICS: Genres and Diversity */}' + split4[0]; // genres, diversity

const split5 = split4[1].split('</motion.div>\n                )}\n            </AnimatePresence>');
const overviewPart2 = '{/* Top Performers Row */}' + split5[0]; // Top Performers Row

// 4. Assemble with tabs
const newBody = `
                        {/* Tabs Navigation */}
                        <div className="flex items-center gap-4 mb-10 overflow-x-auto pb-4 scrollbar-hide">
                            {['overview', 'trends', 'habits'].map(tab => (
                                <button
                                    key={tab}
                                    onClick={() => setActiveTab(tab as any)}
                                    className={\`px-8 py-4 rounded-full font-black uppercase tracking-widest text-sm whitespace-nowrap transition-all \${activeTab === tab ? 'bg-[#1db954] text-black shadow-[0_0_20px_rgba(29,185,84,0.4)]' : 'bg-white/10 text-white hover:bg-white/20'}\`}
                                >
                                    {tab}
                                </button>
                            ))}
                        </div>

                        {activeTab === 'overview' && (
                            <div className="flex flex-col animate-in fade-in duration-500">
                                ${overviewPart1}
                                ${overviewPart2}
                            </div>
                        )}

                        {activeTab === 'trends' && (
                            <div className="flex flex-col animate-in fade-in duration-500">
                                ${trendsPart1}
                                ${trendsPart2}
                            </div>
                        )}

                        {activeTab === 'habits' && (
                            <div className="flex flex-col animate-in fade-in duration-500">
                                <DashboardHabitsTab 
                                    stats={dashboardData?.data} 
                                    isRefreshing={isRefreshingDashboard} 
                                    onRefresh={refreshDashboard} 
                                    lastCalculated={dashboardData?.last_calculated_at || ''} 
                                />
                            </div>
                        )}
`;

const newContent = beforeMetrics + newBody + '\n                    </motion.div>\n                )}\n            </AnimatePresence>' + split5[1];

fs.writeFileSync(filePath, newContent, 'utf8');
console.log('Successfully restructured StatsPage.tsx');
