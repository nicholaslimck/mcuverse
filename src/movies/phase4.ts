// Phase 4 and Phase 5 have no English subtitle data in the original dataset.
// Tracked films still to add: Black Widow, Shang-Chi, Eternals,
// Spider-Man: No Way Home, Doctor Strange in the Multiverse of Madness,
// Thor: Love and Thunder, Black Panther: Wakanda Forever, Ant-Man and the
// Wasp: Quantumania, Guardians of the Galaxy Vol. 3, The Marvels,
// Deadpool & Wolverine, and Spider-Man: Far From Home.
const subs: {
  id: string;
  title: string;
  subs: { time: string; sub: string[]; index: number }[];
}[] = [];

export { subs };
