import type { YouTubeSearchResponse, YouTubeVideosResponse } from '../../src/providers/youtube';

export const youtubeSearchPage1: YouTubeSearchResponse = {
  nextPageToken: 'page-2',
  items: [
    {
      id: { videoId: 'vid-1' },
      snippet: {
        title: 'Synthwave night drive',
        description: 'Lançamento da semana',
        publishedAt: '2026-11-25T10:00:00Z',
        channelTitle: 'Retro FM',
      },
    },
    {
      id: { videoId: 'vid-2' },
      snippet: {
        title: 'Synthwave cover',
        description: 'Cover',
        publishedAt: '2026-11-24T10:00:00Z',
        channelTitle: 'Covers',
      },
    },
  ],
};

export const youtubeSearchPage2: YouTubeSearchResponse = {
  items: [
    {
      id: { videoId: 'vid-3' },
      snippet: {
        title: 'Synthwave short',
        publishedAt: '2026-11-23T10:00:00Z',
        channelTitle: 'Shorts',
      },
    },
  ],
};

export const youtubeVideos: YouTubeVideosResponse = {
  items: [
    { id: 'vid-1', contentDetails: { duration: 'PT3M20S' } },
    { id: 'vid-2', contentDetails: { duration: 'PT1M40S' } },
    { id: 'vid-3', contentDetails: { duration: 'PT45S' } },
  ],
};

export const podcastIndexResponse = {
  status: 'true',
  feeds: [
    {
      id: 101,
      title: 'Podcast Index Tech',
      url: 'https://feeds.example.com/tech.xml',
      artworkUrl: 'https://cdn.example.com/tech.jpg',
      author: 'Equipe Tech',
      lastUpdateTime: 1_764_000_000,
    },
  ],
};

export const itunesResponse = {
  resultCount: 2,
  results: [
    {
      collectionId: 202,
      collectionName: 'iTunes Tech',
      feedUrl: 'https://feeds.example.com/itunes.xml',
      artistName: 'iTunes Team',
      artworkUrl600: 'https://cdn.example.com/itunes.jpg',
    },
    {
      collectionId: 203,
      collectionName: 'Tech (duplicado)',
      feedUrl: 'https://feeds.example.com/tech.xml',
    },
  ],
};

export function rssFixture(options: {
  title?: string;
  guid?: string;
  link?: string;
  enclosure?: string | null;
} = {}): string {
  const title = options.title ?? 'Tech Podcast';
  const guid = options.guid ?? 'pod-1';
  const link = options.link ?? 'https://feeds.example.com/ep-1';
  const enclosure =
    options.enclosure === null
      ? ''
      : `    <enclosure url="${options.enclosure ?? 'https://cdn.example.com/ep1.mp3'}" type="audio/mpeg" length="12345" />`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <title>${title}</title>
    <item>
      <title>Episódio novo</title>
      <link>${link}</link>
      <guid>ep-1</guid>
      <pubDate>Wed, 25 Nov 2026 10:00:00 GMT</pubDate>
      <itunes:duration>01:02:03</itunes:duration>
      <itunes:episode>42</itunes:episode>
      <podcast:guid>${guid}</podcast:guid>
${enclosure}
      <description>Um episódio novo</description>
    </item>
    <item>
      <title>Episódio antigo</title>
      <link>https://feeds.example.com/ep-old</link>
      <guid>ep-old</guid>
      <pubDate>Wed, 01 Jan 2025 10:00:00 GMT</pubDate>
      <itunes:duration>00:02:00</itunes:duration>
      <enclosure url="https://cdn.example.com/old.mp3" type="audio/mpeg" length="1000" />
    </item>
    <item>
      <title>Sem enclosure</title>
      <link>https://feeds.example.com/ep-no-enclosure</link>
      <guid>ep-no-enclosure</guid>
      <pubDate>Thu, 26 Nov 2026 10:00:00 GMT</pubDate>
      <itunes:duration>00:10:00</itunes:duration>
    </item>
  </channel>
</rss>`;
}
