import type {
  TurningPoint,
  ListeningStories as StoryData,
} from '../../shared/listening-stories';
import { useStoryPlayback } from '../motion/useStoryPlayback';
import { StoryControls } from '../motion/StoryControls';
import { StoryArtwork } from './StoryArtwork';
import { percent } from './story-values';
export function TurningEvidence({
  turn,
  media,
}: {
  turn: TurningPoint;
  media?: StoryData['media'];
}) {
  const { attachRef, ...playback } = useStoryPlayback({
    count: turn.checkpoints.length,
    datasetKey: turn.id,
    durationMs: 12000,
  });
  const shown = turn.checkpoints[playback.index];
  return (
    <article ref={attachRef} className="story-evidence">
      <div className="turning-share-cards">
        {turn.contributors
          .filter((item) => item.key !== 'other')
          .slice(0, 4)
          .map((item) => (
            <article key={item.key}>
              <StoryArtwork
                media={media?.[`artist:${item.key}`]}
                name={item.name}
                identity={item.key}
              />
              <div>
                <strong>{item.name}</strong>
                <span>
                  {percent(item.before)} → {percent(item.after)}
                </span>
                <div className="turning-share-track">
                  <i style={{ width: `${item.before * 100}%` }} />
                  <b style={{ width: `${item.after * 100}%` }} />
                </div>
              </div>
            </article>
          ))}
      </div>
      <details>
        <summary>Before / after evidence & persistence checkpoints</summary>
        <div className="story-callout">
          <strong>{turn.persistence}</strong>
          <p>
            Estimated {turn.kind} onset: {turn.onset_from} → {turn.onset_to}.
            First supporting observed period: {turn.month}.
          </p>
          <p>{turn.interpretation}</p>
          <p>
            Artist distribution distance: {percent(turn.distance)}. Genre
            distance:{' '}
            {turn.genre_distance === null
              ? 'Insufficient comparable tagging coverage'
              : percent(turn.genre_distance)}
            .
          </p>
          {turn.sustained_through && (
            <p>
              Supported through {turn.sustained_through}; future persistence is
              unknown.
            </p>
          )}
        </div>
        <h3>What replaced what?</h3>
        <div className="story-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Artist</th>
                <th>Before share</th>
                <th>After share</th>
                <th>Change (points)</th>
              </tr>
            </thead>
            <tbody>
              {turn.contributors.map((item) => (
                <tr key={item.key}>
                  <th>{item.name}</th>
                  <td>{percent(item.before)}</td>
                  <td>{percent(item.after)}</td>
                  <td>
                    {item.change > 0 ? '+' : ''}
                    {(item.change * 100).toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!!turn.genre_before.length && (
          <>
            <h3>Genre shares before and after</h3>
            <div className="story-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Genre</th>
                    <th>Before</th>
                    <th>After</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...new Set(
                      [...turn.genre_before, ...turn.genre_after].map(
                        (item) => item.key,
                      ),
                    ),
                  ].map((key) => {
                    const before = turn.genre_before.find(
                      (item) => item.key === key,
                    );
                    const after = turn.genre_after.find(
                      (item) => item.key === key,
                    );
                    return (
                      <tr key={key}>
                        <th>{before?.name || after?.name}</th>
                        <td>{percent(before?.share || 0)}</td>
                        <td>{percent(after?.share || 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        <h3>Following the change</h3>
        <StoryControls
          playback={playback}
          label="Persistence checkpoints"
          valueLabel={
            shown
              ? `${shown.month} · ${shown.months_after} months after`
              : 'No later checkpoint'
          }
        />
        <p>
          Fixed 0–100% distance scale. Lower distance means more similar
          distributions. Missing or sparse periods break the evidence.
        </p>
        <div className="story-checkpoints">
          {turn.checkpoints.map((point, index) => (
            <button
              key={point.months_after}
              aria-pressed={index === playback.index}
              onClick={() => playback.seek(index)}
            >
              <strong>
                +{point.months_after} months · {point.month}
              </strong>
              {point.supported &&
              point.distance_from_before !== null &&
              point.distance_from_after !== null ? (
                <>
                  <span>
                    From old baseline: {percent(point.distance_from_before)}
                  </span>
                  <meter min={0} max={1} value={point.distance_from_before} />
                  <span>
                    From initial change: {percent(point.distance_from_after)}
                  </span>
                  <meter min={0} max={1} value={point.distance_from_after} />
                </>
              ) : (
                <span>Not enough comparable observations</span>
              )}
            </button>
          ))}
        </div>
      </details>
    </article>
  );
}
