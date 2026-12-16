import './styles/layers.css';
import './styles/tokens.css';
import './styles/base.css';
import './components/ui/styles';
import { mountPublicApp } from './public-bootstrap';
import { installChunkRecovery } from './lib/lazy-recovery';
import './shell.css';
import './components/motion/motion.css';

installChunkRecovery();

const root = document.getElementById('root');
if (root) {
  mountPublicApp(root);
}
