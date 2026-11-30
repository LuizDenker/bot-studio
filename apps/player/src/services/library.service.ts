import { mockPlaylists, mockTracks } from '../data/mock-library';
import type { Playlist, Track } from '../types';

export interface Library {
  tracks: Track[];
  playlists: Playlist[];
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Substitua este serviço pelas chamadas reais à API do monorepo quando necessário. */
export async function getLibrary(): Promise<Library> {
  await delay(120);
  return { tracks: [...mockTracks], playlists: [...mockPlaylists] };
}

export async function getTracks(): Promise<Track[]> {
  return (await getLibrary()).tracks;
}

export async function getPlaylists(): Promise<Playlist[]> {
  return (await getLibrary()).playlists;
}

export async function getPlaylistTracks(playlistId: string): Promise<Track[]> {
  await delay(80);
  const playlist = mockPlaylists.find((item) => item.id === playlistId);
  if (!playlist) return [];

  const tracksById = new Map(mockTracks.map((track) => [track.id, track]));
  return playlist.trackIds
    .map((id) => tracksById.get(id))
    .filter((track): track is Track => Boolean(track));
}

export async function searchTracks(query: string): Promise<Track[]> {
  const term = query.trim().toLocaleLowerCase('pt-BR');
  if (!term) return [...mockTracks];

  return mockTracks.filter((track) =>
    `${track.title} ${track.artist} ${track.album ?? ''}`
      .toLocaleLowerCase('pt-BR')
      .includes(term),
  );
}
