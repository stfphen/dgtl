/* The board an episode gets when nobody has written one: a card for each chapter, then a line of the script every few
   lines, in whatever kit and show the job names. It shows only words the episode says, so it needs no clearing of its own.
   Write boards/<slug>.js to replace it with a film made for the story. */
const lead = (text) => { const m = /^(.{30,160}?[.?!])(\s|$)/.exec(text); return m ? m[1] : text.length > 160 ? `${text.slice(0, 157).replace(/\s+\S*$/, "")}…` : text; };

export default (job) => {
  const who = Object.fromEntries(job.show.hosts), shots = [];
  job.chapters.forEach((ch, i) => {
    const lines = job.lines.filter((l) => l.c === i + 1);
    if (!lines.length) return;
    shots.push({ t: lines[0].start, at: `${i + 1}.1`, type: "say", name: "chapter", card: true, label: `${job.show.title} · ${i + 1} of ${job.chapters.length}`, title: ch.title, size: 88 });
    for (let k = 2; k < lines.length; k += 3) shots.push({ t: lines[k].start, at: `${i + 1}.${lines[k].l}`, type: "say", name: "line", label: who[lines[k].who] || "", title: lead(lines[k].text), size: 58 });
  });
  // A shot needs time to be read: one that the next would cut short is left out, and the one before it holds.
  return shots.filter((s, i) => i === 0 || !shots[i + 1] || shots[i + 1].t - s.t >= 2).map(({ t, ...s }) => s);
};
