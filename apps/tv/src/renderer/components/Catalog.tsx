import type { Media, Playable } from '@nexus/contracts';
import { formatTime } from '@nexus/ui';
import { ArrowUpRight, Clapperboard, Film, Play, Tv } from 'lucide-react';

export const art = (item: Media) => `./artwork/${item.artwork}.webp`;
type Select = (item: Media, focus: string) => void;
export type Positions = Record<string, number>;

export function positionFor(item: Playable, positions: Positions) {
  return positions[item.id] ?? item.progress;
}

export function MediaGrid({ items, shelf, positions, onSelect }: {
  items: Media[]; shelf: string; positions?: Positions; onSelect: Select;
}) {
  return <div className="media-grid">
    {items.map(item => {
      const key = `${shelf}-${item.id}`;
      const position = positions && item.kind !== 'series' ? positionFor(item, positions) : 0;
      return <button key={key} data-focus={key} className="media-card" onClick={() => onSelect(item, key)}>
        <div className="media-art">
          <img src={art(item)} alt="" loading="lazy" />
          <span className="card-kind">
            {item.kind === 'series' ? <Tv size={15} /> : <Film size={15} />}
            {item.kind === 'episode' ? `S${item.season} · E${item.number}` : item.kind === 'series' ? 'Series' : 'Film'}
          </span>
          {position > 0 && item.kind !== 'series' && <progress aria-label="Watch progress" value={position} max={item.duration} />}
        </div>
        <span className="card-title">{item.title}</span>
        <span className="card-meta">{item.genre} <i/> {item.kind === 'series' ? item.year : `${Math.round(item.duration / 60)} min`}</span>
      </button>;
    })}
  </div>;
}

export function Home({ items, positions, onSelect, onPlay, onCollection }: {
  items: Media[]; positions: Positions; onSelect: Select;
  onPlay: (item: Playable, focus: string) => void; onCollection: (route: 'movies' | 'series') => void;
}) {
  const feature = items.find(item => item.kind === 'movie' && item.source === 'local');
  const watching = items.filter(item => item.kind !== 'series' && positionFor(item, positions) > 0 && positionFor(item, positions) < item.duration);
  const recent = items.filter(item => item.kind !== 'episode');
  return <>
    {feature?.kind === 'movie' && <section className="hero">
      <img className="hero-art" src={art(feature)} alt="" />
      <div className="hero-shade" />
      <div className="hero-copy">
        <p className="eyebrow"><span /> Featured film</p>
        <h1>{feature.title}</h1>
        <p className="metadata">{feature.year} <i/> {feature.genre} <i/> {Math.round(feature.duration / 60)} min <span className="quality">1080p</span></p>
        <p className="synopsis">{feature.synopsis}</p>
        <div className="control-row">
          <button className="primary" data-focus="hero-play" onClick={() => onPlay(feature, 'hero-play')}>
            <Play size={20} fill="currentColor" /> {positionFor(feature, positions) > 0 && positionFor(feature, positions) < feature.duration ? 'Resume' : 'Play'}
          </button>
          <button className="secondary" data-focus="hero-detail" onClick={() => onSelect(feature, 'hero-detail')}>View details <ArrowUpRight size={18} /></button>
        </div>
      </div>
    </section>}
    {!!watching.length && <section className="shelf">
      <h2>Continue watching</h2>
      <MediaGrid items={watching} positions={positions} shelf="watching" onSelect={onSelect} />
    </section>}
    <section className="shelf">
      <h2>Recently added</h2>
      <MediaGrid items={recent} shelf="recent" onSelect={onSelect} />
    </section>
    <section className="shelf">
      <h2>Collections</h2>
      <div className="control-row">
        <button className="secondary" data-focus="collection-movies" onClick={() => onCollection('movies')}><Clapperboard size={20} /> Movies</button>
        <button className="secondary" data-focus="collection-series" onClick={() => onCollection('series')}><Tv size={20} /> Series</button>
      </div>
    </section>
  </>;
}

export function Detail({ item, episodes, positions, onSelect, onPlay, block }: {
  item: Media; episodes: Media[]; positions: Positions; onSelect: Select;
  onPlay: (item: Playable, focus: string) => void; block: string | undefined;
}) {
  const position = item.kind !== 'series' ? positionFor(item, positions) : 0;
  const resumable = item.kind !== 'series' && position > 0 && position < item.duration;
  return <>
    <section className="hero">
      <img className="hero-art" src={art(item)} alt="" />
      <div className="hero-shade" />
      <div className="hero-copy">
        <p className="eyebrow"><span />{item.kind === 'episode' ? `Season ${item.season} · Episode ${item.number}` : item.kind === 'series' ? 'Series' : 'Film'}</p>
        <h1>{item.title}</h1>
        <p className="metadata">{item.year} <i/> {item.genre}
          {item.kind !== 'series' && <> <i/> {Math.round(item.duration / 60)} min <span className="quality">{item.quality}</span></>}
        </p>
        <p className="synopsis">{item.synopsis}</p>
        {block && <p className="notice" role="status">{block}</p>}
        {item.kind !== 'series' && !block && <div className="control-row">
          <button className="primary" data-focus="detail-play" onClick={() => onPlay(item, 'detail-play')}>
            <Play size={20} fill="currentColor" /> {resumable ? `Resume at ${formatTime(position)}` : 'Play'}
          </button>
        </div>}
      </div>
    </section>
    {item.kind === 'series' && <section className="shelf">
      <h2>Episodes</h2>
      {episodes.length ? <MediaGrid items={episodes} positions={positions} shelf="episodes" onSelect={onSelect} /> : <p>No episodes available.</p>}
    </section>}
  </>;
}
