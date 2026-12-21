// The photo sources beyond Openverse and Unsplash (lib/photoSources.js): each
// one's key, licence filter, id check, credit and attribution (Wellcome
// Collection's per-image licences included); Pixabay's
// 24-hour cache; which sources Auto photo searches for a desk; and the page's
// CSP letting their thumbnails in. Every provider response is canned: no DNS,
// no network.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const tmp = await mkdtemp(path.join(os.tmpdir(), "culture-sources-"));
process.env.CULTURE_DATA_DIR = tmp;
process.env.CULTURE_AI = "mock";
const KEY_VARS = ["UNSPLASH_ACCESS_KEY", "PEXELS_API_KEY", "PIXABAY_API_KEY", "SMITHSONIAN_API_KEY"];
for (const name of KEY_VARS) delete process.env[name];

const { applySchema } = await import("../lib/db.js");
const { autoPickPhoto, autoSources, rankPhotos } = await import("../lib/autoPhoto.js");
const { fetchPhoto, lookupPhoto, mediaProviders, photoAttribution, photoCredit, searchPhotos, searchRecords } = await import("../lib/media.js");
const { SOURCES, SOURCE_IMAGE_HOSTS, __clearSourceCacheForTests, sourceKey } = await import("../lib/photoSources.js");
const { rightsNotesFor } = await import("../lib/pipeline.js");
const { PHOTO_SOURCES, cleanPhotoSources, cultureSettingsForTenant } = await import("../lib/settings.js");
const store = await import("../lib/store.js");
const { PORT, handler } = await import("../server/server.mjs");
const { PROFILES } = await import("../profiles/index.js");

after(async () => {
  store.__setCultureDbForTests(null);
  for (const name of KEY_VARS) delete process.env[name];
  await rm(tmp, { recursive: true, force: true });
});

// A real 8x10 JPEG, the same one tests/culture-media.test.js downloads.
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACgAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAf/aAAwDAQACEQMRAD8A4WiiivzM/oY//9k=", "base64");
const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const codeOf = (code) => (error) => error?.code === code;
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const imgRes = () => new Response(JPEG, { status: 200, headers: { "content-type": "image/jpeg" } });

/** A fetch that answers by origin + path; every call is recorded. */
function fakeFetch(routes, calls = []) {
  const impl = async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers || {} });
    const u = new URL(url);
    const route = routes[`${u.origin}${u.pathname}`];
    return route ? route(u, options) : new Response("not found", { status: 404 });
  };
  return { fetchImpl: impl, lookup, calls };
}

async function withKeys(keys, fn) {
  Object.assign(process.env, keys);
  try {
    return await fn();
  } finally {
    for (const name of Object.keys(keys)) delete process.env[name];
  }
}

// ---------------------------------------------------------------------------
// Canned records, shaped like each API's own
// ---------------------------------------------------------------------------

const pexelsPhoto = (id = 3062541, over = {}) => ({
  id,
  width: 4000,
  height: 6000,
  url: `https://www.pexels.com/photo/crowd-${id}/`,
  photographer: "Wendy Wei",
  photographer_url: "https://www.pexels.com/@wendywei",
  alt: "Crowd at a concert under stage lights",
  src: { original: `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg`, medium: `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&h=350` },
  ...over
});
const pixabayHit = (id = 1838412, over = {}) => ({
  id,
  pageURL: `https://pixabay.com/photos/concert-${id}/`,
  tags: "concert, crowd, stage",
  previewURL: `https://cdn.pixabay.com/photo/2016/11/22/${id}_150.jpg`,
  webformatURL: `https://pixabay.com/get/g${id}_640.jpg`,
  largeImageURL: `https://pixabay.com/get/g${id}_1280.jpg`,
  imageWidth: 5472,
  imageHeight: 3648,
  likes: 900,
  user_id: 1195798,
  user: "Pexels",
  ...over
});
const SI_DELIVERY = "https://ids.si.edu/ids/deliveryService?id=NASM-A19610048000-NASM2016-02687";
const siRow = (id = "edanmdm-nasm_A19610048000", { access = "CC0", content = SI_DELIVERY } = {}) => ({
  id,
  title: "Spacesuit, Mercury, Shepard, Flight",
  content: {
    descriptiveNonRepeating: {
      record_link: `https://airandspace.si.edu/collection/id/${id}`,
      data_source: "National Air and Space Museum",
      object_type: "Spacesuits",
      online_media: { media: [{ type: "Images", content, usage: { access }, width: 3000, height: 4000 }] }
    },
    freetext: { name: [{ content: "B.F. Goodrich Company (American, founded 1870)" }], topic: [{ content: "Space Flight" }] }
  }
});
const clevelandWork = (id = 94979, over = {}) => ({
  id,
  title: "The Biglin Brothers Turning the Stake",
  type: "Painting",
  technique: "oil on canvas",
  culture: ["America, 19th century"],
  url: `https://clevelandart.org/art/1927.1984`,
  tombstone: "The Biglin Brothers Turning the Stake, 1873. Thomas Eakins (American, 1844–1916). Oil on canvas; framed: 115 x 166 cm; unframed: 101 x 152 cm",
  share_license_status: "CC0",
  creators: [{ description: "Thomas Eakins (American, 1844–1916)" }],
  images: {
    web: { url: "https://openaccess-cdn.clevelandart.org/1927.1984/1927.1984_web.jpg", width: "893", height: "600" },
    print: { url: "https://openaccess-cdn.clevelandart.org/1927.1984/1927.1984_print.jpg", width: "3400", height: "2284", filesize: "3456789" }
  },
  ...over
});
const metObject = (objectID, over = {}) => ({
  objectID,
  isPublicDomain: true,
  primaryImage: `https://images.metmuseum.org/CRDImages/ep/original/DT${objectID}.jpg`,
  primaryImageSmall: `https://images.metmuseum.org/CRDImages/ep/web-large/DT${objectID}.jpg`,
  title: "Wheat Field with Cypresses",
  artistDisplayName: "Vincent van Gogh",
  objectDate: "1889",
  creditLine: "Purchase, The Annenberg Foundation Gift, 1993",
  objectURL: `https://www.metmuseum.org/art/collection/search/${objectID}`,
  classification: "Paintings",
  objectName: "Painting",
  tags: [{ term: "Landscapes" }, { term: "Cypresses" }],
  ...over
});
const nasaItem = (nasaId = "KSC-20210730-PH-KLS01_0001", over = {}, links = null) => ({
  data: [{ nasa_id: nasaId, media_type: "image", title: "Atlas V launch", center: "KSC", description: "A United Launch Alliance Atlas V rocket lifts off.", photographer: "NASA/Kim Shiflett", keywords: ["Atlas V", "launch"], ...over }],
  links: links || [
    { href: `https://images-assets.nasa.gov/image/${nasaId}/${nasaId}~thumb.jpg`, rel: "preview", render: "image" },
    { href: `https://images-assets.nasa.gov/image/${nasaId}/${nasaId}~large.jpg`, rel: "alternate", render: "image", width: 1920, height: 1280 },
    { href: `https://images-assets.nasa.gov/image/${nasaId}/${nasaId}~orig.tif`, rel: "canonical", render: "image" }
  ]
});
const WELLCOME_LICENCE = {
  "cc-0": { id: "cc-0", label: "CC0 1.0 Universal", url: "https://creativecommons.org/publicdomain/zero/1.0/legalcode", type: "License" },
  pdm: { id: "pdm", label: "Public Domain Mark", url: "https://creativecommons.org/share-your-work/public-domain/pdm/", type: "License" },
  "cc-by": { id: "cc-by", label: "Attribution 4.0 International (CC BY 4.0)", url: "http://creativecommons.org/licenses/by/4.0/", type: "License" },
  "cc-by-nc": { id: "cc-by-nc", label: "Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)", url: "https://creativecommons.org/licenses/by-nc/4.0/", type: "License" },
  "cc-by-nd": { id: "cc-by-nd", label: "Attribution-NoDerivatives 4.0 International (CC BY-ND 4.0)", url: "https://creativecommons.org/licenses/by-nd/4.0/", type: "License" },
  "cc-by-sa": { id: "cc-by-sa", label: "Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)", url: "https://creativecommons.org/licenses/by-sa/4.0/", type: "License" },
  inc: { id: "inc", label: "In copyright", url: "http://rightsstatements.org/vocab/InC/1.0/", type: "License" }
};
/** A location as the Catalogue API gives it: an IIIF Image API info.json, its licence, credit and access. */
const wellcomeLocation = (iiifId, { license = "pdm", credit = "Wellcome Collection", status = "open", type = "iiif-image", url } = {}) => ({
  url: url || (type === "iiif-image" ? `https://iiif.wellcomecollection.org/image/${iiifId}/info.json` : `https://iiif.wellcomecollection.org/presentation/v2/${iiifId}`),
  ...(credit ? { credit } : {}),
  license: WELLCOME_LICENCE[license],
  accessConditions: [{ method: { id: "view-online", type: "AccessMethod" }, status: { id: status, type: "AccessStatus" }, type: "AccessCondition" }],
  locationType: { id: type, type: "LocationType" },
  type: "DigitalLocation"
});
const wellcomeImage = (id = "nh8ck68a", { iiifId = "L0031773", locations, source = {}, ...loc } = {}) => ({
  id,
  thumbnail: wellcomeLocation(iiifId, loc),
  locations: locations || [wellcomeLocation(iiifId, loc)],
  aspectRatio: 0.815,
  averageColor: "#cacaca",
  source: {
    id: "bxa32txg",
    title: "Darwin's single microscope",
    contributors: [{ agent: { label: "Beck, Richard, 1827-1866.", type: "Person" }, roles: [], primary: true, type: "Contributor" }],
    genres: [{ label: "Wood engravings", type: "Genre" }],
    subjects: [{ label: "Microscopes", type: "Subject" }],
    type: "Work",
    ...source
  },
  type: "Image"
});

// ---------------------------------------------------------------------------
// The sources, one by one
// ---------------------------------------------------------------------------

test("every source is well formed, and its thumbnails come from hosts the page allows", () => {
  for (const source of Object.values(SOURCES)) {
    assert.ok(["stock", "archive"].includes(source.kind), source.key);
    assert.ok(source.idPattern instanceof RegExp, source.key);
    assert.ok(source.hosts.length && source.hosts.every((h) => /^https:\/\/[a-z0-9.-]+$/.test(h)), source.key);
    for (const fn of ["note", "record", "search", "lookup", "credit", "attribution"]) assert.equal(typeof source[fn], "function", `${source.key}.${fn}`);
  }
  const thumbs = {
    pexels: SOURCES.pexels.record(pexelsPhoto()).thumb,
    pixabay: SOURCES.pixabay.record(pixabayHit()).thumb,
    smithsonian: SOURCES.smithsonian.record(siRow()).thumb,
    cleveland: SOURCES.cleveland.record(clevelandWork()).thumb,
    met: SOURCES.met.record(metObject(436535)).thumb,
    wellcome: SOURCES.wellcome.record(wellcomeImage()).thumb,
    nasa: SOURCES.nasa.record(nasaItem()).thumb
  };
  for (const [key, thumb] of Object.entries(thumbs)) {
    assert.ok(SOURCES[key].hosts.some((h) => thumb.startsWith(`${h}/`)), `${key} thumb ${thumb}`);
    assert.ok(SOURCE_IMAGE_HOSTS.some((h) => thumb.startsWith(`${h}/`)), `${key} thumb is in the CSP list`);
  }
  // The desk setting and the media providers name the same sources.
  assert.deepEqual([...PHOTO_SOURCES].sort(), mediaProviders().map((p) => p.key).sort());
});

test("Pexels, Pixabay and the Smithsonian stay off until their key is set, then send it as each API asks", async () => {
  __clearSourceCacheForTests();
  for (const key of ["pexels", "pixabay", "smithsonian"]) {
    if (sourceKey(key)) continue; // a developer's own key file: the no-key case cannot be tested here
    assert.equal(mediaProviders().find((p) => p.key === key).ready, false, key);
    await assert.rejects(searchPhotos({ provider: key, query: "crowd" }, fakeFetch({})), codeOf("media_key_missing"), key);
    await assert.rejects(lookupPhoto({ provider: key, id: key === "smithsonian" ? "edanmdm-a" : "123" }, fakeFetch({})), codeOf("media_key_missing"), key);
  }
  // The archives with no key are always ready.
  for (const key of ["cleveland", "met", "wellcome", "nasa"]) assert.equal(mediaProviders().find((p) => p.key === key).ready, true, key);

  await withKeys({ PEXELS_API_KEY: "px-key", PIXABAY_API_KEY: "pb-key", SMITHSONIAN_API_KEY: "si-key" }, async () => {
    const net = fakeFetch({
      "https://api.pexels.com/v1/search": () => jsonRes({ total_results: 50, photos: [pexelsPhoto()] }),
      "https://pixabay.com/api/": () => jsonRes({ totalHits: 2000, hits: [pixabayHit()] }),
      "https://api.si.edu/openaccess/api/v1.0/search": () => jsonRes({ response: { rowCount: 3, rows: [siRow()] } })
    });
    const px = await searchPhotos({ provider: "pexels", query: "concert crowd" }, net);
    assert.equal(net.calls.at(-1).headers.authorization, "px-key");
    assert.equal(px.totalPages, 3);
    assert.equal(px.results[0].creator, "Wendy Wei");
    assert.ok(!("downloadUrl" in px.results[0]), "the page never sees a download URL");

    const pb = await searchPhotos({ provider: "pixabay", query: "concert crowd" }, net);
    assert.equal(new URL(net.calls.at(-1).url).searchParams.get("key"), "pb-key");
    assert.equal(pb.totalPages, 20, "Pixabay serves 500 hits at most, 24 a page, capped at 20 pages");
    assert.deepEqual([pb.results[0].width, pb.results[0].height], [1280, 853], "sizes as downloaded (1280px at most)");

    const si = await searchPhotos({ provider: "smithsonian", query: "spacesuit" }, net);
    const asked = new URL(net.calls.at(-1).url).searchParams;
    assert.equal(asked.get("api_key"), "si-key");
    assert.match(asked.get("q"), /^spacesuit AND online_media_type:Images AND media_usage:CC0$/);
    assert.equal(si.results[0].creator, "B.F. Goodrich Company");
  });
});

test("Pixabay answers are cached for 24 hours, as its API terms require", async () => {
  __clearSourceCacheForTests();
  await withKeys({ PIXABAY_API_KEY: "pb-key" }, async () => {
    const net = fakeFetch({ "https://pixabay.com/api/": () => jsonRes({ totalHits: 1, hits: [pixabayHit()] }) });
    await searchPhotos({ provider: "pixabay", query: "crowd" }, net);
    await searchPhotos({ provider: "pixabay", query: "crowd" }, net);
    assert.equal(net.calls.length, 1, "the same search twice goes out once");
    await searchPhotos({ provider: "pixabay", query: "stage" }, net);
    assert.equal(net.calls.length, 2);
  });
  __clearSourceCacheForTests();
});

test("the archives keep only what is free to use: CC0, public domain, NASA's own", async () => {
  const net = fakeFetch({
    "https://openaccess-api.clevelandart.org/api/artworks/": () =>
      jsonRes({ info: { total: 30 }, data: [clevelandWork(1), clevelandWork(2, { share_license_status: "Copyrighted" }), clevelandWork(3, { images: { web: { url: "https://openaccess-cdn.clevelandart.org/x_web.jpg", width: "900", height: "700" }, print: { url: "https://openaccess-cdn.clevelandart.org/x_print.jpg", filesize: String(40 * 1024 * 1024) } } })] }),
    "https://collectionapi.metmuseum.org/public/collection/v1.1/search": () => jsonRes({ total: 3, objectIDs: [11, 12, 13] }),
    "https://collectionapi.metmuseum.org/public/collection/v1/objects/11": () => jsonRes(metObject(11)),
    "https://collectionapi.metmuseum.org/public/collection/v1/objects/12": () => jsonRes(metObject(12, { isPublicDomain: false })),
    "https://images-api.nasa.gov/search": () =>
      jsonRes({
        collection: {
          metadata: { total_hits: 3 },
          items: [
            nasaItem("ok_1"),
            nasaItem("getty_1", { description: "Photo © 2021 Getty Images" }),
            nasaItem("partner_1", { photographer: "Rocket Lab" }),
            nasaItem("agency_1", { photographer: undefined, secondary_creator: "NASA, ESA, CSA, STScI" }),
            nasaItem("credit_1", { photographer: undefined, description: "Liftoff at dawn. Photo credit: SpaceX" }),
            nasaItem("jpl_1", { photographer: undefined, secondary_creator: "NASA/JPL-Caltech" }),
            nasaItem("hubble_1", { photographer: undefined, description: "A barred spiral galaxy. Credit: ESA/Hubble &amp; NASA  <b><a href=\"http://www.nasa.gov/\">NASA</a></b>" }),
            nasaItem("eu_1", { photographer: undefined, description: "Credit: NASA/European Space Agency" }),
            nasaItem("both_1", { photographer: undefined, description: "Credit: NASA and ESA" }),
            nasaItem("own_1", { photographer: undefined, description: "The station at dusk. Credit: NASA's Goddard Space Flight Center #nasagoddard" }),
            nasaItem("tif_only", {}, [{ href: "https://images-assets.nasa.gov/image/tif_only/tif_only~orig.tif", render: "image" }])
          ]
        }
      })
  });

  const cl = await searchRecords({ provider: "cleveland", query: "rowing" }, net);
  assert.deepEqual(cl.results.map((r) => r.id), ["1", "3"], "a copyrighted work is left out");
  assert.match(cl.results[0].downloadUrl, /_print\.jpg$/, "the print rendition when it fits the download cap");
  assert.match(cl.results[1].downloadUrl, /_web\.jpg$/, "else the web one");
  assert.equal(cl.results[0].creator, "Thomas Eakins");
  assert.equal(cl.results[0].attribution, "The Biglin Brothers Turning the Stake, 1873. Thomas Eakins (American, 1844–1916). Oil on canvas", "the tombstone without its measurements");
  assert.equal(cl.results[0].category, "artwork");
  const asked = new URL(net.calls.find((c) => c.url.includes("clevelandart")).url).searchParams;
  assert.equal(asked.get("cc0"), "1");

  const met = await searchRecords({ provider: "met", query: "cypresses" }, net);
  assert.deepEqual(met.results.map((r) => r.id), ["11"], "not public domain, or gone (13 is a 404): left out");
  assert.equal(met.results[0].large, true);

  const nasa = await searchRecords({ provider: "nasa", query: "launch" }, net);
  assert.deepEqual(nasa.results.map((r) => r.id), ["ok_1", "jpl_1", "own_1"], "a partner's photo, another agency's image (credited in a field or in the description), another rights holder or no JPEG: left out");
  assert.equal(nasa.results[1].creator, "JPL-Caltech");
  assert.match(nasa.results[0].downloadUrl, /~large\.jpg$/);
  assert.equal(nasa.results[0].creator, "Kim Shiflett");
  assert.equal(nasa.results[0].source, "NASA KSC");

  // A pick is looked up again by id, and the licence is checked again.
  const pick = fakeFetch({
    "https://openaccess-api.clevelandart.org/api/artworks/2": () => jsonRes({ data: clevelandWork(2, { share_license_status: "Copyrighted" }) }),
    "https://collectionapi.metmuseum.org/public/collection/v1/objects/12": () => jsonRes(metObject(12, { isPublicDomain: false })),
    "https://images-api.nasa.gov/search": () => jsonRes({ collection: { items: [nasaItem("getty_1", { photographer: "Reuters" })] } })
  });
  await assert.rejects(lookupPhoto({ provider: "cleveland", id: "2" }, pick), codeOf("license_not_allowed"));
  await assert.rejects(lookupPhoto({ provider: "met", id: "12" }, pick), codeOf("license_not_allowed"));
  await assert.rejects(lookupPhoto({ provider: "nasa", id: "getty_1" }, pick), codeOf("license_not_allowed"));

  await withKeys({ SMITHSONIAN_API_KEY: "si-key" }, async () => {
    const si = fakeFetch({
      "https://api.si.edu/openaccess/api/v1.0/search": () => jsonRes({ response: { rowCount: 2, rows: [siRow("edanmdm-nmaahc_2011.155.287"), siRow("edanmdm-b", { access: "Usage conditions apply" })] } }),
      "https://api.si.edu/openaccess/api/v1.0/content/edanmdm-b": () => jsonRes({ response: siRow("edanmdm-b", { access: "Usage conditions apply" }) })
    });
    const found = await searchRecords({ provider: "smithsonian", query: "suit" }, si);
    assert.deepEqual(found.results.map((r) => r.id), ["edanmdm-nmaahc_2011.155.287"], "a dotted id is kept; a non-CC0 image is not");
    await assert.rejects(lookupPhoto({ provider: "smithsonian", id: "edanmdm-b" }, si), codeOf("license_not_allowed"));
  });
});

test("Wellcome Collection keeps CC0, public-domain and CC BY images open to all, and checks the licence again on lookup", async () => {
  const W = "https://api.wellcomecollection.org/catalogue/v2";
  const net = fakeFetch({
    [`${W}/images`]: () =>
      jsonRes({
        type: "ResultList",
        pageSize: 24,
        totalPages: 40,
        totalResults: 951,
        results: [
          wellcomeImage("pdm00001"),
          wellcomeImage("ccby0001", { iiifId: "W0026659", license: "cc-by", credit: "John & Penny Hubley", source: { id: "zx3k9m2a", title: "Child receiving vaccine at fixed site facility Zambia", contributors: [], genres: [{ label: "Photographs" }] } }),
          wellcomeImage("cc0a0001", { iiifId: "B0000244", license: "cc-0", credit: "Dr Ben Oostra" }),
          wellcomeImage("jp2a0001", { iiifId: "b12037424_0002.jp2", credit: null, source: { title: "An anatomy lesson. Oil painting.", contributors: [], genres: [{ label: "Oil paintings" }] } }),
          wellcomeImage("free0001", { license: "cc-by", credit: "Copyright M, A and R Freeth" }),
          wellcomeImage("nc000001", { license: "cc-by-nc" }),
          wellcomeImage("nd000001", { license: "cc-by-nd" }),
          wellcomeImage("sa000001", { license: "cc-by-sa" }),
          wellcomeImage("inc00001", { license: "inc" }),
          wellcomeImage("advis001", { status: "open-with-advisory" }),
          wellcomeImage("pdmc0001", { credit: "Copyright Jane Roe" }),
          wellcomeImage("host0001", { url: "https://example.org/image/L1/info.json" }),
          wellcomeImage("pres0001", { type: "iiif-presentation" }),
          wellcomeImage("mixd0001", { locations: [wellcomeLocation("b1_0001.jp2", { license: "pdm" }), wellcomeLocation("b1", { license: "cc-by-nc", type: "iiif-presentation" })] }),
          wellcomeImage("BADID"),
          null
        ]
      })
  });

  const found = await searchRecords({ provider: "wellcome", query: "vaccine" }, net);
  const asked = new URL(net.calls.at(-1).url);
  assert.equal(asked.pathname, "/catalogue/v2/images");
  assert.equal(asked.searchParams.get("locations.license"), "cc-0,pdm,cc-by", "the search asks for the three licences by their API names");
  assert.equal(asked.searchParams.get("query"), "vaccine");
  assert.equal(asked.searchParams.get("pageSize"), "24");
  assert.equal(found.totalPages, 20, "40 pages, capped at 20");
  assert.deepEqual(
    found.results.map((r) => r.id),
    ["pdm00001", "ccby0001", "cc0a0001", "jp2a0001", "free0001"],
    "NC, ND, share-alike, in copyright, an access advisory, a public-domain mark naming a copyright holder, another host, no IIIF image, or one location under another licence: left out"
  );
  const [pdm, ccBy, cc0, jp2, freeth] = found.results;

  // The app's own licence names, so Auto photo's CC BY credit penalty and the rights note apply.
  assert.deepEqual([pdm.license, ccBy.license, cc0.license], ["pdm", "by", "cc0"]);
  assert.deepEqual([pdm.licenseName, ccBy.licenseName, cc0.licenseName], ["Public Domain Mark", "CC BY 4.0", "CC0"]);
  assert.equal(ccBy.licenseUrl, "https://creativecommons.org/licenses/by/4.0/", "https, whatever the API says");
  assert.equal(pdm.licenseUrl, "https://creativecommons.org/publicdomain/mark/1.0/");

  // IIIF renditions: 2000px at most to download, 400px to show; a dotted IIIF id is kept.
  assert.equal(pdm.downloadUrl, "https://iiif.wellcomecollection.org/image/L0031773/full/!2000,2000/0/default.jpg");
  assert.equal(pdm.thumb, "https://iiif.wellcomecollection.org/image/L0031773/full/!400,400/0/default.jpg");
  assert.equal(jp2.downloadUrl, "https://iiif.wellcomecollection.org/image/b12037424_0002.jp2/full/!2000,2000/0/default.jpg");
  assert.deepEqual([pdm.width, pdm.height, pdm.large], [null, null, true], "no pixel size in the record: big, shape unknown");

  // Who made it: the image's own credit, else the work's primary contributor, names put the right way round.
  assert.equal(pdm.creator, "Richard Beck", "Beck, Richard, 1827-1866. -> Richard Beck");
  assert.equal(ccBy.creator, "John & Penny Hubley");
  assert.equal(cc0.creator, "Dr Ben Oostra");
  assert.equal(jp2.creator, null);
  assert.equal(freeth.creator, "M, A and R Freeth", "a CC BY copyright holder is credited by name");
  assert.equal(pdm.source, "Wellcome Collection");
  assert.equal(pdm.pageUrl, "https://wellcomecollection.org/works/bxa32txg");
  assert.equal(pdm.category, "artwork", "a wood engraving");
  assert.equal(ccBy.category, "photograph");
  assert.equal(jp2.category, "artwork", "an oil painting, from its title");
  assert.ok(pdm.tags.includes("microscopes") && pdm.tags.includes("engravings"), "subjects and genres are search words");
  assert.ok(!pdm.tags.includes("document") && !ccBy.tags.includes("document"));

  // A photograph of a printed item (often no genre at all) is tagged as a document, so Auto photo marks it down.
  const text = (id, title, genres = []) => SOURCES.wellcome.record(wellcomeImage(id, { iiifId: `L00${id.slice(-5)}`, source: { title, contributors: [], genres: genres.map((label) => ({ label })) } }));
  const proclamation = text("txt00001", "Proclamation on vaccination");
  const lecture = text("txt00002", "Lecture: Does vaccination prevent smallpox?");
  const book = text("txt00003", 'E.M. Debout, "Of vaccination", 1841', ["Book"]);
  const byLine = text("txt00004", "History and pathology of vaccination / by Edgar M. Crookshank");
  const ward = text("pho00001", "A vaccination clinic in a hospital ward");
  const plate = text("art00001", "Vaccination. Book illustration", ["Book illustrations"]);
  for (const doc of [proclamation, lecture, book, byLine]) assert.ok(doc.tags.includes("document") && doc.category === "photograph", doc.title);
  for (const pic of [ward, plate]) assert.ok(!pic.tags.includes("document"), pic.title);
  const ranked = rankPhotos([proclamation, ward].map((c) => ({ ...c, rung: 0, position: 0 })), { terms: ["vaccination"] });
  assert.deepEqual(ranked.map((c) => c.id), ["pho00001", "txt00001"]);
  assert.ok(ranked[1].why.includes("may not be a photo"));

  // Wellcome's own credit line, as its work pages give it.
  assert.equal(ccBy.attribution, "Child receiving vaccine at fixed site facility Zambia. John & Penny Hubley. Attribution 4.0 International (CC BY 4.0). Source: Wellcome Collection");
  assert.equal(jp2.attribution, "An anatomy lesson. Oil painting. Public Domain Mark. Source: Wellcome Collection", "no credit, no empty part");

  // The picker never sees where the file comes from.
  const cards = await searchPhotos({ provider: "wellcome", query: "vaccine" }, net);
  assert.ok(cards.results.every((c) => !("downloadUrl" in c) && c.thumb.startsWith("https://iiif.wellcomecollection.org/")));

  // A pick is looked up again by id, and its licence and access checked again.
  const pick = fakeFetch({
    [`${W}/images/nc000001`]: () => jsonRes(wellcomeImage("nc000001", { license: "cc-by-nc" })),
    [`${W}/images/advis001`]: () => jsonRes(wellcomeImage("advis001", { status: "restricted" })),
    [`${W}/images/ccby0001`]: () => jsonRes(wellcomeImage("ccby0001", { license: "cc-by", credit: "Caroline Gunn" }))
  });
  await assert.rejects(lookupPhoto({ provider: "wellcome", id: "nc000001" }, pick), codeOf("license_not_allowed"));
  await assert.rejects(lookupPhoto({ provider: "wellcome", id: "advis001" }, pick), codeOf("license_not_allowed"));
  await assert.rejects(lookupPhoto({ provider: "wellcome", id: "gone0001" }, pick), codeOf("photo_not_found"));
  const again = await lookupPhoto({ provider: "wellcome", id: "ccby0001" }, pick);
  assert.equal(again.creator, "Caroline Gunn");
  assert.equal(new URL(pick.calls.at(-1).url).searchParams.get("include"), "source.contributors,source.genres,source.subjects");
});

test("a rate limit or a refusal names the source, so Auto photo can set it aside", async () => {
  const net = fakeFetch({
    "https://images-api.nasa.gov/search": () => jsonRes({ reason: "slow down" }, 429),
    "https://collectionapi.metmuseum.org/public/collection/v1.1/search": () => jsonRes({ total: 1, objectIDs: [11] }),
    "https://collectionapi.metmuseum.org/public/collection/v1/objects/11": () => jsonRes({}, 429),
    "https://openaccess-api.clevelandart.org/api/artworks/": () => jsonRes({}, 403),
    "https://api.wellcomecollection.org/catalogue/v2/images": () => jsonRes({ httpStatus: 429 }, 429)
  });
  await assert.rejects(searchRecords({ provider: "nasa", query: "moon" }, net), (e) => e.code === "media_rate_limited" && /NASA/.test(e.message));
  await assert.rejects(searchRecords({ provider: "met", query: "moon" }, net), codeOf("media_rate_limited"), "a rate-limited lookup is not swallowed");
  await assert.rejects(searchRecords({ provider: "cleveland", query: "moon" }, net), (e) => e.code === "media_unauthorized" && /Cleveland/.test(e.message));
  await assert.rejects(searchRecords({ provider: "wellcome", query: "moon" }, net), (e) => e.code === "media_rate_limited" && /Wellcome/.test(e.message));
});

test("ids are checked against each source's own shape before anything goes out", async () => {
  const net = fakeFetch({});
  for (const [provider, id] of [["met", "abc"], ["cleveland", "12a"], ["nasa", "../x"], ["smithsonian", "a..b"], ["smithsonian", ".hidden"], ["pexels", "1/2"], ["wellcome", "../x"], ["wellcome", "NH8CK68A"], ["wellcome", "nh8ck68"], ["wellcome", "L0031773.jpg"]]) {
    await withKeys({ SMITHSONIAN_API_KEY: "k", PEXELS_API_KEY: "k" }, () => assert.rejects(lookupPhoto({ provider, id }, net), codeOf("invalid_photo"), `${provider} ${id}`));
  }
  assert.equal(net.calls.length, 0);
});

test("a picked archive image is downloaded, credited on the graphic and in the captions, and the rights note says what it is", async () => {
  const net = fakeFetch({
    "https://collectionapi.metmuseum.org/public/collection/v1/objects/436535": () => jsonRes(metObject(436535)),
    "https://images.metmuseum.org/CRDImages/ep/original/DT436535.jpg": () => imgRes(),
    "https://images-api.nasa.gov/search": () => jsonRes({ collection: { items: [nasaItem("ok_1")] } }),
    "https://images-assets.nasa.gov/image/ok_1/ok_1~large.jpg": () => imgRes()
  });
  const met = await fetchPhoto({ provider: "met", id: "436535" }, net);
  assert.equal(met.file, "met-436535.jpg");
  for (const hidden of ["downloadUrl", "large", "tags", "thumb"]) assert.ok(!(hidden in met), `${hidden} is not stored`);
  assert.equal(photoCredit(met), "Vincent van Gogh, The Met (CC0)");
  assert.match(photoAttribution(met), /^Wheat Field with Cypresses, Vincent van Gogh, 1889, Purchase, The Annenberg Foundation Gift, 1993\. The Metropolitan Museum of Art \(https:\/\/www\.metmuseum\.org\/art\/collection\/search\/436535\)\. CC0: /);
  const metNotes = rightsNotesFor({}, {}, met);
  assert.match(metNotes, /^Uses a public-domain image\. Credit it when you post:/);
  assert.match(metNotes, /never let it pass for the work, place or person the story is about/);
  assert.doesNotMatch(metNotes, /licensed stock photo|NASA/);

  const nasa = await fetchPhoto({ provider: "nasa", id: "ok_1" }, net);
  assert.equal(photoCredit(nasa), "Image: NASA / Kim Shiflett");
  assert.match(photoAttribution(nasa), /^"Atlas V launch", NASA KSC, Kim Shiflett \(https:\/\/images\.nasa\.gov\/details\/ok_1\)\. NASA media guidelines:/);
  const nasaNotes = rightsNotesFor({}, {}, nasa);
  assert.match(nasaNotes, /never imply NASA endorses the post/);
  assert.doesNotMatch(nasaNotes, /historical artwork/, "the museum line is for museum images only");

  // Stock and archive on one carousel: both named, each credited per slide.
  const pexels = { ...SOURCES.pexels.record(pexelsPhoto()), file: "pexels-3062541.jpg" };
  assert.equal(photoCredit(pexels), "Photo: Wendy Wei / Pexels");
  const mixed = rightsNotesFor({}, {}, pexels, [null, met]);
  assert.match(mixed, /Uses 2 licensed and public-domain images, each on its own slide/);
  assert.match(mixed, /Pexels and Pixabay photos: never show a recognisable person in a bad light/);
});

test("a Wellcome image is credited the way Wellcome asks, and the rights note covers museums, patients and CC BY", async () => {
  const W = "https://api.wellcomecollection.org/catalogue/v2";
  const net = fakeFetch({
    [`${W}/images/ccby0001`]: () => jsonRes(wellcomeImage("ccby0001", { iiifId: "W0026659", license: "cc-by", credit: "Caroline Gunn", source: { id: "zx3k9m2a", title: "Nurse taking a patient's pulse", contributors: [], genres: [{ label: "Photographs" }] } })),
    [`${W}/images/pdm00001`]: () => jsonRes(wellcomeImage("pdm00001")),
    "https://iiif.wellcomecollection.org/image/W0026659/full/!2000,2000/0/default.jpg": () => imgRes(),
    "https://iiif.wellcomecollection.org/image/L0031773/full/!2000,2000/0/default.jpg": () => imgRes()
  });

  const ccBy = await fetchPhoto({ provider: "wellcome", id: "ccby0001" }, net);
  assert.equal(ccBy.file, "wellcome-ccby0001.jpg");
  for (const hidden of ["downloadUrl", "large", "tags", "thumb"]) assert.ok(!(hidden in ccBy), `${hidden} is not stored`);
  assert.equal(photoCredit(ccBy), "Caroline Gunn, Wellcome Collection (CC BY 4.0)");
  assert.equal(
    photoAttribution(ccBy),
    "Nurse taking a patient's pulse. Caroline Gunn. Attribution 4.0 International (CC BY 4.0). Source: Wellcome Collection (https://wellcomecollection.org/works/zx3k9m2a). Licence: https://creativecommons.org/licenses/by/4.0/"
  );
  const byNotes = rightsNotesFor({}, {}, ccBy);
  assert.match(byNotes, /^Uses a licensed image\. Credit it when you post: Nurse taking/, "CC BY is licensed, not public domain");
  assert.doesNotMatch(byNotes, /public-domain|licensed stock photo/);
  assert.match(byNotes, /never let it pass for the work, place or person the story is about/, "the museum line");
  assert.match(byNotes, /real patients, bodies and medical procedures/);
  assert.match(byNotes, /never let a patient stand for someone else's illness or story/);
  assert.match(byNotes, /CC BY images must carry their credit wherever they are posted/);
  assert.match(byNotes, /An archive image is matched by keywords/);

  const pdm = await fetchPhoto({ provider: "wellcome", id: "pdm00001" }, net);
  assert.equal(photoCredit(pdm), "Richard Beck, Wellcome Collection (Public Domain Mark)");
  assert.match(photoAttribution(pdm), /^Darwin's single microscope\. Wellcome Collection\. Public Domain Mark\. Source: Wellcome Collection \(https:\/\/wellcomecollection\.org\/works\/bxa32txg\)\. Licence: https:\/\/creativecommons\.org\/publicdomain\/mark\/1\.0\/$/);
  const pdmNotes = rightsNotesFor({}, {}, pdm);
  assert.match(pdmNotes, /^Uses a public-domain image\./);
  assert.match(pdmNotes, /real patients/, "the patients line is for every Wellcome image");
  assert.doesNotMatch(pdmNotes, /condition of the licence/, "the CC BY line only when one is CC BY");

  // A CC BY archive image beside a public-domain one, and beside a stock photo.
  assert.match(rightsNotesFor({}, {}, pdm, [ccBy]), /^Uses 2 licensed and public-domain images, each on its own slide/);
  const pexels = { ...SOURCES.pexels.record(pexelsPhoto()), file: "pexels-3062541.jpg" };
  assert.match(rightsNotesFor({}, {}, pexels, [ccBy]), /^Uses 2 licensed images, each on its own slide/);
  assert.doesNotMatch(rightsNotesFor({}, {}, pexels), /Wellcome|patients/, "a stock photo gets none of it");
});

// ---------------------------------------------------------------------------
// Where Auto photo looks
// ---------------------------------------------------------------------------

test("Auto photo searches the desk's sources that are ready, in the desk's order, and says so when none is", async () => {
  if (["unsplash", "pexels", "pixabay"].some((k) => (k === "unsplash" ? process.env.UNSPLASH_ACCESS_KEY : sourceKey(k)))) return; // a developer's own keys change the answer
  assert.deepEqual(autoSources(), ["openverse"], "by default the stock sources: only Openverse needs no key");
  assert.deepEqual(autoSources(["unsplash", "pexels", "pixabay", "openverse", "nasa"]), ["openverse", "nasa"]);
  assert.deepEqual(autoSources(["met", "cleveland"]), ["met", "cleveland"], "the desk's order");
  assert.deepEqual(autoSources(["library", "nope"]), [], "never the desk's own library, never an unknown name");
  await withKeys({ PEXELS_API_KEY: "k" }, () => assert.deepEqual(autoSources(["pexels", "openverse"]), ["pexels", "openverse"]));

  const asset = { title: "Rocket launch at dawn", assetType: "post", payload: {} };
  await assert.rejects(autoPickPhoto({ asset }, { providers: ["pexels"], ...fakeFetch({}) }), codeOf("no_photo_source"));

  // The picker opens on the desk's first source and marks which ones Auto uses.
  const providers = mediaProviders(null, { auto: ["nasa", "openverse"] });
  assert.deepEqual(providers.slice(0, 2).map((p) => [p.key, p.auto]), [["nasa", true], ["openverse", true]]);
  assert.equal(providers.find((p) => p.key === "met").auto, false);
});

test("an archive's artwork is not marked down as 'not a photo', and a big original of unknown size counts as sharp", () => {
  const base = { provider: "met", id: "1", title: "Map of the world", tags: [], license: "cc0", width: null, height: null, large: true, rung: 0, position: 0 };
  const [art] = rankPhotos([{ ...base, category: "artwork" }], { terms: ["map", "world"] });
  const [photo] = rankPhotos([{ ...base, category: "photograph" }], { terms: ["map", "world"] });
  assert.ok(!art.why.includes("may not be a photo"));
  assert.ok(photo.why.includes("may not be a photo"));
  assert.ok(art.score > photo.score);
});

test("a desk's photo sources: its own list, else stock plus the archives its lane calls for", () => {
  const stock = ["unsplash", "pexels", "pixabay", "openverse"];
  for (const profile of PROFILES) assert.deepEqual(cultureSettingsForTenant(profile).photoSources, stock, `${profile.id}: no built-in desk's lane is about art or space`);
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["contemporary art, galleries and museum shows"] }), [...stock, "cleveland", "met", "smithsonian"]);
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["space launches and the companies behind them"] }), [...stock, "nasa", "smithsonian"]);
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["Toronto hip-hop", "art, design and the creative scene"] }), stock, "one passing mention is not the lane");
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["Toronto hip-hop", "gallery openings"], categories: ["museum shows"] }), [...stock, "cleveland", "met", "smithsonian"], "two mentions are");
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["public health, hospitals and the history of medicine"] }), [...stock, "wellcome"]);
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["Toronto hip-hop", "mental health in music"] }), stock, "one passing mention of health is not the lane");
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["Toronto hip-hop", "mental health in music"], audience: "nurses and doctors" }), [...stock, "wellcome"], "two mentions are");
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["wellness, fitness, skincare and beauty routines"] }), stock, "wellness is not medicine");
  assert.deepEqual(cleanPhotoSources(undefined, { lane: ["biomedical science and the history of anatomy"] }), [...stock, "wellcome", "nasa", "smithsonian"], "a lane can call for more than one archive");
  assert.deepEqual(cleanPhotoSources(["NASA", "nope", "openverse", "nasa", "library"]), ["nasa", "openverse"], "its own list: known names, once each, in its order");
  assert.deepEqual(cleanPhotoSources(["nope"]), stock, "a list with nothing usable falls back");
});

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

function request(port, { method = "GET", path: url, cookie }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: url, headers: { host: `127.0.0.1:${PORT}`, ...(cookie ? { cookie } : {}) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("the page lets every source's thumbnails in, and the providers route carries the desk's order", async () => {
  const db = new PGlite();
  await applySchema(db);
  store.__setCultureDbForTests(db);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  try {
    const page = await request(port, { path: "/" });
    assert.equal(page.status, 200);
    const imgSrc = /img-src ([^;]+);/.exec(page.headers["content-security-policy"])[1].split(" ");
    for (const host of ["'self'", "data:", "https://images.unsplash.com", ...SOURCE_IMAGE_HOSTS]) assert.ok(imgSrc.includes(host), host);
    const cookie = String(page.headers["set-cookie"]).split(";")[0];
    const { providers } = JSON.parse((await request(port, { path: "/api/media/providers?tenantId=dgtl-group", cookie })).body);
    assert.deepEqual(providers.slice(0, 4).map((p) => p.key), ["unsplash", "pexels", "pixabay", "openverse"]);
    assert.deepEqual(providers.filter((p) => p.auto).map((p) => p.key), ["unsplash", "pexels", "pixabay", "openverse"]);
    assert.ok(providers.find((p) => p.key === "pexels").link.label.includes("Pexels"), "Pexels asks for a visible link");
  } finally {
    server.close();
    store.__setCultureDbForTests(null);
  }
});
