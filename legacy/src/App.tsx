import { useSpotifyAuth } from './hooks/useSpotifyAuth';
import { useProfile } from './hooks/useSpotifyData';
import { useSync } from './hooks/useHistoricalStats';
import { Login } from './components/Login';
import { Dashboard } from './components/Dashboard';
import { ActivityPage } from './components/ActivityPage';
import { ProfilePage } from './components/ProfilePage';
import { StatsPage } from './components/StatsPage';
import { ToolsPage } from './components/ToolsPage';
import { ArtistPage } from './components/ArtistPage';
import { UserCard } from './components/UserCard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AnimatePresence, motion } from 'framer-motion';
import { Routes, Route, Navigate } from 'react-router-dom';
import './index.css';

const AuthenticatedApp = ({ token, logout }: { token: string, logout: () => void }) => {
  const { data: profile } = useProfile(token);
  return (
    <div className="w-full flex flex-col min-h-screen">
      <UserCard profile={profile} onLogout={logout} />
      <ErrorBoundary>
        <Routes>
          <Route path="/dashboard" element={<Dashboard onLogout={logout} token={token} />} />
          <Route path="/activity" element={<ActivityPage token={token} />} />
          <Route path="/stats" element={<StatsPage token={token} />} />
          <Route path="/tools" element={<ToolsPage token={token} />} />
          <Route path="/profile" element={<ProfilePage token={token} />} />
          <Route path="/artist/:id" element={<ArtistPage token={token} />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </ErrorBoundary>
    </div>
  );
};

function App({ initialToken = null }: { initialToken?: string | null }) {
  const { token, login, logout } = useSpotifyAuth(initialToken);
  useSync(token);

  return (
    <div className="app-main">
      <AnimatePresence mode="wait" initial={false}>
        {!token ? (
          <motion.div
            key="login"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <Login onLogin={login} />
          </motion.div>
        ) : (
          <motion.div
            key="content"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="w-full"
          >
            <AuthenticatedApp token={token} logout={logout} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
