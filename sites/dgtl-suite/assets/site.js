/* Shared marketing-page behaviour: mobile nav, accordions, tabs, reveals.
   Progressive enhancement only — every page is fully readable and every CTA
   is clickable with this file absent or still loading. */
(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---- mobile navigation ------------------------------------------------ */
  var toggle = document.querySelector("[data-nav-toggle]");
  var menu = document.getElementById("mobile-menu");
  if (toggle && menu) {
    var setOpen = function (open) {
      menu.setAttribute("data-open", open ? "true" : "false");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      document.body.style.overflow = open ? "hidden" : "";
      if (open) {
        var first = menu.querySelector("a, button");
        if (first) first.focus();
      }
    };
    toggle.addEventListener("click", function () {
      setOpen(menu.getAttribute("data-open") !== "true");
    });
    menu.addEventListener("click", function (e) {
      if (e.target.closest("a")) setOpen(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menu.getAttribute("data-open") === "true") {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  /* ---- FAQ / disclosure accordions -------------------------------------- */
  Array.prototype.forEach.call(
    document.querySelectorAll("[data-accordion]"),
    function (root) {
      var buttons = root.querySelectorAll(".faq-q");
      Array.prototype.forEach.call(buttons, function (btn) {
        btn.addEventListener("click", function () {
          var panel = document.getElementById(btn.getAttribute("aria-controls"));
          var open = btn.getAttribute("aria-expanded") === "true";
          if (root.hasAttribute("data-single")) {
            Array.prototype.forEach.call(buttons, function (other) {
              if (other === btn) return;
              other.setAttribute("aria-expanded", "false");
              var p = document.getElementById(other.getAttribute("aria-controls"));
              if (p) p.hidden = true;
              var i = other.querySelector(".ind");
              if (i) i.textContent = "+";
            });
          }
          btn.setAttribute("aria-expanded", open ? "false" : "true");
          if (panel) panel.hidden = open;
          var ind = btn.querySelector(".ind");
          if (ind) ind.textContent = open ? "+" : "×";
        });
      });
    }
  );

  /* ---- tabs (roving focus, arrow keys) ---------------------------------- */
  Array.prototype.forEach.call(
    document.querySelectorAll('[role="tablist"]'),
    function (list) {
      var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
      var select = function (tab) {
        tabs.forEach(function (t) {
          var on = t === tab;
          t.setAttribute("aria-selected", on ? "true" : "false");
          t.tabIndex = on ? 0 : -1;
          var panel = document.getElementById(t.getAttribute("aria-controls"));
          if (panel) panel.hidden = !on;
        });
      };
      tabs.forEach(function (tab, i) {
        tab.addEventListener("click", function () { select(tab); });
        tab.addEventListener("keydown", function (e) {
          var vertical = list.getAttribute("aria-orientation") === "vertical";
          var nextKey = vertical ? "ArrowDown" : "ArrowRight";
          var prevKey = vertical ? "ArrowUp" : "ArrowLeft";
          var next = null;
          if (e.key === nextKey) next = tabs[(i + 1) % tabs.length];
          if (e.key === prevKey) next = tabs[(i - 1 + tabs.length) % tabs.length];
          if (e.key === "Home") next = tabs[0];
          if (e.key === "End") next = tabs[tabs.length - 1];
          if (next) {
            e.preventDefault();
            select(next);
            next.focus();
          }
        });
      });
    }
  );

  /* ---- scroll reveals ---------------------------------------------------- */
  var revealables = document.querySelectorAll(".reveal");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    Array.prototype.forEach.call(revealables, function (el) {
      el.classList.add("is-in");
    });
  } else {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.05 }
    );
    Array.prototype.forEach.call(revealables, function (el) { io.observe(el); });
  }

  /* ---- current-page nav marking ------------------------------------------ */
  var path = window.location.pathname.replace(/index\.html$/, "");
  Array.prototype.forEach.call(document.querySelectorAll(".nav-links a"), function (a) {
    var href = a.getAttribute("href") || "";
    if (href.charAt(0) === "/" && href.replace(/index\.html$/, "") === path) {
      a.setAttribute("aria-current", "page");
    }
  });
})();
