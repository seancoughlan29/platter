// Made-up records, so the deck can be tried before connecting Spotify.
const RECORDS = [
  ['Slow Ferry Home', 'The Tarmac Swans', '#d8593b', '#f4d9a0', 0], ['Neon Allotment', 'Greta Voss', '#24507a', '#f2b632', 1],
  ['Half Past Never', 'Lowlight Union', '#e9c9c4', '#8c2f54', 2], ['Kitchen Disco', 'Paper Moose', '#f0b429', '#27312f', 3],
  ['Rain on the Bus', 'Owen Quill', '#5b8f8a', '#eef0e4', 0], ['Copper Wire', 'Static Garden', '#2b2f3a', '#e0763a', 1],
  ['Sunday Engine', 'Marla Finch', '#c4d3a5', '#355c3f', 2], ['Glass Harbour', 'Tidewater Nine', '#4a3f78', '#e8a9b8', 3],
  ['Postcards to Mars', 'Dial Tone Kids', '#f3e6cf', '#b8322e', 1], ['Long Way Round', 'The Hedge Choir', '#1f6b52', '#f2d16b', 0],
  ['Biscuit Tin', 'Juno Platt', '#e58aa0', '#3a2747', 3], ['Last Orders', 'Night Bus Trio', '#8fb7d4', '#1e2f4a', 2],
];
const SHAPES = [
  (c) => `<circle cx="150" cy="190" r="95" fill="${c}"/><path d="M0 200H300V300H0Z" fill="${c}" opacity=".55"/>`,
  (c) => [30, 85, 140, 195, 250].map((x, i) => `<rect x="${x - 14}" y="${60 + ((i * 67) % 110)}" width="28" height="260" fill="${c}"/>`).join(''),
  (c) => [130, 98, 66, 34].map((r, i) => `<circle cx="150" cy="150" r="${r}" fill="none" stroke="${c}" stroke-width="${8 + i * 3}"/>`).join(''),
  (c) => `<path d="M0 300L150 40L300 300Z" fill="${c}"/><circle cx="235" cy="70" r="32" fill="${c}"/>`,
];
const cover = ([, , bg, fg, s]) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="${bg}"/>${SHAPES[s](fg)}</svg>`);

export function demoItems(tab, view) {
  const kind = view.set || tab === 'songs' ? 'track' : tab === 'albums' ? 'album' : 'playlist';
  const all = RECORDS.map((r, i) => {
    const art = cover(r);
    return { kind, id: String(i), uri: `demo:${kind}:${i}`, title: r[0], artist: kind === 'playlist' ? 'Demo playlist' : r[1], dur: 150000 + i * 9000, art, cover: art, thumb: art };
  });
  const q = view.query?.toLowerCase();
  return q ? all.filter((r) => (r.title + ' ' + r.artist).toLowerCase().includes(q)) : all;
}
