import { useSpotifyAuth } from './hooks/useSpotifyAuth';
import { useProfile } from './hooks/useSpotifyData';
import { Login } from './components/Login';
import { Dashboard } from './components/Dashboard';
import { ActivityPage } from './components/ActivityPage';
import { ProfilePage } from './components/ProfilePage';
import { ToolsPage } from './components/ToolsPage';
import { ArtistPage } from './components/ArtistPage';
import { UserCard } from './components/UserCard';
import { AnimatePresence, motion } from 'framer-motion';
import { Routes, Route, Navigate } from 'react-router-dom';
import './index.css';

const AuthenticatedApp = ({ token, logout }: { token: string, logout: () => void }) => {
  const { data: profile } = useProfile(token);
  return (
    <div className="w-full flex flex-col">
      <UserCard profile={profile} onLogout={logout} />
      <Routes>
        <Route path="/dashboard" element={<Dashboard onLogout={logout} token={token} />} />
        <Route path="/activity" element={<ActivityPage token={token} />} />
        <Route path="/tools" element={<ToolsPage token={token} />} />
        <Route path="/profile" element={<ProfilePage token={token} />} />
        <Route path="/artist/:id" element={<ArtistPage token={token} />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </div>
  );
};

function App() {
  const { token, login, logout } = useSpotifyAuth();

  return (
    <div className="app-main">
      <AnimatePresence mode="wait">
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
