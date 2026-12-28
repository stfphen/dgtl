/* The export: a headless browser opens this page, which draws the frames it is asked for and posts
   each one back as raw pixels, in order. dgtlize/motion/render.py is the other end. */
import { makeStage } from "./stage.js";

const at = (path) => new URL(path, document.baseURI).href;
const post = (path, body) => fetch(at(path), { method: "POST", body }).then((r) => { if (!r.ok) throw new Error(`${path} was refused`); });

(async () => {
  try {
    const job = await (await fetch(at("job.json"))).json();
    const c = document.getElementById("c");
    const stage = await makeStage(c, { kit: job.project.kit, scale: job.scale });
    const send = (name) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; return post(`frame?${name}&w=${c.width}&h=${c.height}`, d); };
    let last = Promise.resolve();
    if (job.mode === "assets") {
      for (const id of job.assets) { stage.portrait(id, job.tone); await send(`id=${id}`); }
    } else if (job.mode === "universe") {
      for (const id of job.cast) { await stage.face(id); await send(`id=cast-${id}`); }
      for (const { id, time } of job.places) { await stage.view(id, time); await send(`id=${id}`); }
    } else {
      stage.load(job.project);
      const notes = await stage.ready(true, () => post("alive", ""));
      if (notes.length) await post("notes", JSON.stringify(notes));
      const list = job.frames || (job.mode === "board" ? job.project.scenes.map((_, i) => stage.keyFrame(i)) : Array.from({ length: stage.frames }, (_, i) => i));
      for (let i = 0; i < list.length; i++) { stage.seek(list[i]); const sent = send(`n=${i}`); await last; last = sent; }
    }
    await last;
    await post("done", "");
  } catch (e) {
    await post("error", String((e && e.stack) || e));
  }
})();
