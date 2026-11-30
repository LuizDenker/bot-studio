/** Feed Atom realista do `videos.xml` do YouTube (somente em testes). */
export function youtubeChannelFeedXml(channelId = 'UC123'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <link rel="self" href="https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}"/>
  <id>yt:channel:${channelId}</id>
  <yt:channelId>${channelId}</yt:channelId>
  <title>Canal Teste</title>
  <author><name>Canal Teste</name><uri>https://www.youtube.com/channel/${channelId}</uri></author>
  <published>2020-01-01T00:00:00+00:00</published>
  <entry>
    <id>yt:video:vid-1</id>
    <yt:videoId>vid-1</yt:videoId>
    <yt:channelId>${channelId}</yt:channelId>
    <title>Vídeo Um</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=vid-1"/>
    <author><name>Canal Teste</name><uri>https://www.youtube.com/channel/${channelId}</uri></author>
    <published>2026-11-20T12:00:00+00:00</published>
    <updated>2026-11-20T12:30:00+00:00</updated>
    <media:group><media:description>Descrição do vídeo um</media:description></media:group>
  </entry>
  <entry>
    <id>yt:video:vid-2</id>
    <yt:videoId>vid-2</yt:videoId>
    <yt:channelId>${channelId}</yt:channelId>
    <title>Vídeo Dois</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=vid-2"/>
    <published>2026-11-21T12:00:00+00:00</published>
    <summary>Resumo do vídeo dois</summary>
  </entry>
</feed>`;
}

export const youtubeChannelApiResponse = {
  items: [
    {
      id: 'UC123',
      snippet: { title: 'Canal Teste' },
      contentDetails: { relatedPlaylists: { uploads: 'UU123' } },
    },
  ],
};

export const youtubePlaylistItemsResponse = {
  nextPageToken: null,
  items: [
    {
      snippet: {
        title: 'Vídeo API',
        description: 'Publicado via Data API',
        publishedAt: '2026-11-22T10:00:00Z',
        resourceId: { videoId: 'api-vid-1' },
      },
      contentDetails: { videoId: 'api-vid-1' },
    },
  ],
};

export const youtubeChannelVideosResponse = {
  items: [{ id: 'api-vid-1', contentDetails: { duration: 'PT4M13S' } }],
};
