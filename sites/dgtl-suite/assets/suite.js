/* Fills every release fact on the DGTL Software site from releases/suite.json.
   Progressive enhancement: pages read correctly with this file absent, because
   every filled element carries honest fallback text.

   The page says where the site root is:  <body data-root="../../">

   Fields:     <span data-suite-app="dgtlize" data-suite-field="version">—</span>
               fields: version, channel, commit, updated, platform, category,
                       tagline, distribution_note, name, vol
   Downloads:  <div data-suite-download="dgtlize"></div>
               renders one row per artifact, or the honest "no installer" note. */
(function () {
  "use strict";
  var root = document.body.getAttribute("data-root") || "";

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function size(bytes) {
    if (!bytes) return "";
    return (bytes / 1048576).toFixed(bytes > 10485760 ? 0 : 1) + " MB";
  }
  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T12:00:00Z");
    if (isNaN(d)) return iso;
    return d.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  }
  function field(app, name) {
    var v = app[name];
    if (name === "updated") return fmtDate(v);
    if (name === "version") return v ? "v" + v : "unversioned";
    return v == null ? "" : String(v);
  }

  function downloads(app) {
    var html = "";
    if (app.artifacts && app.artifacts.length) {
      html += '<div class="dl-list">';
      app.artifacts.forEach(function (a) {
        var sub = [a.filename, size(a.size_bytes), a.notarized ? "notarized" : "not notarized"]
          .filter(Boolean).join(" · ");
        var btn = a.url
          ? '<a class="btn btn-primary btn-sm" href="' + esc(a.url) + '" download>Download DMG <span aria-hidden="true">↓</span></a>'
          : '<a class="btn btn-secondary btn-sm" href="mailto:hello@dgtlgroup.io?subject=' +
            encodeURIComponent(app.name + " " + (app.version || "") + " " + a.label + " DMG") +
            '">Request this build</a>';
        html += '<div class="dl-row"><div><div class="dl-name">' + esc(app.name) + " for " + esc(a.label) +
          '</div><div class="dl-sub">' + esc(sub) + "</div>" +
          (a.sha256 ? '<div class="dl-sub">SHA-256 ' + esc(a.sha256) + "</div>" : "") +
          "</div>" + btn + "</div>";
      });
      html += "</div>";
    } else if (app.distribution === "web" && app.site) {
      html += '<a class="btn btn-primary" href="' + esc(app.site) + '">Open ' + esc(app.name) + "</a>";
    }
    if (app.distribution_note) html += '<p class="dl-note">' + esc(app.distribution_note) + "</p>";
    return html;
  }

  fetch(root + "releases/suite.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
    .then(function (manifest) {
      var bySlug = {};
      manifest.apps.forEach(function (a) { bySlug[a.slug] = a; });
      window.DGTL_SUITE = manifest;

      Array.prototype.forEach.call(document.querySelectorAll("[data-suite-field]"), function (el) {
        var app = bySlug[el.getAttribute("data-suite-app")];
        if (!app) return;
        var v = field(app, el.getAttribute("data-suite-field"));
        if (v) el.textContent = v;
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-suite-download]"), function (el) {
        var app = bySlug[el.getAttribute("data-suite-download")];
        if (app) el.innerHTML = downloads(app);
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-suite-manifest-date]"), function (el) {
        el.textContent = fmtDate(manifest.manifest_updated);
      });
      document.dispatchEvent(new CustomEvent("dgtl-suite-ready", { detail: manifest }));
    })
    .catch(function () { /* fallback text stays */ });
})();
