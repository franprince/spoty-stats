import type { StoryMedia } from '../../shared/listening-stories';
import { Frame } from '../home/Frame';

/**
 * The picture side of a Home panel: the artwork of whatever the panel leads
 * with. Decorative, since the same name is a button in the panel's own list;
 * the slot is there from the start, so the picture never moves the text.
 */
export function PanelArt({
  media,
  kind,
  entity,
}: {
  media?: Record<string, StoryMedia>;
  kind?: 'artist' | 'track';
  entity?: { key: string; name: string } | null;
}) {
  return (
    <div className="home-panel-art" aria-hidden="true">
      {entity && kind && (
        <Frame
          key={entity.key}
          media={media?.[`${kind}:${entity.key}`]}
          name={entity.name}
          identity={entity.key}
          width="240px"
          sizes="(max-width: 520px) 100vw, (max-width: 1000px) 40vw, 400px"
        />
      )}
    </div>
  );
}
