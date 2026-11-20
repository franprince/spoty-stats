import { ThemeToggle } from '../../components/ThemeToggle';
import { MotionPreference } from '../../components/motion/StoryControls';
import { useReduceMotionAttribute } from '../../components/motion/motion-preference';
import { useTheme } from '../../theme';
import type { SectionModule } from './section';
import './kit-gallery.css';

// Every part's section file, found at build time, in the kit's order.
const SECTIONS = Object.entries(
  import.meta.glob<SectionModule>('./sections/*.tsx', { eager: true }),
)
  .map(([path, section]) => ({ path, ...section }))
  .sort((a, b) => a.order - b.order);

const slug = (path: string) =>
  path.slice(path.lastIndexOf('/') + 1, -'.tsx'.length);

/**
 * Every kit part in its states, at `?kit=gallery`, in development only. It
 * mounts without `App`, so it follows the theme and the motion choice itself.
 */
export function KitGallery() {
  const { theme, toggleTheme } = useTheme();
  useReduceMotionAttribute();
  return (
    <main className="kit-gallery">
      <header className="kit-gallery-header">
        <div>
          <h1>Kit gallery</h1>
          <p>
            Development only. Each tile is its own moment; Replay plays it
            again.
          </p>
        </div>
        <div className="kit-gallery-controls">
          <ThemeToggle theme={theme} toggleTheme={toggleTheme} />
          <MotionPreference />
        </div>
      </header>
      {SECTIONS.map(({ path, title, Section }) => {
        const id = `kit-gallery-${slug(path)}`;
        return (
          <section key={path} aria-labelledby={id}>
            <h2 id={id}>{title}</h2>
            <div className="kit-gallery-grid">
              <Section />
            </div>
          </section>
        );
      })}
    </main>
  );
}
